import test from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { redactSensitiveValue, sanitizeBodyForLog } from '../src/middleware/logger.js'
import authRoutes, { resetLoginRateLimit } from '../src/routes/auth.js'

test('logger redacts API keys, tokens, and passwords in JSON bodies', () => {
  const raw = JSON.stringify({
    name: 'OpenAI',
    api_key: 'sk-super-secret-123456',
    nested: { secretAccessKey: 'ak-secret', password: 'hunter2' },
    token: 'my-access-token',
  })
  const out = sanitizeBodyForLog(raw)
  assert.doesNotMatch(out, /sk-super-secret-123456/)
  assert.doesNotMatch(out, /ak-secret/)
  assert.doesNotMatch(out, /hunter2/)
  assert.doesNotMatch(out, /my-access-token/)
  assert.match(out, /\[REDACTED\]/)
  assert.match(out, /OpenAI/)

  const redacted = redactSensitiveValue({ apiKey: 'xyz', safe: 'ok' }) as any
  assert.equal(redacted.apiKey, '[REDACTED]')
  assert.equal(redacted.safe, 'ok')
})

test('auth login applies per-IP rate limiting after repeated failures', async () => {
  const prev = process.env.KINOLAB_ACCESS_TOKEN
  try {
    process.env.KINOLAB_ACCESS_TOKEN = 'correct-token-xyz'
    resetLoginRateLimit()
    const app = new Hono()
    app.route('/api/v1/auth', authRoutes)

    for (let i = 0; i < 10; i++) {
      const r = await app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'wrong' }),
      })
      assert.equal(r.status, 401)
    }
    const blocked = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'correct-token-xyz' }),
    })
    assert.equal(blocked.status, 429)
  } finally {
    resetLoginRateLimit()
    if (prev === undefined) delete process.env.KINOLAB_ACCESS_TOKEN
    else process.env.KINOLAB_ACCESS_TOKEN = prev
  }
})
