import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Read and verify screenplay.ts cue parsing + flex-shrink CSS guards
const screenplaySrc = fs.readFileSync(path.resolve('app/utils/screenplay.ts'), 'utf8')
const cssSrc = fs.readFileSync(path.resolve('app/assets/episode-studio.css'), 'utf8')

test('screenplay DIALOGUE_RE extracts both colon-before and colon-after cues', () => {
  const match = screenplaySrc.match(/const DIALOGUE_RE = (\/.+\/[a-z]*)/)
  assert.ok(match, 'DIALOGUE_RE should exist')
  const re = eval(match[1])

  const colonBefore = '许知遥：（沉稳）留言提到旧厂房和换班时的设备风险。'.match(re)
  assert.ok(colonBefore)
  assert.equal(colonBefore[1], '许知遥')
  assert.equal(colonBefore[2], undefined)
  assert.equal(colonBefore[3], '沉稳')
  assert.equal(colonBefore[4], '留言提到旧厂房和换班时的设备风险。')

  const colonAfter = '林小满（急切）：你先打给厂里！'.match(re)
  assert.ok(colonAfter)
  assert.equal(colonAfter[1], '林小满')
  assert.equal(colonAfter[2], '急切')
  assert.equal(colonAfter[3], undefined)
  assert.equal(colonAfter[4], '你先打给厂里！')

  const plain = '许知遥：收到。'.match(re)
  assert.ok(plain)
  assert.equal(plain[1], '许知遥')
  assert.equal(plain[2], undefined)
  assert.equal(plain[3], undefined)
  assert.equal(plain[4], '收到。')

  const both = '许知遥（低声）：（停顿）留着。'.match(re)
  assert.ok(both)
  assert.equal(both[2], '低声')
  assert.equal(both[3], '停顿')
  assert.equal(both[4], '留着。')
})

test('screenplay reader & scrollable flex-column items prevent vertical shrinking/clipping', () => {
  for (const selector of [
    '.sp-scene-card',
    '.sp-dialogue',
    '.sp-vo',
    '.shot-rail-item',
    '.ws-editor-col > .ws-card',
    '.video-task-list .video-task-row',
    '.export-main > *',
    '.task-drawer .gen-task-row',
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(escaped + '\\s*\\{[^}]*flex-shrink\\s*:\\s*0', 's')
    assert.match(cssSrc, re, `${selector} must declare flex-shrink: 0`)
  }
  assert.match(cssSrc, /\.script-blueprint-stage\s*\{[^}]*justify-content\s*:\s*safe center/, 'blueprint stage should use safe center')
})

test('screenplay METADATA_LABEL_RE prevents metadata lines from being parsed as dialogue', () => {
  const match = screenplaySrc.match(/const METADATA_LABEL_RE = (\/.+\/[a-z]*)/)
  assert.ok(match, 'METADATA_LABEL_RE should exist')
  const re = eval(match[1])
  for (const label of ['类型', '风格', '章节', '状态', '编剧', '简介']) {
    assert.match(label, re, `${label} should be treated as metadata`)
  }
  for (const name of ['许知遥', '林小满', '陈默']) {
    assert.doesNotMatch(name, re, `${name} should remain a valid speaker`)
  }
})

test('homepage style-dot-label and video-task-loc truncate with ellipsis', () => {
  const idx = fs.readFileSync(path.resolve('app/pages/index.vue'), 'utf8')
  assert.match(idx, /\.style-dot-label\s*\{[^}]*text-overflow\s*:\s*ellipsis/)
  assert.match(cssSrc, /\.video-task-loc\s*\{[^}]*text-overflow\s*:\s*ellipsis/)
})
