export type FrameChainLevel = 'recommended' | 'optional' | 'avoid'

export interface FrameChainShot {
  id?: number | string
  storyboard_number?: number
  storyboardNumber?: number
  scene_id?: number | null
  sceneId?: number | null
  location?: string | null
  time?: string | null
  shot_type?: string | null
  shotType?: string | null
  angle?: string | null
  description?: string | null
  video_prompt?: string | null
  videoPrompt?: string | null
  character_ids?: number[] | null
  characterIds?: number[] | null
  video_url?: string | null
  videoUrl?: string | null
  first_frame_image?: string | null
  firstFrameImage?: string | null
  last_frame_image?: string | null
  lastFrameImage?: string | null
}

export interface FrameChainDecision {
  level: FrameChainLevel
  shouldAutoChain: boolean
  reason: string
}

const HARD_CUT_RE = /(?<!正)反打|掉头|180度|闪回|转场|硬切|第二天|三天后|次日|几小时后|数日后|与此同时|另一边|切回|蒙太奇/
const CONTINUITY_CUE_RE = /承接|延续|接上镜|接分镜\s*\d+|同一机位|保持.*(?:正打|反打|画位|轴线|不变)|仍在|仍持|紧接/

function scaleRank(text: string): number {
  if (/大特写|极近特写/.test(text)) return 5
  if (/特写/.test(text)) return 4
  if (/中近景/.test(text)) return 3
  if (/近景/.test(text)) return 3
  if (/双人中景|中景/.test(text)) return 2
  if (/中全景|全景|远景|广角/.test(text)) return 1
  return 0
}

function getCharIds(s: FrameChainShot): number[] {
  const arr = s.character_ids ?? s.characterIds
  return Array.isArray(arr) ? arr.map(Number).filter(n => Number.isFinite(n) && n > 0) : []
}

function getSceneKey(s: FrameChainShot): string {
  const sid = s.scene_id ?? s.sceneId
  if (sid != null && Number(sid) > 0) return `id:${Number(sid)}`
  const loc = (s.location || '').trim()
  return loc ? `loc:${loc}` : ''
}

function getNormTime(s: FrameChainShot): string {
  return (s.time || '').trim()
}

function getAngleAndLocText(s: FrameChainShot): string {
  return [s.location, s.shot_type ?? s.shotType, s.angle].filter(Boolean).join(' ')
}

function getBoundarySegment(shot: FrameChainShot, edge: 'first' | 'last'): string {
  const vp = (shot.video_prompt ?? shot.videoPrompt ?? '').replace(/\r\n/g, '\n').trim()
  if (vp) {
    const segs = vp.split('\n').map(l => l.trim()).filter(l => /^\d+(?:\.\d+)?\s*[-–~—]\s*\d+(?:\.\d+)?\s*秒/.test(l))
    if (segs.length) return edge === 'first' ? segs[0]! : segs[segs.length - 1]!
  }
  const desc = (shot.description || '').trim()
  if (desc) {
    const parts = desc.split(/(?=【镜头\d+】)/).map(s => s.trim()).filter(Boolean)
    if (parts.length) return edge === 'first' ? parts[0]! : parts[parts.length - 1]!
  }
  return ''
}

function extractHeaderCharacters(shot: FrameChainShot): string[] {
  const vp = (shot.video_prompt ?? shot.videoPrompt ?? '').replace(/\r\n/g, '\n').trim()
  const firstLine = vp.split('\n')[0] || ''
  const m = firstLine.match(/出场人物[：:]([^；;。\n]+)/)
  if (!m) return []
  return [...m[1]!.matchAll(/@(?:图片\d+)?([\u4e00-\u9fa5A-Za-z0-9_]+)/g)]
    .map(x => x[1]!.trim())
    .filter(n => n.length >= 2)
}

function extractSegmentSubjectFocus(shot: FrameChainShot, edge: 'first' | 'last'): string[] {
  const seg = getBoundarySegment(shot, edge)
  if (!seg) return []
  const headerChars = extractHeaderCharacters(shot)
  if (headerChars.length) {
    const hits = headerChars.filter(name => seg.includes(`@${name}`) || new RegExp(`@图片\\d+${name}`).test(seg))
    if (hits.length) return hits
    // Fallback to plain character name appearance inside that segment when @ wasn't repeated
    const plainHits = headerChars.filter(name => seg.includes(name))
    if (plainHits.length) return plainHits
  }
  return []
}

/**
 * Conservative deterministic classifier: decides whether `cur` should inherit
 * `prev`'s final video frame as `first_frame_image`.
 * - `avoid`: definitely do not chain (auto pipeline skips).
 * - `optional`: gray zone (auto pipeline skips; user may click manually).
 * - `recommended`: high-confidence continuous shot (auto pipeline chains safely).
 */
export function evaluatePrevFrameChain(
  prev: FrameChainShot | null | undefined,
  cur: FrameChainShot | null | undefined,
  opts?: { provider?: string | null },
): FrameChainDecision {
  if (!cur) return { level: 'avoid', shouldAutoChain: false, reason: '无当前分镜' }
  if (!prev) return { level: 'avoid', shouldAutoChain: false, reason: '首镜无需承接' }
  if (opts?.provider && opts.provider.toLowerCase() === 'aliyun') {
    return { level: 'avoid', shouldAutoChain: false, reason: '阿里云 Wan 不支持首帧与参考图混用' }
  }

  const prevScene = getSceneKey(prev)
  const curScene = getSceneKey(cur)
  if (prevScene && curScene && prevScene !== curScene) {
    return { level: 'avoid', shouldAutoChain: false, reason: '已切换场景或正反打视角' }
  }

  const prevTime = getNormTime(prev)
  const curTime = getNormTime(cur)
  if (prevTime && curTime && prevTime !== curTime) {
    return { level: 'avoid', shouldAutoChain: false, reason: `时间变化（${prevTime} → ${curTime}）` }
  }

  const curLocForCut = (prevScene && prevScene === curScene) ? (cur.location || '').replace(/（反打）$/g, '') : (cur.location || '')
  const metaText = `${curLocForCut} ${cur.shot_type ?? cur.shotType ?? ''} ${cur.angle || ''} ${cur.description || ''}`
  const vpHead = (cur.video_prompt ?? cur.videoPrompt ?? '').slice(0, 140)
  if (HARD_CUT_RE.test(metaText)) {
    // Allow "保持正打" / "正打" unless 反打/硬切/时间跳跃 appeared in cur
    const match = metaText.match(HARD_CUT_RE)
    if (match) {
      // Distinguish "正打切回" vs "反打" — any explicit 反打/掉头/闪回/时间跳跃 excludes auto-chaining
      return { level: 'avoid', shouldAutoChain: false, reason: `含切镜/反打或转场标记（「${match[0]}」）` }
    }
  }
  const bothReverse = (prevScene && prevScene === curScene) && (prev.location || '').includes('（反打）') && (cur.location || '').includes('（反打）')
  if (!bothReverse && /切.*180度反打|180度反打|摄影机掉头/.test(vpHead) && !/保持.*反打/.test(vpHead)) {
    return { level: 'avoid', shouldAutoChain: false, reason: '本镜切换为 180° 反打机位' }
  }

  const prevChars = getCharIds(prev)
  const curChars = getCharIds(cur)
  if (prevChars.length > 0 && curChars.length > 0) {
    const overlap = curChars.some(id => prevChars.includes(id))
    if (!overlap) {
      return { level: 'avoid', shouldAutoChain: false, reason: '出场角色无重叠' }
    }
  }

  const prevScale = scaleRank(prev.shot_type ?? prev.shotType ?? '') || scaleRank(getBoundarySegment(prev, 'last'))
  const curScale = scaleRank(cur.shot_type ?? cur.shotType ?? '') || scaleRank(getBoundarySegment(cur, 'first'))
  if (prevScale > 0 && curScale > 0 && Math.abs(prevScale - curScale) >= 3) {
    return { level: 'avoid', shouldAutoChain: false, reason: '景别跨度过大，挂尾帧易拉变形' }
  }

  // Disjoint boundary character focus (e.g. shot A ends solo on Role X, shot B opens solo on Role Y -> reverse cut, not I2V morph)
  const prevEndFocus = extractSegmentSubjectFocus(prev, 'last')
  const curStartFocus = extractSegmentSubjectFocus(cur, 'first')
  if (prevEndFocus.length > 0 && curStartFocus.length > 0) {
    const sharedSubject = curStartFocus.some(name => prevEndFocus.includes(name))
    if (!sharedSubject) {
      return {
        level: 'avoid',
        shouldAutoChain: false,
        reason: `上一镜末拍聚焦「${prevEndFocus.join('、')}」，本镜首拍聚焦「${curStartFocus.join('、')}」，应硬切而非强挂尾帧`,
      }
    }
  }

  const cueText = `${cur.description || ''}
${vpHead}`
  if (CONTINUITY_CUE_RE.test(cueText)) {
    return { level: 'recommended', shouldAutoChain: true, reason: '同场同时段且含顺接锚点' }
  }

  return { level: 'optional', shouldAutoChain: false, reason: '同场同时段但无明确顺接标记，可按需手动点' }
}

export interface FrameStaleInfo {
  stale: boolean
  autoExtracted: boolean
  sourceShotId?: number
  sourceSlug?: string
  reason: string
}

export interface HeadTailRefreshPlan {
  needPrevTail: boolean
  prevReason: string
  needNextHead: boolean
  nextReason: string
}

export function extractVideoSlug(url: string | null | undefined): string {
  const raw = (url || '').trim()
  if (!raw) return ''
  const base = raw.split('?')[0]!.split('/').pop() || ''
  const stem = base.replace(/\.[^.]+$/, '')
  return stem.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 32)
}

function parseAutoFrameMeta(
  frameUrl: string | null | undefined,
  dir: 'prev' | 'next',
): { autoExtracted: boolean; sourceShotId?: number; sourceSlug?: string } {
  const raw = (frameUrl || '').trim()
  if (!raw) return { autoExtracted: false }
  const file = raw.split('?')[0]!.split('/').pop() || ''
  // New format: sb-{cur}-{prev|next}-{srcId}-{slug}-{ts}.jpg
  const reNew = new RegExp(`^sb-\\d+-${dir}-(\\d+)-([a-zA-Z0-9_-]+)-(\\d+)\\.[a-zA-Z0-9]+$`)
  const mNew = file.match(reNew)
  if (mNew) {
    return { autoExtracted: true, sourceShotId: Number(mNew[1]), sourceSlug: mNew[2] }
  }
  // Legacy format: sb-{cur}-{prev|next}-{srcId}-{ts}.jpg
  const reOld = new RegExp(`^sb-\\d+-${dir}-(\\d+)-(\\d{10,})\\.[a-zA-Z0-9]+$`)
  const mOld = file.match(reOld)
  if (mOld) {
    return { autoExtracted: true, sourceShotId: Number(mOld[1]) }
  }
  return { autoExtracted: false }
}

/** Detect whether `cur.first_frame_image` came from an outdated/missing previous shot video */
export function isFirstFrameStale(
  cur: FrameChainShot | null | undefined,
  prev: FrameChainShot | null | undefined,
): FrameStaleInfo {
  const frameUrl = cur?.first_frame_image ?? cur?.firstFrameImage ?? ''
  const meta = parseAutoFrameMeta(frameUrl, 'prev')
  if (!meta.autoExtracted) return { stale: false, autoExtracted: false, reason: '' }
  const prevUrl = prev?.video_url ?? prev?.videoUrl ?? ''
  if (!prev || !prevUrl.trim()) {
    return { ...meta, stale: true, reason: '上一镜视频已缺失，当前首帧来源失效' }
  }
  if (meta.sourceShotId && Number(prev.id) && meta.sourceShotId !== Number(prev.id)) {
    return { ...meta, stale: true, reason: '上一镜顺序已变更，当前首帧来自其他镜头' }
  }
  if (meta.sourceSlug) {
    const curSlug = extractVideoSlug(prevUrl)
    if (curSlug && curSlug !== meta.sourceSlug) {
      return { ...meta, stale: true, reason: '上一镜视频已重新生成，当前首帧仍是旧视频尾帧' }
    }
  }
  return { ...meta, stale: false, reason: '' }
}

/** Detect whether `cur.last_frame_image` came from an outdated/missing next shot video */
export function isLastFrameStale(
  cur: FrameChainShot | null | undefined,
  next: FrameChainShot | null | undefined,
): FrameStaleInfo {
  const frameUrl = cur?.last_frame_image ?? cur?.lastFrameImage ?? ''
  const meta = parseAutoFrameMeta(frameUrl, 'next')
  if (!meta.autoExtracted) return { stale: false, autoExtracted: false, reason: '' }
  const nextUrl = next?.video_url ?? next?.videoUrl ?? ''
  if (!next || !nextUrl.trim()) {
    return { ...meta, stale: true, reason: '下一镜视频已缺失，当前尾帧来源失效' }
  }
  if (meta.sourceShotId && Number(next.id) && meta.sourceShotId !== Number(next.id)) {
    return { ...meta, stale: true, reason: '下一镜顺序已变更，当前尾帧来自其他镜头' }
  }
  if (meta.sourceSlug) {
    const curSlug = extractVideoSlug(nextUrl)
    if (curSlug && curSlug !== meta.sourceSlug) {
      return { ...meta, stale: true, reason: '下一镜视频已重新生成，当前尾帧仍是旧视频首帧' }
    }
  }
  return { ...meta, stale: false, reason: '' }
}

/**
 * When regenerating a middle shot B in A -> B -> C:
 * - Refresh B.first_frame_image from A's latest tail frame if B should chain A (or already chained A) and frame is missing/stale.
 * - Refresh B.last_frame_image from C's latest opening frame if C already has a video and should chain B (or already chained B) and frame is missing/stale.
 */
export function resolveHeadTailPlan(
  prev: FrameChainShot | null | undefined,
  cur: FrameChainShot | null | undefined,
  next: FrameChainShot | null | undefined,
  opts?: { provider?: string | null },
): HeadTailRefreshPlan {
  if (!cur || (opts?.provider && /aliyun/i.test(opts.provider))) {
    return { needPrevTail: false, prevReason: '', needNextHead: false, nextReason: '' }
  }
  let needPrevTail = false
  let prevReason = ''
  const prevUrl = prev?.video_url ?? prev?.videoUrl ?? ''
  if (prev && prevUrl.trim()) {
    const firstFrame = cur.first_frame_image ?? cur.firstFrameImage ?? ''
    const stalePrev = isFirstFrameStale(cur, prev)
    const chainAB = evaluatePrevFrameChain(prev, cur, opts)
    if (stalePrev.stale) {
      needPrevTail = true
      prevReason = stalePrev.reason
    } else if (!firstFrame.trim() && chainAB.shouldAutoChain) {
      needPrevTail = true
      prevReason = '需承接上一镜最新尾帧'
    }
  }

  let needNextHead = false
  let nextReason = ''
  const nextUrl = next?.video_url ?? next?.videoUrl ?? ''
  if (next && nextUrl.trim()) {
    const lastFrame = cur.last_frame_image ?? cur.lastFrameImage ?? ''
    const staleNext = isLastFrameStale(cur, next)
    const nextMeta = parseAutoFrameMeta(next.first_frame_image ?? next.firstFrameImage ?? '', 'prev')
    const nextWasChainedFromCur = nextMeta.autoExtracted && Number(nextMeta.sourceShotId) === Number(cur.id)
    const chainBC = evaluatePrevFrameChain(cur, next, opts)
    if (staleNext.stale) {
      needNextHead = true
      nextReason = staleNext.reason
    } else if (!lastFrame.trim() && (chainBC.shouldAutoChain || nextWasChainedFromCur)) {
      needNextHead = true
      nextReason = '下一镜已存在，自动锁定下一镜首帧作为本镜尾帧'
    }
  }

  return { needPrevTail, prevReason, needNextHead, nextReason }
}

const PIPELINE_QUOTA_RE = /weekly_video_quota|reached your weekly|quota_exceeded|insufficient_quota|billing_hard_limit|近\s*7\s*天.*额度已用完|视频生成额度已用完|额度已用完|额度不足|余额不足/i
const PIPELINE_COOLING_RE = /(?:^|\D)429(?:\D|$)|all_accounts_cooling|rate_limit_error|cooling|冷却|最小间隔/i

/**
 * Classify a video generation task error for the serial pipeline:
 * - 'quota_exhausted': non-recoverable account/weekly quota limit -> abort pipeline immediately without retry
 * - 'cooling': transient account-pool cooling / 429 -> backoff retry
 * - 'other': normal error -> stop without cooling retry
 */
export function classifyPipelineError(
  errorCode: string | null | undefined,
  errorMsg: string | null | undefined,
): 'quota_exhausted' | 'cooling' | 'other' {
  const code = String(errorCode || '').trim().toLowerCase()
  const msg = String(errorMsg || '')
  if (code === 'quota_exhausted' || PIPELINE_QUOTA_RE.test(msg)) return 'quota_exhausted'
  if (code === 'rate_limited' || PIPELINE_COOLING_RE.test(msg)) return 'cooling'
  return 'other'
}
