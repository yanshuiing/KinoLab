import type { MiddlewareHandler } from 'hono'

const colors = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
}

const SENSITIVE_KEY_RE = /^(api_?key|secret(_?access)?_?key|access_?key|access_?token|auth_?token|token|password|authorization|cookie|secret)$/i
const MAX_LOG_BODY_BYTES = 16 * 1024

export function redactSensitiveValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitiveValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== undefined && v !== null && v !== '') {
        out[k] = '[REDACTED]'
      } else {
        out[k] = redactSensitiveValue(v)
      }
    }
    return out
  }
  return value
}

export function sanitizeBodyForLog(rawText: string): string {
  if (!rawText) return ''
  let sanitized = rawText
  try {
    const parsed = JSON.parse(rawText)
    sanitized = JSON.stringify(redactSensitiveValue(parsed))
  } catch {
    // Non-JSON body: mask common key=value secrets
    sanitized = rawText.replace(
      /(api_?key|secret|token|password|authorization)=([^&\s]+)/gi,
      '$1=[REDACTED]',
    )
  }
  return sanitized.length > 500 ? sanitized.slice(0, 500) + '...' : sanitized
}

function statusColor(status: number): string {
  if (status >= 500) return colors.red
  if (status >= 400) return colors.yellow
  if (status >= 300) return colors.cyan
  return colors.green
}

function formatTime(): string {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

/**
 * 全局日志中间件 — 打印请求方法/路径/状态/耗时/脱敏请求体
 */
export const requestLogger: MiddlewareHandler = async (c, next) => {
  const method = c.req.method
  const path = c.req.path
  const start = performance.now()

  const time = formatTime()
  let bodyInfo = ''
  const isFileUpload = c.req.header('content-type')?.toLowerCase().startsWith('multipart/form-data')
  const isSensitivePath = path === '/api/v1/auth/login'
  const contentLength = Number(c.req.header('content-length') || 0)
  if (!isFileUpload && !isSensitivePath && contentLength <= MAX_LOG_BODY_BYTES && ['POST', 'PUT', 'PATCH'].includes(method)) {
    try {
      const clone = c.req.raw.clone()
      const text = await clone.text()
      if (text) {
        bodyInfo = `\n  ${colors.dim}body: ${sanitizeBodyForLog(text)}${colors.reset}`
      }
    } catch {}
  }

  console.log(`${colors.dim}${time}${colors.reset} ${colors.cyan}${method}${colors.reset} ${path}${bodyInfo}`)

  await next()

  const ms = (performance.now() - start).toFixed(0)
  const status = c.res.status
  const sc = statusColor(status)
  console.log(`${colors.dim}${time}${colors.reset} ${colors.cyan}${method}${colors.reset} ${path} ${sc}${status}${colors.reset} ${colors.dim}${ms}ms${colors.reset}`)
}

/**
 * 全局错误处理 — 捕获未处理异常，打印完整堆栈
 */
export const errorHandler: MiddlewareHandler = async (c, next) => {
  try {
    await next()
  } catch (err: any) {
    const status = err.status || 500
    console.error(`${colors.red}[ERROR]${colors.reset} ${c.req.method} ${c.req.path} ${status}: ${err.message}`)
    if (err.stack) console.error(`${colors.dim}${err.stack}${colors.reset}`)
    return c.json({ code: status, message: status >= 500 ? '服务器内部错误' : (err.message || '请求失败') }, status)
  }
}
