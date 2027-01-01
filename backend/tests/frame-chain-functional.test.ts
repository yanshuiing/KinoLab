import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluatePrevFrameChain } from '../../frontend/app/utils/frame-chain.ts'

test('evaluatePrevFrameChain recommends continuous same-scene shots and avoids reverse-angle/aliyun/empty overlap', () => {
  const s1 = { id: 18, storyboard_number: 1, scene_id: 2, location: '祖师堂门口', time: '午后', shot_type: '中景切近景', character_ids: [9, 10], description: '【落幅交接】苏铁嘴抬头' }
  const s2 = { id: 19, storyboard_number: 2, scene_id: 2, location: '祖师堂门口', time: '午后', shot_type: '近景正反打', character_ids: [9, 10], description: '【承接】接分镜1末苏铁嘴停住咀嚼抬眼' }
  const s3 = { id: 20, storyboard_number: 3, scene_id: 3, location: '铁砧峰山门石阶（反打）', time: '正午烈日', shot_type: '全景切中景', character_ids: [11], description: '【承接】J-cut脚步声先入' }
  const s4 = { id: 21, storyboard_number: 4, scene_id: 3, location: '铁砧峰山门石阶（反打）', time: '正午烈日', shot_type: '手部特写切中近景', character_ids: [11], description: '【承接】接分镜3金满堂停步抬头' }
  const s5 = { id: 22, storyboard_number: 5, scene_id: 2, location: '铁砧峰山门石阶', time: '正午烈日', shot_type: '双人纵深中景', character_ids: [9, 11], description: '【承接】切回正打180度轴线' }
  const s6 = { id: 23, storyboard_number: 6, scene_id: 2, location: '铁砧峰山门石阶', time: '正午烈日', shot_type: '细节特写切中近景', character_ids: [9, 11], description: '【承接】保持正打画位' }
  const gray = { id: 99, storyboard_number: 7, scene_id: 2, location: '铁砧峰山门石阶', time: '正午烈日', shot_type: '中景', character_ids: [9, 11], description: '两人对望' }

  assert.equal(evaluatePrevFrameChain(null, s1).level, 'avoid')
  assert.equal(evaluatePrevFrameChain(s1, s2).shouldAutoChain, true)
  assert.equal(evaluatePrevFrameChain(s1, s2, { provider: 'aliyun' }).level, 'avoid')
  assert.equal(evaluatePrevFrameChain(s2, s3).level, 'avoid')
  assert.equal(evaluatePrevFrameChain(s3, s4).shouldAutoChain, true)
  assert.equal(evaluatePrevFrameChain(s4, s5).level, 'avoid')
  assert.equal(evaluatePrevFrameChain(s5, s6).shouldAutoChain, true)
  assert.equal(evaluatePrevFrameChain(s6, gray).level, 'optional')
  assert.equal(evaluatePrevFrameChain(s6, gray).shouldAutoChain, false)
})

import { classifyPipelineError, isFirstFrameStale, isLastFrameStale, resolveHeadTailPlan } from '../../frontend/app/utils/frame-chain.ts'

test('classifyPipelineError prioritizes quota_exhausted over 429 cooling errors', () => {
  assert.equal(
    classifyPipelineError('quota_exhausted', 'API error 429: weekly_video_quota'),
    'quota_exhausted',
  )
  assert.equal(
    classifyPipelineError('', '已登录账号: weekly_video_quota (You’ve reached your weekly video generation limit)'),
    'quota_exhausted',
  )
  assert.equal(
    classifyPipelineError('rate_limited', 'API error 429: all_accounts_cooling'),
    'cooling',
  )
  assert.equal(
    classifyPipelineError('', '池内所有 Muse 账号都在冷却或最小间隔限制中'),
    'cooling',
  )
  assert.equal(classifyPipelineError('generation_failed', '审核未通过'), 'other')
})

test('stale frame detection and middle-shot regeneration head/tail plan handle A -> B -> C cleanly', () => {
  const s1 = { id: 1, storyboard_number: 1, scene_id: 2, time: '午后', shot_type: '中景', character_ids: [9, 10], video_url: 'static/videos/task-101.mp4' }
  const s2 = {
    id: 2, storyboard_number: 2, scene_id: 2, time: '午后', shot_type: '近景', character_ids: [9, 10],
    description: '【承接】接分镜1', video_url: 'static/videos/task-102.mp4',
    first_frame_image: 'static/images/refs/sb-2-prev-1-task-100-1798799000000.jpg',
    last_frame_image: null,
  }
  const s3 = {
    id: 3, storyboard_number: 3, scene_id: 2, time: '午后', shot_type: '近景', character_ids: [9, 10],
    description: '【承接】接分镜2', video_url: 'static/videos/task-103.mp4',
    first_frame_image: 'static/images/refs/sb-3-prev-2-task-102-1798799001000.jpg',
  }

  // s1 regenerated task-100 -> task-101 => s2 first_frame_image is now stale!
  const staleB = isFirstFrameStale(s2, s1)
  assert.equal(staleB.stale, true)
  assert.match(staleB.reason, /已重新生成/)

  // Regenerating middle shot s2 MUST refresh BOTH head (from s1) and tail (from s3)!
  const plan = resolveHeadTailPlan(s1, s2, s3, { provider: 'openai-compatible' })
  assert.equal(plan.needPrevTail, true)
  assert.equal(plan.needNextHead, true)

  // After s2 regenerates to task-200, s3.first_frame_image (pointing to task-102) becomes stale!
  const s2New = { ...s2, video_url: 'static/videos/task-200.mp4' }
  assert.equal(isFirstFrameStale(s3, s2New).stale, true)

  // If s2.last_frame_image points to task-103 and s3 changes to task-300, last_frame becomes stale!
  const s2WithEnd = { ...s2New, last_frame_image: 'static/images/refs/sb-2-next-3-task-103-1798799005000.jpg' }
  assert.equal(isLastFrameStale(s2WithEnd, s3).stale, false)
  assert.equal(isLastFrameStale(s2WithEnd, { ...s3, video_url: 'static/videos/task-300.mp4' }).stale, true)

  // Aliyun Wan skips auto head/tail mixing
  const aliyunPlan = resolveHeadTailPlan(s1, s2, s3, { provider: 'aliyun' })
  assert.equal(aliyunPlan.needPrevTail, false)
  assert.equal(aliyunPlan.needNextHead, false)

  // Deleting s1 video marks s2 first frame stale
  assert.equal(isFirstFrameStale(s2, { ...s1, video_url: null }).stale, true)
})
