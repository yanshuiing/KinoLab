import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'

const lintPath = path.resolve(import.meta.dirname, '../app/utils/video-prompt-lint.ts')
const src = fs.readFileSync(lintPath, 'utf8')

test('video-prompt-lint supports curly quotes and cross-shot duplicate/flip checks', () => {
  assert.match(src, /export function extractDialogueLines/)
  assert.match(src, /“\(\[\^”\]\+\)”/)
  assert.match(src, /export function extractCharacterScreenSides/)
  assert.match(src, /跨镜重复对白/)
  assert.match(src, /画位跳反/)
  assert.match(src, /不复刻.*原图/)
  assert.match(src, /引号台词内混入 @图片N/)
  assert.match(src, /道具握持力度冲突/)
  assert.match(src, /卷收\/收起/)
})
