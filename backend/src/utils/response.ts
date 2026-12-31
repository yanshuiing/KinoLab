import type { Context } from 'hono'

export function success(c: Context, data: any = null) {
  return c.json({ code: 200, data, message: 'success' })
}

export function created(c: Context, data: any = null) {
  return c.json({ code: 201, data, message: 'created' }, 201)
}

export function badRequest(c: Context, message = '请求参数错误') {
  return c.json({ code: 400, message }, 400)
}

export function notFound(c: Context, message = '资源不存在') {
  return c.json({ code: 404, message }, 404)
}

export function serverError(c: Context, message = '服务器内部错误') {
  return c.json({ code: 500, message }, 500)
}

export function now() {
  return new Date().toISOString()
}

/** 解析正整数路由参数，非法值（NaN / 0 / 负数 / 小数）返回 null */
export function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null
  const n = Number(raw.trim())
  return Number.isSafeInteger(n) && n > 0 ? n : null
}
