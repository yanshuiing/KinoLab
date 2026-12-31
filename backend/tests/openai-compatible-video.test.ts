import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OpenAICompatibleVideoAdapter } from '../src/services/adapters/openai-video'
import { getVideoAdapter } from '../src/services/adapters/registry'
import { isOfficialProvider } from '../src/services/ai'

const adapter = new OpenAICompatibleVideoAdapter()
const config = {
  provider: 'openai-compatible',
  baseUrl: 'http://127.0.0.1:19735',
  apiKey: 'test-key',
  model: 'muse-video',
}

test('registry exposes openai-compatible video adapter', () => {
  assert.equal(getVideoAdapter('openai-compatible').provider, 'openai-compatible')
  assert.equal(isOfficialProvider('video', 'openai-compatible'), true)
})

test('buildGenerateRequest posts to /v1/videos with custom model', () => {
  const req = adapter.buildGenerateRequest(config, {
    id: 1,
    prompt: '水墨武侠刀剑对打',
    duration: 10,
    aspectRatio: '16:9',
    firstFrameUrl: 'https://example.com/first.jpg',
    referenceImageUrls: JSON.stringify(['https://example.com/face.jpg']),
  })
  assert.equal(req.url, 'http://127.0.0.1:19735/v1/videos')
  assert.equal(req.method, 'POST')
  assert.equal(req.headers.Authorization, 'Bearer test-key')
  assert.equal(req.body.model, 'muse-video')
  assert.equal(req.body.duration, 10)
  assert.equal(req.body.ratio, '16:9')
  assert.equal(req.body.image_url, 'https://example.com/first.jpg')
  assert.deepEqual(req.body.reference_images, ['https://example.com/face.jpg'])
})

test('baseUrl already ending in /v1 is not duplicated', () => {
  const req = adapter.buildGenerateRequest(
    { ...config, baseUrl: 'http://127.0.0.1:19735/v1' },
    { id: 1, prompt: 'hi' },
  )
  assert.equal(req.url, 'http://127.0.0.1:19735/v1/videos')
})

test('record model overrides config model; missing model throws', () => {
  const req = adapter.buildGenerateRequest(config, { id: 1, prompt: 'hi', model: 'other-model' })
  assert.equal(req.body.model, 'other-model')
  assert.throws(
    () => adapter.buildGenerateRequest({ ...config, model: '' }, { id: 1, prompt: 'hi' }),
    /模型名/,
  )
})

test('parseGenerateResponse handles async task and sync url', () => {
  assert.deepEqual(adapter.parseGenerateResponse({ id: 'task-1', status: 'queued' }),
    { isAsync: true, taskId: 'task-1' })
  const sync = adapter.parseGenerateResponse({ status: 'completed', url: 'https://x/v.mp4' })
  assert.equal(sync.isAsync, false)
  assert.equal(sync.videoUrl, 'https://x/v.mp4')
  assert.throws(() => adapter.parseGenerateResponse({ status: 'queued' }), /没有任务 id/)
})

test('poll request and response parsing', () => {
  const req = adapter.buildPollRequest(config, 'task/1')
  assert.equal(req.url, 'http://127.0.0.1:19735/v1/videos/task%2F1')
  assert.equal(adapter.parsePollResponse({ status: 'processing' }).status, 'processing')
  const done = adapter.parsePollResponse({ status: 'succeeded', output: { url: 'https://x/v.mp4' } })
  assert.equal(done.status, 'completed')
  assert.equal(done.videoUrl, 'https://x/v.mp4')
  const failed = adapter.parsePollResponse({ status: 'failed', error: { message: '审核未通过' } })
  assert.equal(failed.status, 'failed')
  assert.match(failed.error || '', /审核未通过/)
})
