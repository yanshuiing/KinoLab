import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.SQLITE_PATH = ':memory:'
process.env.MYSQL_AUTO_IMPORT = 'false'

const { db, schema } = await import('../src/db/index.ts')
const { storyboardTools } = await import('../src/agents/tools/storyboard-tools.ts')
const { RequestContext } = await import('@mastra/core/request-context')

test('read_storyboard_context with storyboard_id returns previous_storyboard and next_storyboard', async () => {
  const now = new Date().toISOString()
  const [drama] = await db.insert(schema.dramas).values({ title: '连戏测试', createdAt: now, updatedAt: now }).returning()
  const [ep] = await db.insert(schema.episodes).values({
    dramaId: drama.id,
    episodeNumber: 1,
    title: 'EP1',
    scriptContent: '## S01 | 内景 · 值班室 | 夜晚\n许知遥看纸条。林小满冲进来。',
    createdAt: now,
    updatedAt: now,
  }).returning()
  const [scene] = await db.insert(schema.scenes).values({
    dramaId: drama.id,
    location: '值班室',
    time: '夜晚',
    prompt: '复古值班室',
    createdAt: now,
    updatedAt: now,
  }).returning()
  const sbs = await db.insert(schema.storyboards).values([
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 1, title: '接留言', description: '许知遥盯纸条凝住', duration: 9, createdAt: now, updatedAt: now },
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 2, title: '冲进来', description: '林小满掀帘冲入', duration: 9, createdAt: now, updatedAt: now },
    { episodeId: ep.id, sceneId: scene.id, storyboardNumber: 3, title: '拨电话', description: '许知遥写完复核拨号', duration: 9, createdAt: now, updatedAt: now },
  ]).returning()

  const rc = new RequestContext()
  rc.set('episodeId', ep.id)
  rc.set('dramaId', drama.id)

  const res = await storyboardTools.readStoryboardContext.execute!({ storyboard_id: sbs[1].id }, { requestContext: rc }) as any
  assert.equal(res.existing_storyboards.length, 1)
  assert.equal(res.previous_storyboard?.shot_number, 1)
  assert.equal(res.previous_storyboard?.title, '接留言')
  assert.equal(res.next_storyboard?.shot_number, 3)
  assert.equal(res.next_storyboard?.title, '拨电话')
  assert.equal(res.script, undefined, 'single-shot read should still omit full script')

  const firstRes = await storyboardTools.readStoryboardContext.execute!({ storyboard_id: sbs[0].id }, { requestContext: rc }) as any
  assert.equal(firstRes.previous_storyboard, null)
  assert.equal(firstRes.next_storyboard?.shot_number, 2)
})

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('POST /storyboards/:id/use-prev-last-frame extracts last frame and guards invalid cases', async () => {
  const { DATA_ROOT } = await import('../src/utils/paths.ts')
  const { ffmpegPath } = await import('../src/utils/ffmpeg.ts')
  const { default: storyboardsRoute } = await import('../src/routes/storyboards.ts')
  const { Hono } = await import('hono')

  const app = new Hono()
  app.route('/api/v1/storyboards', storyboardsRoute)

  const tmpRel = `static/videos/_test_prev_frame_${Date.now()}.mp4`
  const tmpAbs = path.join(path.resolve(DATA_ROOT), tmpRel)
  fs.mkdirSync(path.dirname(tmpAbs), { recursive: true })
  execFileSync(ffmpegPath, [
    '-y', '-f', 'lavfi', '-i', 'color=c=0x224466:s=160x90:d=0.6:r=10',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tmpAbs,
  ], { stdio: 'ignore' })

  const now = new Date().toISOString()
  const [drama] = await db.insert(schema.dramas).values({ title: '尾帧测试', createdAt: now, updatedAt: now }).returning()
  const [ep] = await db.insert(schema.episodes).values({ dramaId: drama.id, episodeNumber: 1, title: 'EP', createdAt: now, updatedAt: now }).returning()
  const [sb1, sb2, sb3] = await db.insert(schema.storyboards).values([
    { episodeId: ep.id, storyboardNumber: 1, title: 'S1', videoUrl: tmpRel, duration: 5, createdAt: now, updatedAt: now },
    { episodeId: ep.id, storyboardNumber: 2, title: 'S2', duration: 5, createdAt: now, updatedAt: now },
    { episodeId: ep.id, storyboardNumber: 3, title: 'S3', duration: 5, createdAt: now, updatedAt: now },
  ]).returning()

  let extractedAbs = ''
  try {
    // 1. First shot has no previous shot -> 400
    const r1 = await app.request(`/api/v1/storyboards/${sb1.id}/use-prev-last-frame`, { method: 'POST' })
    assert.equal(r1.status, 400)

    // 2. Shot 3's previous shot (S2) has no video -> 400
    const r3 = await app.request(`/api/v1/storyboards/${sb3.id}/use-prev-last-frame`, { method: 'POST' })
    assert.equal(r3.status, 400)

    // 3. Shot 2 extracts S1's final frame -> 200 and persists first_frame_image
    const r2 = await app.request(`/api/v1/storyboards/${sb2.id}/use-prev-last-frame`, { method: 'POST' })
    assert.equal(r2.status, 200)
    const body = await r2.json() as any
    assert.equal(body.data.source_storyboard_id, sb1.id)
    assert.equal(body.data.source_storyboard_number, 1)
    assert.match(body.data.first_frame_image, /^static\/images\/refs\/sb-\d+-prev-\d+-[a-zA-Z0-9_-]+-\d+\.jpg$/)
    extractedAbs = path.join(path.resolve(DATA_ROOT), body.data.first_frame_image)
    assert.ok(fs.existsSync(extractedAbs) && fs.statSync(extractedAbs).size > 200)

    const [fresh] = await db.select().from(schema.storyboards).where((await import('drizzle-orm')).eq(schema.storyboards.id, sb2.id))
    assert.equal(fresh.firstFrameImage, body.data.first_frame_image)
  } finally {
    if (fs.existsSync(tmpAbs)) fs.unlinkSync(tmpAbs)
    if (extractedAbs && fs.existsSync(extractedAbs)) fs.unlinkSync(extractedAbs)
  }
})
