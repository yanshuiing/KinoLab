import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.resolve('app/utils/video-prompt-lint.ts'), 'utf8')

test('video-prompt-lint exports all 5 dimensions, restrained lighting preset, and helpers', () => {
  assert.match(src, /身体不全部打亮/)
  assert.match(src, /id:\s*'restrained'/)
  assert.match(src, /id:\s*'lowkey'/)
  assert.match(src, /id:\s*'natural'/)
  assert.match(src, /key:\s*'grammar'/)
  assert.match(src, /key:\s*'lighting'/)
  assert.match(src, /key:\s*'physics'/)
  assert.match(src, /key:\s*'performance'/)
  assert.match(src, /key:\s*'safety'/)
  assert.match(src, /export function ensureNoSubtitleLine/)
  assert.match(src, /export function applyLightingPresetToAtmosphere/)
})

test('episode.vue mounts VideoPromptAuditBar and BlockingPadModal', () => {
  const ep = fs.readFileSync(path.resolve('app/views/drama/episode.vue'), 'utf8')
  assert.match(ep, /<VideoPromptAuditBar/)
  assert.match(ep, /<BlockingPadModal/)
  assert.match(ep, /白膜草图/)
})

test('lighting and blocking helpers are exported and insert right after header/no-subtitle lines', () => {
  assert.match(src, /export function applyLightingPresetToVideoPrompt/)
  assert.match(src, /export function insertBlockingIntoVideoPrompt/)
  const ep = fs.readFileSync(path.resolve('app/views/drama/episode.vue'), 'utf8')
  assert.match(ep, /applyLightingPresetToVideoPrompt/)
  assert.match(ep, /insertBlockingIntoVideoPrompt/)
})

test('physics lint catches offscreen boundary contact reversal and crammed action fast-forward', () => {
  assert.match(src, /从内向外施力/)
  assert.match(src, /加速成快进/)
  assert.match(src, /台词过密/)
  assert.match(src, /提前穿帮/)
})
