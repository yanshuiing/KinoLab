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

  const prevScale = scaleRank(prev.shot_type ?? prev.shotType ?? '')
  const curScale = scaleRank(cur.shot_type ?? cur.shotType ?? '')
  if (prevScale > 0 && curScale > 0 && Math.abs(prevScale - curScale) >= 3) {
    return { level: 'avoid', shouldAutoChain: false, reason: '景别跨度过大，挂尾帧易拉变形' }
  }

  const cueText = `${cur.description || ''}
${vpHead}`
  if (CONTINUITY_CUE_RE.test(cueText)) {
    return { level: 'recommended', shouldAutoChain: true, reason: '同场同时段且含顺接锚点' }
  }

  return { level: 'optional', shouldAutoChain: false, reason: '同场同时段但无明确顺接标记，可按需手动点' }
}
