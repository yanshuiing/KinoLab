import assert from 'node:assert/strict'
import test from 'node:test'
import {
  auditVideoPrompt,
  countQuotedDialogueChars,
  extractCharacterScreenSides,
  extractDialogueLines,
} from '../../frontend/app/utils/video-prompt-lint.ts'

test('extractDialogueLines and countQuotedDialogueChars support both 「」 and “” quotes', () => {
  const s = '陈不饿开口：“你倒吃上了。”苏铁嘴回道：「这卦……不吉利。」音效：“咔哒”。'
  const lines = extractDialogueLines(s)
  assert.deepEqual(lines, ['你倒吃上了。', '这卦……不吉利。'])
  assert.equal(countQuotedDialogueChars(s), 10)
})

test('cross-shot continuity detects duplicate dialogue between Shot 1 and Shot 2', () => {
  const sb1 = {
    id: 1,
    storyboard_number: 1,
    scene_id: 2,
    location: '铁砧峰山门石阶',
    video_prompt: '出场人物：@图片2陈不饿；场景：@图片1铁砧峰山门石阶。\n严禁字幕。\n画左@图片2陈不饿。苏铁嘴说：“这卦……不吉利。”',
  }
  const sb2 = {
    id: 2,
    storyboard_number: 2,
    scene_id: 2,
    location: '铁砧峰山门石阶',
    video_prompt: '出场人物：@图片2陈不饿；场景：@图片1铁砧峰山门石阶。\n严禁字幕。\n不复刻参考图原构图。画左@图片2陈不饿。苏铁嘴低声道：“这卦……不吉利。”',
  }
  const res = auditVideoPrompt(sb2.video_prompt, 10, '', {
    currentShotId: 2,
    currentShotNumber: 2,
    currentSceneId: 2,
    currentLocation: '铁砧峰山门石阶',
    siblingShots: [sb1, sb2],
  })
  const cont = res.dimensions.find(d => d.key === 'continuity')
  assert.ok(cont, 'expected continuity dimension')
  assert.equal(cont.status, 'fail')
  assert.match(cont.messages.join(' '), /这卦……不吉利/)
})

test('cross-shot continuity catches screen-side flip unless reverse-angle is explicit', () => {
  const sb1 = {
    id: 1,
    storyboard_number: 1,
    scene_id: 2,
    video_prompt: '画左@图片2陈不饿看画右，画右@图片3金满堂看画左。',
  }
  const sides = extractCharacterScreenSides(sb1.video_prompt)
  assert.equal(sides.get('陈不饿'), '画左')
  assert.equal(sides.get('金满堂'), '画右')

  const badPrompt = '出场人物：@图片2陈不饿；场景：@图片1石阶。\n严禁字幕。\n不复刻参考图构图。画右@图片2陈不饿看画左。'
  const badRes = auditVideoPrompt(badPrompt, 10, '', {
    currentShotId: 2,
    currentShotNumber: 2,
    currentSceneId: 2,
    siblingShots: [sb1],
  })
  const badCont = badRes.dimensions.find(d => d.key === 'continuity')!
  assert.equal(badCont.status, 'warn')
  assert.match(badCont.messages.join(' '), /画位跳反.*陈不饿/)

  const revPrompt = '出场人物：@图片2陈不饿；场景：@图片1石阶（反打）。\n严禁字幕。\n180度反打，大结构左右互换，不复刻参考图构图。画右@图片2陈不饿看画左。'
  const revRes = auditVideoPrompt(revPrompt, 10, '', {
    currentShotId: 2,
    currentShotNumber: 2,
    currentSceneId: 2,
    siblingShots: [sb1],
  })
  const revCont = revRes.dimensions.find(d => d.key === 'continuity')!
  assert.equal(revCont.status, 'pass')
})

test('safety flags @图片N leaked inside quoted dialogue', () => {
  const prompt = '出场人物：@图片2金满堂；场景：@图片1石阶；道具：@图片3封山令。\n严禁字幕。\n0-4秒：金满堂说：「三日不还，@图片3封山令自会展开。」'
  const res = auditVideoPrompt(prompt, 10)
  const safety = res.dimensions.find(d => d.key === 'safety')!
  assert.equal(safety.status, 'fail')
  assert.match(safety.messages.join(' '), /引号台词内混入 @图片N/)
})

test('cross-shot continuity detects prop grip conflict and unanchored roll/stow', () => {
  const sb1 = {
    id: 1,
    storyboard_number: 1,
    scene_id: 2,
    video_prompt: '出场人物：@图片2陈不饿；场景：@图片1石阶；道具：@图片3破铁锅。\n严禁字幕。\n不复刻参考图原构图。\n0-4秒：35mm中景（下沿切在膝上），@图片2陈不饿双手端稳@图片3破铁锅。',
  }
  const sb2 = {
    id: 2,
    storyboard_number: 2,
    scene_id: 2,
    video_prompt: '出场人物：@图片2陈不饿；场景：@图片1石阶；道具：@图片3破铁锅。\n严禁字幕。\n不复刻参考图原构图。\n0-4秒：50mm近景（下沿切在胸口），@图片2陈不饿右手拎稳@图片3破铁锅，随从卷收封山令。',
  }
  const res = auditVideoPrompt(sb2.video_prompt, 10, '', {
    currentShotId: 2,
    currentShotNumber: 2,
    currentSceneId: 2,
    siblingShots: [sb1, sb2],
  })
  const cont = res.dimensions.find(d => d.key === 'continuity')!
  assert.equal(cont.status, 'warn')
  const msg = cont.messages.join(' ')
  assert.match(msg, /道具握持力度冲突.*破铁锅/)
  assert.match(msg, /卷收\/收起/)

  // Negated single-hand prohibition must not trigger false conflict
  const sbSafe = {
    id: 3,
    storyboard_number: 3,
    scene_id: 2,
    video_prompt: '出场人物：@图片2陈不饿；场景：@图片1石阶；道具：@图片3破铁锅。\n严禁字幕。\n不复刻参考图原构图，严禁单手拎@图片3破铁锅。\n0-4秒：35mm中景（下沿切在膝上），@图片2陈不饿双手端稳@图片3破铁锅。',
  }
  const safeRes = auditVideoPrompt(sbSafe.video_prompt, 10, '', {
    currentShotId: 3,
    currentShotNumber: 3,
    currentSceneId: 2,
    siblingShots: [sb1, sbSafe],
  })
  assert.equal(safeRes.dimensions.find(d => d.key === 'continuity')!.status, 'pass')
})

test('physics checks flag slow pacing dead-air and standalone snap actions (anti-slow-motion)', () => {
  const slowPrompt = '出场人物：@图片2沈昭宁；场景：@图片1沈府喜堂。\n严禁字幕。\n5-7秒：85mm特写，她抬掌打翻@图片3黑陶药碗，黑汁泼出。'
  const r1 = auditVideoPrompt(slowPrompt, 10)
  const ph1 = r1.dimensions.find(d => d.key === 'physics')!
  assert.equal(ph1.status, 'warn')
  const m1 = ph1.messages.join(' ')
  assert.match(m1, /无台词镜头长达 10s/)
  assert.match(m1, /慢动作/)

  // Tight realtime action passes cleanly
  const fastPrompt = '出场人物：@图片2沈昭宁；场景：@图片1沈府喜堂。\n严禁字幕。常速实时速度，严禁慢动作。\n0-4秒：沈昭宁开口：「让一步？父亲要侯府的门路，拿自己的名字去换。」\n4-5秒：常速实时，她抬掌打翻黑陶碗瞬间坠地碎成三块。'
  const r2 = auditVideoPrompt(fastPrompt, 5)
  assert.equal(r2.dimensions.find(d => d.key === 'physics')!.status, 'pass')
})

test('Hellgrid checks flag dead-eye close-ups and context leakage tokens', () => {
  const bad = '出场人物：@图片2沈昭宁；场景：@图片1沈府喜堂。\n严禁字幕。\n0-4秒：65mm近景（下沿切锁骨），同上，沈昭宁坐在桌边说话。'
  const r = auditVideoPrompt(bad, 4)
  const perf = r.dimensions.find(d => d.key === 'performance')!
  const safe = r.dimensions.find(d => d.key === 'safety')!
  assert.equal(perf.status, 'warn')
  assert.match(perf.messages.join(' '), /死鱼眼|眼神生命力/)
  assert.equal(safe.status, 'warn')
  assert.match(safe.messages.join(' '), /上下文泄漏词.*同上/)

  const good = '出场人物：@图片2沈昭宁；场景：@图片1沈府喜堂。\n严禁字幕。\n0-4秒：65mm近景（下沿切锁骨），画右@图片2沈昭宁目光先扫向桌面再抬眼锁住画左，指节泛白，开口：「说。」'
  const rg = auditVideoPrompt(good, 4)
  assert.equal(rg.dimensions.find(d => d.key === 'performance')!.status, 'pass')
  assert.equal(rg.dimensions.find(d => d.key === 'safety')!.status, 'pass')
})

test('VFX overload warns when >=3 major VFX mechanics stack, and single VFX shot passes cleanly', () => {
  const crowded = '出场人物：@图片2侠客；场景：@图片1竹林。\n严禁字幕。\n0-5秒：子弹时间环绕，叠加甩镜 Whip Pan 和冲击帧 Impact Frame 与 FPV 穿越机俯冲。'
  const rc = auditVideoPrompt(crowded, 5)
  const phc = rc.dimensions.find(d => d.key === 'physics')!
  assert.equal(phc.status, 'warn')
  assert.match(phc.messages.join(' '), /单镜堆叠过多强特效/)

  const clean = '出场人物：@图片2侠客；场景：@图片1竹林。\n严禁字幕。\n0-4秒：双剑相撞瞬间闪现 2 帧黑白冲击帧 Impact Frame，随后碎屑炸开。'
  const rk = auditVideoPrompt(clean, 4)
  assert.equal(rk.dimensions.find(d => d.key === 'physics')!.status, 'pass')
})
