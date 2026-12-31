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

/** Hono 路由参数校验中间件：确保指定的多个参数都是正整数，否则直接返回 400 */
export function requireNumericId(...paramNames: string[]) {
  return async (c: Context, next: () => Promise<void>) => {
    for (const name of paramNames) {
      const val = c.req.param(name)
      if (val !== undefined && parsePositiveId(val) === null) {
        return badRequest(c, `无效的 ${name} 参数`)
      }
    }
    await next()
  }
}
