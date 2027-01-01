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
