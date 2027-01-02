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

import { auditVideoPrompt } from '../../frontend/app/utils/video-prompt-lint.ts'

test('auditVideoPrompt detects offscreen boundary contact reversal and fast-forward action cramming across generic scenes', () => {
  const buggyPrompt = [
    '出场人物：@图片2林深；场景：@图片1办公室。',
    '严禁字幕、纯人声口播、画面底部空白。',
    '0-3秒：47°中景。画左@图片2林深放下水杯、拿起文件、起身走到画右房门前。',
    '3-5秒：18°特写。他手掌刚握住门把，走廊外骤响三声急促敲门声；动作骤停。',
  ].join('\n')
  const badRes = auditVideoPrompt(buggyPrompt, 5, '室内冷白灯光，人物身体不全部打亮')
  const badPhysics = badRes.dimensions.find(d => d.key === 'physics')!
  assert.equal(badPhysics.status, 'fail')
  assert.ok(badPhysics.messages.some(m => m.includes('从内向外施力')))
  assert.ok(badPhysics.messages.some(m => m.includes('加速成快进')))

  const fixedPrompt = [
    '出场人物：@图片2林深；场景：@图片1办公室。',
    '严禁字幕、纯人声口播、画面底部空白。',
    '0-3.5秒：47°中景（下沿切膝上）。画左@图片2林深坐在办公桌前翻看文件并喝了一口水。',
    '3.5-7秒：29°中近景（下沿切胸口）。画左@图片2林深双手远离房门未触碰门体，画右紧闭玻璃门从走廊外受到敲击微震，他眼神先于转头看画右门框。',
  ].join('\n')
  const okRes = auditVideoPrompt(fixedPrompt, 7, '室内冷白灯光，人物身体不全部打亮')
  const okPhysics = okRes.dimensions.find(d => d.key === 'physics')!
  assert.equal(okPhysics.status, 'pass', JSON.stringify(okPhysics.messages))
})

test('evaluatePrevFrameChain blocks chaining when shot A ends solo on Role A and shot B opens solo on Role B or jumps scale', () => {
  const prevSoloA = {
    id: 50,
    storyboard_number: 5,
    scene_id: 8,
    time: '深夜',
    character_ids: [1, 2],
    description: '【承接】测试',
    video_prompt: [
      '出场人物：@图片2沈砚、@图片3面具人；场景：@图片1客栈。',
      '0-4秒：47°中景。@图片2沈砚看桌子。',
      '4-9秒：18°特写。@图片3面具人拍出木牌：「你自己看。」',
    ].join('\n'),
  }
  const curSoloB = {
    id: 51,
    storyboard_number: 6,
    scene_id: 8,
    time: '深夜',
    character_ids: [1, 2],
    description: '【承接】接分镜5',
    video_prompt: [
      '出场人物：@图片2沈砚、@图片3面具人；场景：@图片1客栈。',
      '0-4秒：29°近景。@图片2沈砚低头看牌：「你想说什么？」',
    ].join('\n'),
  }
  const decision = evaluatePrevFrameChain(prevSoloA, curSoloB)
  assert.equal(decision.level, 'avoid')
  assert.equal(decision.shouldAutoChain, false)
  assert.match(decision.reason, /应硬切而非强挂尾帧/)

  const prevWideNoType = {
    id: 60, storyboard_number: 1, scene_id: 1, time: '白天', character_ids: [1],
    video_prompt: '出场人物：@图片2主角；场景：@图片1大厅。\n0-5秒：84°全景。@图片2主角走进大厅。',
  }
  const curMacroNoType = {
    id: 61, storyboard_number: 2, scene_id: 1, time: '白天', character_ids: [1],
    description: '【承接】接分镜1',
    video_prompt: '出场人物：@图片2主角；场景：@图片1大厅。\n0-4秒：18°大特写。@图片2主角指尖微颤。',
  }
  const scaleDecision = evaluatePrevFrameChain(prevWideNoType, curMacroNoType)
  assert.equal(scaleDecision.level, 'avoid')
  assert.match(scaleDecision.reason, /景别跨度/)
})

test('auditVideoPrompt detects per-segment dialogue overload, >12s cutoff risk, and pre-reveal prop lock conflict', () => {
  const crowdedShot = [
    '出场人物：@图片2甲方、@图片3乙方；场景：@图片1会议室。',
    '严禁字幕、纯人声口播、画面底部空白。',
    '站位与轴线锁定：画左@图片2甲方，画右@图片3乙方；文件袋留桌面不消失。',
    '0-4秒：47°中景（下沿切腰际）。画左@图片2甲方说：「你好。」',
    '4-10秒：29°近景（下沿切胸口）。画右@图片3乙方突然解开牛皮纸袋露出厚厚一叠合同并快速开口：「这份三年前签署的补充协议你难道以为真的已经被我们彻底销毁得一干二净了吗其实根本没有！」',
    '10-14秒：47°中景。两人沉默对视。',
  ].join('\n')
  const res = auditVideoPrompt(crowdedShot, 14, '冷白灯光，人物身体不全部打亮，无正面平光')
  const physics = res.dimensions.find(d => d.key === 'physics')!
  assert.equal(physics.status, 'fail')
  assert.ok(physics.messages.some(m => m.includes('台词过密')))
  assert.ok(physics.messages.some(m => m.includes('超过 12s') || m.includes('超过 48 字')))
  assert.ok(physics.messages.some(m => m.includes('提前穿帮')))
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
