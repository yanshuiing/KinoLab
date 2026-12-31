export interface ScreenplayScene {
  id: string
  code: string
  setting: string
  location: string
  time: string
  cast: string[]
  blocks: Array<
    | { kind: 'action'; text: string }
    | { kind: 'dialogue'; speaker: string; cue: string; text: string }
    | { kind: 'vo'; speaker: string; text: string }
  >
  estimatedSeconds: number
}

export interface ParsedScreenplay {
  scenes: ScreenplayScene[]
  totalScenes: number
  totalDialogues: number
  totalChars: number
  estimatedSeconds: number
  allCharacters: string[]
  warnings: string[]
  isStructured: boolean
}

const SCENE_HEAD_RE = /^##\s*(S\d+)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*$/
const ALT_SCENE_RE = /^(?:第\s*(\d+)\s*场|场景\s*(\d+))[·\s|—-]+(.+)$/
const CAST_LINE_RE = /^(?:人物|角色|出场角色|出场人物)\s*[：:]\s*(.+)$/
const VO_LINE_RE = /^(?:旁白|画外音|OS|VO)\s*[：:]\s*(.+)$/i
const DIALOGUE_RE = /^([^\s:：()（）]{1,16})\s*(?:[（(]([^）)]{1,40})[）)])?\s*[：:]\s*(?:[（(]([^）)]{1,40})[）)])?\s*(.+)$/
const METADATA_LABEL_RE = /^(?:类型|题材|风格|章节|状态|字数|字数统计|时间|地点|编剧|导演|集数|标题|简介|梗概|备注|说明|时长|景别|机位|氛围|道具|光影|色调|视角|画幅|模型|日期|作者|主角|主线|主题|基调|受众|标签|版本|更新|人物|角色|出场角色|出场人物)$/

function estimateLineSeconds(text: string, isDialogue: boolean): number {
  const len = text.replace(/\s+/g, '').length
  if (!len) return 0
  // 对白按短剧偏快语速 ~4.2 字/秒，动作按画面阅读节奏 ~6.5 字/秒
  return isDialogue ? Math.max(2, len / 4.2) : Math.max(2.5, len / 6.5)
}

export function parseScreenplay(raw: string): ParsedScreenplay {
  const text = (raw || '').replace(/\r\n/g, '\n').trim()
  if (!text) {
    return { scenes: [], totalScenes: 0, totalDialogues: 0, totalChars: 0, estimatedSeconds: 0, allCharacters: [], warnings: [], isStructured: false }
  }

  const lines = text.split('\n')
  const scenes: ScreenplayScene[] = []
  let current: ScreenplayScene | null = null
  const castSet = new Set<string>()
  let totalDialogues = 0
  let explicitSceneCount = 0

  const ensureScene = () => {
    if (!current) {
      current = {
        id: `scene-0`,
        code: 'S01',
        setting: '',
        location: '未标记场次',
        time: '',
        cast: [],
        blocks: [],
        estimatedSeconds: 0,
      }
      scenes.push(current)
    }
    return current
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line === '---' || line === '====') continue

    const mHead = line.match(SCENE_HEAD_RE)
    if (mHead) {
      explicitSceneCount++
      const code = mHead[1]!.toUpperCase()
      const mid = mHead[2]!.trim()
      const parts = mid.split(/[·・]/).map(s => s.trim()).filter(Boolean)
      const setting = parts.length >= 2 ? parts[0]! : ''
      const location = parts.length >= 2 ? parts.slice(1).join(' · ') : mid
      const time = mHead[3]!.trim()
      current = {
        id: `scene-${scenes.length + 1}`,
        code,
        setting,
        location,
        time,
        cast: [],
        blocks: [],
        estimatedSeconds: 0,
      }
      scenes.push(current)
      continue
    }

    const mAlt = line.match(ALT_SCENE_RE)
    if (mAlt) {
      explicitSceneCount++
      const num = mAlt[1] || mAlt[2] || String(scenes.length + 1)
      current = {
        id: `scene-${scenes.length + 1}`,
        code: `S${num.padStart(2, '0')}`,
        setting: '',
        location: mAlt[3]!.trim(),
        time: '',
        cast: [],
        blocks: [],
        estimatedSeconds: 0,
      }
      scenes.push(current)
      continue
    }

    const mCast = line.match(CAST_LINE_RE)
    if (mCast) {
      const sc = ensureScene()
      const names = mCast[1]!.split(/[、,，/；;\s]+/).map(s => s.replace(/[（(].*?[）)]/g, '').trim()).filter(Boolean)
      for (const n of names) {
        if (!sc.cast.includes(n)) sc.cast.push(n)
        castSet.add(n)
      }
      continue
    }

    const mVo = line.match(VO_LINE_RE)
    if (mVo) {
      const sc = ensureScene()
      const content = mVo[1]!.trim()
      sc.blocks.push({ kind: 'vo', speaker: '旁白', text: content })
      sc.estimatedSeconds += estimateLineSeconds(content, true)
      totalDialogues++
      continue
    }

    const mDlg = line.match(DIALOGUE_RE)
    if (mDlg && !line.startsWith('△') && !line.startsWith('【')) {
      const speaker = mDlg[1]!.trim()
      const cue = [mDlg[2], mDlg[3]].filter(Boolean).map(s => s!.trim()).join(' · ')
      const dlg = mDlg[4]!.trim()
      // 跳过纯时间标记如 "10:30：..." 与 URL
      if (!/^\d+$/.test(speaker) && !/^https?$/i.test(speaker) && !METADATA_LABEL_RE.test(speaker) && dlg) {
        const sc = ensureScene()
        sc.blocks.push({ kind: 'dialogue', speaker, cue, text: dlg })
        if (!sc.cast.includes(speaker)) sc.cast.push(speaker)
        castSet.add(speaker)
        sc.estimatedSeconds += estimateLineSeconds(dlg, true)
        totalDialogues++
        continue
      }
    }

    const sc = ensureScene()
    const cleanAction = line.replace(/^△\s*/, '')
    sc.blocks.push({ kind: 'action', text: cleanAction })
    sc.estimatedSeconds += estimateLineSeconds(cleanAction, false)
  }

  for (const sc of scenes) {
    sc.estimatedSeconds = Math.round(sc.estimatedSeconds)
  }
  const estimatedSeconds = scenes.reduce((sum, s) => sum + s.estimatedSeconds, 0)
  const warnings: string[] = []
  if (explicitSceneCount === 0) {
    warnings.push('未检测到标准场次头（## S01 | 内景 · 地点 | 时间），建议点击「重新改写」或按规范补齐。')
  }
  if (explicitSceneCount > 0 && totalDialogues === 0) {
    warnings.push('尚未检测到标准对白格式（角色名：（状态）台词），提取角色时可能不够精准。')
  }
  if (scenes.some(s => s.setting === '' && s.location !== '未标记场次')) {
    warnings.push('部分场次缺少内景/外景标识，建议补齐以提升后续分镜与场景生成一致度。')
  }

  return {
    scenes,
    totalScenes: scenes.length,
    totalDialogues,
    totalChars: text.length,
    estimatedSeconds,
    allCharacters: Array.from(castSet),
    warnings,
    isStructured: explicitSceneCount > 0,
  }
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const r = s % 60
  return r ? `${m}m${r}s` : `${m}m`
}
