/**
 * 上游任务错误分类器 — 区分「不可短期恢复的额度耗尽」与「可退避重试的账号池冷却 / 限流」
 */

const QUOTA_EXHAUSTED_RE = /weekly_video_quota|reached your weekly|quota_exceeded|insufficient_quota|billing_hard_limit|近\s*7\s*天.*额度已用完|视频生成额度已用完|额度已用完|额度不足|余额不足/i

const COOLING_RATE_LIMIT_RE = /all_accounts_cooling|rate_limit_error|too many requests|冷却|最小间隔限制/i

const HTTP_429_RE = /(?:^|\D)429(?:\D|$)/

export function isQuotaExhaustedError(message: string | null | undefined): boolean {
  const raw = String(message || '')
  return QUOTA_EXHAUSTED_RE.test(raw)
}

export function isCoolingRateLimitError(message: string | null | undefined): boolean {
  const raw = String(message || '')
  if (!raw || isQuotaExhaustedError(raw)) return false
  return COOLING_RATE_LIMIT_RE.test(raw) || HTTP_429_RE.test(raw)
}

export function classifyUpstreamErrorCode(
  message: string | null | undefined,
  fallbackCode?: string,
): string | undefined {
  const raw = String(message || '')
  if (isQuotaExhaustedError(raw)) return 'quota_exhausted'
  if (/video_transfer_failed/i.test(raw)) return 'delivery_failed'
  if (isCoolingRateLimitError(raw)) return 'rate_limited'
  return fallbackCode
}
