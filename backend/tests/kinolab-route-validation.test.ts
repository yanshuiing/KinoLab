import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { requireNumericId } from '../src/utils/response.js'

describe('requireNumericId middleware', () => {
  it('allows positive integers and rejects NaN/0/negative/float/slug', async () => {
    const app = new Hono()
    app.use('/items/:id', requireNumericId('id'))
    app.get('/items/:id', c => c.json({ ok: true, id: Number(c.req.param('id')) }))

    for (const bad of ['abc', '0', '-3', '1.5', '12x']) {
      const res = await app.request(`/items/${bad}`)
      assert.equal(res.status, 400, `expected 400 for ${bad}`)
    }
    const ok = await app.request('/items/42')
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), { ok: true, id: 42 })
  })
})
