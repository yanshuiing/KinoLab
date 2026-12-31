import { Hono } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import {
  SESSION_COOKIE_NAME,
  createSessionValue,
  isAuthRequired,
  isRequestAuthenticated,
  verifyAccessToken,
} from '../middleware/auth.js'
import { badRequest, success } from '../utils/response.js'

const app = new Hono()

const LOGIN_MAX_FAILURES = 10
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const loginFailures = new Map<string, { count: number; resetAt: number }>()

function clientKey(c: any): string {
  const trustProxy = (process.env.TRUST_PROXY_HEADERS || '').toLowerCase() === 'true'
  if (trustProxy) {
    const fwd = c.req.header('x-forwarded-for')
    if (fwd) return fwd.split(',')[0].trim()
  }
  return c.req.header('x-real-ip') || 'local'
}

export function resetLoginRateLimit() {
  loginFailures.clear()
}

app.get('/status', (c) => {
  return success(c, {
    required: isAuthRequired(),
    authenticated: isRequestAuthenticated(c),
  })
})

app.post('/login', async (c) => {
  if (!isAuthRequired()) {
    return success(c, { required: false, authenticated: true })
  }
  const key = clientKey(c)
  const nowMs = Date.now()
  const rec = loginFailures.get(key)
  if (rec && rec.resetAt > nowMs && rec.count >= LOGIN_MAX_FAILURES) {
    const retryAfter = Math.max(1, Math.ceil((rec.resetAt - nowMs) / 1000))
    c.header('Retry-After', String(retryAfter))
    return c.json({ code: 429, message: '尝试次数过多，请稍后再试' }, 429)
  }

  const body = await c.req.json().catch(() => ({}))
  const token = typeof body?.token === 'string' ? body.token : ''
  if (!token.trim()) {
    return badRequest(c, '请输入访问口令')
  }
  if (!verifyAccessToken(token)) {
    const nextRec = (!rec || rec.resetAt <= nowMs)
      ? { count: 1, resetAt: nowMs + LOGIN_WINDOW_MS }
      : { count: rec.count + 1, resetAt: rec.resetAt }
    loginFailures.set(key, nextRec)
    return c.json({ code: 401, message: '访问口令错误' }, 401)
  }

  loginFailures.delete(key)
  const secureCookie = (process.env.COOKIE_SECURE || '').toLowerCase() === 'true'
  setCookie(c, SESSION_COOKIE_NAME, createSessionValue(), {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: secureCookie,
    maxAge: 60 * 60 * 24 * 30, // 30 天免重复输入
  })

  return success(c, { required: true, authenticated: true })
})

app.post('/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' })
  return success(c, {
    required: isAuthRequired(),
    authenticated: !isAuthRequired(),
  })
})

export default app
