import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { eq } from 'drizzle-orm'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kinolab-quota-guard-'))
process.env.SQLITE_PATH = path.join(root, 'test.sqlite3')
process.env.KINOLAB_DATA_DIR = root
process.env.STORAGE_PATH = path.join(root, 'static')
process.env.MYSQL_AUTO_IMPORT = 'false'

const { db, schema } = await import('../src/db/index.ts')
const { generateVideo, recoverVideoTask } = await import('../src/services/generation.ts')
const {
  classifyUpstreamErrorCode,
  isCoolingRateLimitError,
  isQuotaExhaustedError,
} = await import('../src/services/task-error-classifier.ts')
const { inspectStoryboardBatchHabits } = await import('../src/agents/tools/storyboard-tools.ts')

test('task-error-classifier distinguishes non-recoverable quota exhaustion from transient cooling 429', () => {
  const quotaMsg = '已登录账号: weekly_video_quota (You’ve reached your weekly video generation limit. 近 7 天的视频生成额度已用完)'
  assert.equal(isQuotaExhaustedError(quotaMsg), true)
  assert.equal(isCoolingRateLimitError(quotaMsg), false)
  assert.equal(classifyUpstreamErrorCode(quotaMsg, 'generation_failed'), 'quota_exhausted')

  const coolingMsg = 'API error 429: {"error":{"code":"all_accounts_cooling","message":"池内所有 Muse 账号都在冷却或最小间隔限制中，请稍后再试"}}'
  assert.equal(isQuotaExhaustedError(coolingMsg), false)
  assert.equal(isCoolingRateLimitError(coolingMsg), true)
  assert.equal(classifyUpstreamErrorCode(coolingMsg), 'rate_limited')

  assert.equal(classifyUpstreamErrorCode('video_transfer_failed', 'generation_failed'), 'delivery_failed')
  assert.equal(classifyUpstreamErrorCode('some other error', 'generation_failed'), 'generation_failed')
})

test('generateVideo fast-fails on HTTP 429 weekly_video_quota without retries and recoverVideoTask rejects quota_exhausted', async () => {
  let upstreamCalls = 0
  const server = http.createServer((_req, res) => {
    upstreamCalls++
    res.writeHead(429, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      error: {
        code: 'weekly_video_quota',
        message: 'You’ve reached your weekly video generation limit. 近 7 天的视频生成额度已用完',
      },
    }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as any).port
  const ts = new Date().toISOString()

  try {
    const cfg = db.insert(schema.aiServiceConfigs).values({
      serviceType: 'video',
      provider: 'openai-compatible',
      name: 'Mock Muse',
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: 'test-key',
      model: JSON.stringify(['muse-video']),
      isDefault: true,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    }).returning().get()

    const taskId = await generateVideo({
      prompt: '出场人物：@沈砚；场景：@朔关客栈。\n0-5秒：@朔关客栈，@沈砚推门。',
      model: 'muse-video',
      duration: 5,
      configId: cfg.id,
    })

    // Poll local SQLite until async job fails
    let row: typeof schema.sysTask.$inferSelect | undefined
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 50))
      row = db.select().from(schema.sysTask).where(eq(schema.sysTask.id, taskId)).get()
      if (row?.status === 'failed') break
    }
    assert.equal(row?.status, 'failed')
    assert.equal(row?.errorCode, 'quota_exhausted')
    assert.equal(upstreamCalls, 1, 'should fast-fail on weekly_video_quota without 4x retry')

    await assert.rejects(
      recoverVideoTask(taskId),
      /额度已耗尽|未保存上游任务编号/,
    )

    // Also test recoverVideoTask directly on a polled task that already failed with quota_exhausted
    const polledTask = db.insert(schema.sysTask).values({
      type: 'video',
      provider: 'openai-compatible',
      configId: cfg.id,
      configBaseUrl: cfg.baseUrl,
      taskId: 'upstream-task-999',
      status: 'failed',
      errorCode: 'quota_exhausted',
      errorMsg: 'weekly_video_quota',
      createdAt: ts,
      updatedAt: ts,
    }).returning().get()

    await assert.rejects(
      recoverVideoTask(polledTask.id),
      /额度已耗尽/,
    )
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('inspectStoryboardBatchHabits catches missing dialogue in video_prompt and missing atmosphere', () => {
  const warnings = inspectStoryboardBatchHabits([
    {
      shot_number: 1,
      description: '【镜头1】沈砚抬手摔碎酒碗，冷笑说：「这碗酒，算我替七年前还你的。」【镜头2】啪的一声碎裂。',
      video_prompt: '出场人物：@沈砚；场景：@客栈。\n0-3秒：@客栈，@沈砚摔碎酒碗冷笑说话。',
      atmosphere: '',
    },
    {
      shot_number: 2,
      description: '【镜头1】陆归尘冷声说：「银子留下，命拿走。」',
      video_prompt: '出场人物：@陆归尘；场景：@客栈。\n0-4秒：@客栈，@陆归尘开口：「银子留下，命拿走。」',
      atmosphere: '昏暗炭火冷光，寒气逼人',
    },
  ])

  assert.equal(warnings.length, 2)
  assert.match(warnings[0], /#1.*atmosphere/)
  assert.match(warnings[1], /#1.*漏掉了.*这碗酒，算我替七年前还你的/)
})
