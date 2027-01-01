import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const epPath = path.resolve(import.meta.dirname, '../app/views/drama/episode.vue')
const modalPath = path.resolve(import.meta.dirname, '../app/components/episode/EpisodeAssetDetailModal.vue')

test('asset cards sync active server image tasks and prioritize generating state over ready/regen', () => {
  const ep = fs.readFileSync(epPath, 'utf8')
  assert.match(ep, /const activeImageTasks = computed/)
  assert.match(ep, /Number\(t\.character_id\) === Number\(id\) && !t\.styling_id/)
  assert.match(ep, /Number\(t\.styling_id\) === Number\(stylingId\)/)
  assert.match(ep, /Number\(t\.scene_id\) === Number\(id\)/)
  assert.match(ep, /Number\(t\.prop_id\) === Number\(id\)/)
  assert.match(ep, /:pending-styling-ids="mergedPendingStylingIds"/)
  assert.match(ep, /isPendingCharImage\(c\.id\) \? t\('episode\.asset\.generating'\)/)
  assert.match(ep, /isPendingSceneImage\(s\.id\) \? t\('episode\.asset\.generating'\)/)
  assert.match(ep, /isPendingPropImage\(p\.id\) \? t\('episode\.asset\.generating'\)/)
  const modal = fs.readFileSync(modalPath, 'utf8')
  assert.match(modal, /if \(props\.isImagePending\) return t\('episode\.asset\.generating'\)/)
})
