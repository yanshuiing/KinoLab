import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'

const execFileAsync = promisify(execFile)

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kinolab-post-probe-'))
process.env.SQLITE_PATH = path.join(root, 'test.sqlite3')
process.env.KINOLAB_DATA_DIR = root
process.env.STORAGE_PATH = path.join(root, 'static')
process.env.MYSQL_AUTO_IMPORT = 'false'

const { db, schema } = await import('../src/db/index.ts')
const { ffmpegPath } = await import('../src/utils/ffmpeg.ts')
const { generateVideo } = await import('../src/services/generation.ts')
const tasksRouter = (await import('../src/routes/tasks.ts')).default
const episodesRouter = (await import('../src/routes/episodes.ts')).default

test('handleVideoComplete probes downloaded MP4, syncs storyboard.duration, and surfaces qc_warnings for truncated/silent clips', async () => {
  assert.ok(ffmpegPath, 'ffmpeg-static must be available')
  const sampleMp4 = path.join(root, 'sample-2s.mp4')
  await execFileAsync(ffmpegPath!, [
    '-y', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:d=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', sampleMp4,
  ])
  const mp4Bytes = await fs.readFile(sampleMp4)

  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/videos') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ status: 'completed', url: `http://127.0.0.1:${(server.address() as any).port}/clip.mp4` }))
      return
    }
    if (req.method === 'GET' && req.url === '/clip.mp4') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(mp4Bytes.length) })
      res.end(mp4Bytes)
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as any).port
  const ts = new Date().toISOString()

  try {
    const drama = db.insert(schema.dramas).values({ title: 'Probe test', aspectRatio: '16:9', createdAt: ts, updatedAt: ts }).returning().get()
    const ep = db.insert(schema.episodes).values({ dramaId: drama.id, episodeNumber: 1, title: 'Ep 1', createdAt: ts, updatedAt: ts }).returning().get()
    const sb = db.insert(schema.storyboards).values({ episodeId: ep.id, storyboardNumber: 1, title: 'Shot 1', duration: 8, createdAt: ts, updatedAt: ts }).returning().get()
    const cfg = db.insert(schema.aiServiceConfigs).values({
      serviceType: 'video',
      provider: 'openai-compatible',
      name: 'Mock Video',
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: 'test-key',
      model: JSON.stringify(['muse-video']),
      isDefault: true,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    }).returning().get()

    const taskId = await generateVideo({
      storyboardId: sb.id,
      dramaId: drama.id,
      prompt: '出场人物：@角色；场景：@场景。\n0-8秒：@场景，@角色开口说话。',
      model: 'muse-video',
      duration: 8,
      aspectRatio: '16:9',
      generateAudio: true,
      configId: cfg.id,
    })

    let row: typeof schema.sysTask.$inferSelect | undefined
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 50))
      row = db.select().from(schema.sysTask).where(eq(schema.sysTask.id, taskId)).get()
      if (row?.status === 'completed' || row?.status === 'failed') break
    }
    assert.equal(row?.status, 'completed')

    const freshSb = db.select().from(schema.storyboards).where(eq(schema.storyboards.id, sb.id)).get()!
    assert.equal(freshSb.duration, 2, 'storyboard.duration should sync to probed 2s MP4 duration')

    const app = new Hono()
    app.route('/tasks', tasksRouter)
    app.route('/episodes', episodesRouter)

    const taskRes = await (await app.request(`/tasks/${taskId}`)).json()
    assert.deepEqual(taskRes.data.video_specs, { width: 640, height: 360, hasAudio: false, durationSec: 2 })
    assert.ok(taskRes.data.qc_warnings.some((w: string) => w.includes('与请求 8s 偏差较大')))
    assert.ok(taskRes.data.qc_warnings.some((w: string) => w.includes('未检测到音频轨')))

    const epTasksRes = await (await app.request(`/episodes/${ep.id}/generation-tasks`)).json()
    assert.equal(epTasksRes.data.tasks[0].video_specs.durationSec, 2)
    assert.equal(epTasksRes.data.tasks[0].qc_warnings.length, 2)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await fs.rm(root, { recursive: true, force: true })
  }
})
