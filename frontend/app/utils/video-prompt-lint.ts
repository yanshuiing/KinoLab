export type AuditStatus = 'pass' | 'warn' | 'fail'

export interface AuditDimension {
  key: 'grammar' | 'lighting' | 'physics' | 'performance' | 'safety' | 'continuity'
  title: string
  status: AuditStatus
  messages: string[]
}

export interface VideoPromptAuditResult {
  dimensions: AuditDimension[]
  passCount: number
  totalCount: number
  warnCount: number
  failCount: number
  dialogueChars: number
  speechRate: number
  duration: number
  hasNoSubtitleLine: boolean
  hasHeader: boolean
  hasAxisCue: boolean
  hasRestrainedLighting: boolean
}

export interface LightingPreset {
  id: 'natural' | 'restrained' | 'lowkey'
  label: string
  shortHint: string
  clause: string
}

export const LIGHTING_PRESETS: LightingPreset[] = [
  {
    id: 'natural',
    label: '自然融合',
    shortHint: '吃进环境光',
    clause: '人物受光与环境色温、暗部黑位及接地影自然融合，不额外加棚拍硬光，避免抠图贴纸感。',
  },
  {
    id: 'restrained',
    label: '克制留暗',
    shortHint: '身体不全打亮',
    clause: '人物身体不全部打亮，仅由现有主光勾亮受光侧面部、鼻梁与肩缘，身体其余部分及背光侧顺环境自然落入柔和暗部，保留真实立体阴影层次。',
  },
  {
    id: 'lowkey',
    label: '低照度悬疑',
    shortHint: '半明半暗',
    clause: '低照度实拍光比，单一实用光源从侧方照亮人物半边脸与局部轮廓，身体下部与背景大面积隐入深暗阴影，曝光锁定不自动提亮。',
  },
]

const NO_SUBTITLE_LINE = '严禁字幕、纯人声口播、画面底部空白。'

const EMOTION_LABEL_RE = /(很生气|非常生气|很愤怒|很惊讶|一脸震惊|非常震惊|很伤心|很难过|很温柔|很开心|很高兴|很紧张|很害怕|百感交集|心中暗想|内心深处|若有所思|莫名的寒意|气氛微妙|空气凝固)/g

export interface StoryboardContinuityPeer {
  id?: number | string
  storyboard_number?: number
  storyboardNumber?: number
  scene_id?: number | null
  sceneId?: number | null
  location?: string | null
  video_prompt?: string | null
  videoPrompt?: string | null
}

export interface ContinuityAuditOptions {
  currentShotId?: number | string | null
  currentShotNumber?: number | null
  currentSceneId?: number | null
  currentLocation?: string | null
  siblingShots?: StoryboardContinuityPeer[]
}

export function extractDialogueLines(text: string): string[] {
  const out: string[] = []
  const re = /「([^」]+)」|“([^”]+)”/g
  for (const m of (text || '').matchAll(re)) {
    const raw = (m[1] ?? m[2] ?? '').trim()
    // Ignore short sound-effect onomatopoeia inside quotes like 「啪」「咔哒」
    const normalized = raw.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    if (normalized.length >= 2 && !/^(啪|咔哒|咚|噗|啊|嗯|哦)+$/.test(normalized)) {
      out.push(raw)
    }
  }
  return out
}

export function countQuotedDialogueChars(text: string): number {
  return extractDialogueLines(text)
    .join('')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    .length
}

const CHAR_NAME_STOP_RE = /(看|望|盯|站|蹲|坐|居|在|持|端|提|握|抬|低|伸|退|转|背|面|朝|向|缩|凑|落|微笑|笑|冷|静|微|缓|低声|压低|一动|顺|接|双|右|左|正|背光|侧身|眼|手|头|脚|身|眉|神|声|语|动|咬|啃|捧|拖|踩|立|穿|边|斜|递|验|垂|合|近景|中景|远景|特写).*$/

function cleanCharacterName(raw: string): string {
  return raw.replace(CHAR_NAME_STOP_RE, '').trim()
}

function extractHeaderCharacterNames(text: string): string[] {
  const firstLine = (text || '').split('\n')[0] || ''
  const m = firstLine.match(/出场人物[：:]([^；;。\n]+)/)
  if (!m) return []
  return [...m[1]!.matchAll(/@图片\d+([\u4e00-\u9fa5A-Za-z0-9]+)/g)]
    .map(x => x[1]!.trim())
    .filter(n => n.length >= 2)
    .sort((a, b) => b.length - a.length)
}

/** Extract screen-left / screen-right bindings like 「画左@图片2陈不饿」 or 「陈不饿居画左」 */
export function extractCharacterScreenSides(text: string): Map<string, '画左' | '画右'> {
  const map = new Map<string, '画左' | '画右'>()
  const raw = (text || '')
  const known = extractHeaderCharacterNames(raw)
  const resolveName = (candidate: string): string => {
    if (known.length) {
      const hit = known.find(k => candidate.startsWith(k))
      return hit || ''
    }
    const cleaned = cleanCharacterName(candidate)
    return cleaned.length >= 2 ? cleaned : ''
  }
  for (const m of raw.matchAll(/(?<![看望盯朝向])(画左|画右)[^。；\n]{0,8}@图片\d+([\u4e00-\u9fa5]{2,8})/g)) {
    const side = m[1] as '画左' | '画右'
    const name = resolveName(m[2]!)
    if (name && !map.has(name)) map.set(name, side)
  }
  for (const m of raw.matchAll(/@图片\d+([\u4e00-\u9fa5]{2,8})[^。；\n]{0,10}(?:居|在|站|位于)(画左|画右)/g)) {
    const name = resolveName(m[1]!)
    const side = m[2] as '画左' | '画右'
    if (name && !map.has(name)) map.set(name, side)
  }
  return map
}

export function auditVideoPrompt(videoPrompt: string, durationSec: number, atmosphere = '', continuityOpts?: ContinuityAuditOptions): VideoPromptAuditResult {
  const raw = (videoPrompt || '').replace(/\r\n/g, '\n').trim()
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
  const combined = `${raw}\n${atmosphere || ''}`
  const duration = Math.max(1, Number(durationSec) || 10)
  const dialogueChars = countQuotedDialogueChars(raw)
  const speechRate = Number((dialogueChars / duration).toFixed(2))

  const hasHeader = /^出场人物[：:]|^场景[：:]/.test(lines[0] || '') || (lines[0] || '').includes('@')
  const hasNoSubtitleLine = /严禁字幕|禁止字幕|无字幕/.test(lines.slice(0, 3).join(' '))
  const hasAxisCue = /画左|画右|面向画|看画左|看画右|轴线/.test(raw)
  const hasRestrainedLighting = /不全部打亮|顺环境自然落入.*暗部|半明半暗|大面积.*阴影|不额外加棚拍硬光/.test(combined)

  // Dimension 1: Cut grammar & framing gradient
  const gMsgs: string[] = []
  let gStatus: AuditStatus = 'pass'
  const segLines = lines.filter(l => /^\d+(?:\.\d+)?\s*[-–~—]\s*\d+(?:\.\d+)?\s*秒/.test(l))
  const extractScale = (l: string): string => {
    if (/大特写|特写/.test(l)) return '特写'
    if (/中近景/.test(l)) return '中近景'
    if (/近景/.test(l)) return '近景'
    if (/双人中景|中景/.test(l)) return '中景'
    if (/中全景|全景|远景/.test(l)) return '全景'
    return ''
  }
  for (let i = 1; i < segLines.length; i++) {
    const prev = extractScale(segLines[i - 1]!)
    const cur = extractScale(segLines[i]!)
    if (prev && cur && prev === cur && /切到|切回|切至/.test(segLines[i]!)) {
      gMsgs.push(`相邻切换疑似同景别（「${prev}」接「${cur}」），建议拉开景别或角度反差。`)
      gStatus = 'warn'
      break
    }
  }
  if (/近景|中近景/.test(raw) && !/下沿切|锁骨|胸口|肩部|裁切/.test(raw)) {
    gMsgs.push('含近景但未明确人体裁切下沿（如「下沿切在胸口/锁骨」），易被模型自动拉远成中全景。')
    gStatus = 'warn'
  }
  if (!hasAxisCue && (raw.match(/@/g) || []).length >= 2) {
    gMsgs.push('未标注「画左 / 画右 / 看画左 / 看画右」轴线方向，多镜易越轴跳反。')
    gStatus = 'warn'
  }
  if (!gMsgs.length) gMsgs.push('景别梯度、裁切锚点与轴线方向清晰。')

  // Dimension 2: Lighting & environment integration
  const lMsgs: string[] = []
  let lStatus: AuditStatus = 'pass'
  if (/暮色|阴天|黄昏|夜景|黑夜|深夜/.test(combined) && /硬伦勃朗|棚拍硬光|强闪光/.test(combined)) {
    lMsgs.push('自然暗调场景中出现硬棚拍光词，易造成人物「抠图贴纸感」。')
    lStatus = 'fail'
  }
  if (/8K|极致锐利|纯净实拍/.test(combined) && /胶片颗粒|柔焦|Black Pro-Mist|Pro-Mist/i.test(combined)) {
    lMsgs.push('同时出现「8K 纯净锐利」与「胶片颗粒/柔焦」词，成像取向自相矛盾。')
    lStatus = lStatus === 'fail' ? 'fail' : 'warn'
  }
  if (/浮尘|发光粒子/.test(combined) && !/光束|急刹|风|脚|挥|掀|门帘|落地|太阳|夕阳|台灯|磕|砸|撞|搁/.test(combined)) {
    lMsgs.push('出现浮尘/粒子但缺少物理触发源，易演变成全屏发光噪点。')
    lStatus = lStatus === 'fail' ? 'fail' : 'warn'
  }
  if (!hasRestrainedLighting) {
    lMsgs.push('未显式指定「身体不全打亮 / 克制暗部」取向，可在上方一键点选布光预设。')
    if (lStatus === 'pass') lStatus = 'warn'
  }
  if (!lMsgs.length) lMsgs.push('光影融合与成像取向一致，已包含克制留暗指引。')

  // Dimension 3: Physics, refs & speech rate
  const pMsgs: string[] = []
  let pStatus: AuditStatus = 'pass'
  if (!raw) {
    pMsgs.push('提示词为空，请先点击「AI 生成」或手工编写。')
    pStatus = 'fail'
  } else {
    if (!/@/.test(raw)) {
      pMsgs.push('未包含 @场景名 / @角色名 引用，生成时无法自动挂接参考素材图。')
      pStatus = 'fail'
    }
    if (speechRate > 6.5) {
      pMsgs.push(`语速过快：约 ${speechRate} 字/秒（${dialogueChars} 字 / ${duration}s），建议拉长时长或拆镜。`)
      pStatus = 'fail'
    } else if (speechRate > 5.2) {
      pMsgs.push(`语速偏紧：约 ${speechRate} 字/秒（正常建议 4–5 字/秒），急促争执外易抢拍。`)
      if (pStatus === 'pass') pStatus = 'warn'
    } else if (dialogueChars === 0 && duration >= 9 && !/打斗|追逐|搏斗|逃跑|厮杀|爆破|高燃|决斗|交手|潜行|对峙|搜寻|巡查|赶路|入场|离场/.test(raw)) {
      pMsgs.push(`无台词镜头长达 ${duration}s，节奏偏慢易水；建议压至 5–8s 或并入相邻对白镜。`)
      if (pStatus === 'pass') pStatus = 'warn'
    } else if (dialogueChars > 0 && speechRate < 2.0 && duration >= 10) {
      pMsgs.push(`语速偏慢：约 ${speechRate} 字/秒（${dialogueChars} 字 / ${duration}s），空转时间过长，建议收紧时长或提高信息密度。`)
      if (pStatus === 'pass') pStatus = 'warn'
    }

    // Per-segment dialogue density & >12s / >48-char truncation guard
    for (const seg of segLines) {
      const tm = seg.match(/^(\d+(?:\.\d+)?)\s*[-–~—]\s*(\d+(?:\.\d+)?)\s*秒/)
      if (!tm) continue
      const segDur = Number(tm[2]) - Number(tm[1])
      const segChars = countQuotedDialogueChars(seg)
      if (segDur > 0 && segChars >= 6) {
        const segRate = Number((segChars / segDur).toFixed(2))
        if (segRate > 6.0) {
          pMsgs.push(`片段「${tm[0]}」台词过密（${segChars} 字 / ${segDur.toFixed(1)}s ≈ ${segRate} 字/秒），极易抢拍或被切镜截断。`)
          pStatus = 'fail'
          break
        } else if (segRate > 5.0) {
          pMsgs.push(`片段「${tm[0]}」台词偏密（${segChars} 字 / ${segDur.toFixed(1)}s ≈ ${segRate} 字/秒），建议拆句或延长该段 1–2s。`)
          if (pStatus === 'pass') pStatus = 'warn'
          break
        }
      }
    }
    if (dialogueChars > 48) {
      pMsgs.push(`单镜对白共 ${dialogueChars} 字（建议 ≤42 字），多镜切换下易出现吞字或尾句截断，建议拆分为两镜。`)
      if (pStatus === 'pass') pStatus = 'warn'
    } else if (duration > 12 && dialogueChars >= 32) {
      pMsgs.push(`时长 ${duration}s 且含 ${dialogueChars} 字对白；部分模型超过 12s 可能缩短实际成片导致尾句截断，建议控制在 6–12s 或拆镜。`)
      if (pStatus === 'pass') pStatus = 'warn'
    }

    // Pre-reveal prop conflict guard (e.g. locking an item on surface at t=0 when revealed mid-shot)
    const firstSegIdx = lines.findIndex(l => /^\d+(?:\.\d+)?\s*[-–~—]\s*\d+(?:\.\d+)?\s*秒/.test(l))
    const lockBlock = firstSegIdx > 0 ? lines.slice(0, firstSegIdx).join('\n') : ''
    const hasMidReveal = segLines.some((seg, idx) => idx > 0 && /解开.{0,12}露出|掀开.{0,12}露出|打开.{0,12}露出|掏出|取出/.test(seg))
    if (hasMidReveal && /(?:桌上|桌面|案面|留桌|不消失)/.test(lockBlock) && !/露出前|取出前|之后|后留|第\s*\d+(?:\.\d+)?\s*秒/.test(lockBlock)) {
      pMsgs.push('中段才「露出/取出」的物品若在开头站位锁写为桌上常驻，模型易在第 0 秒提前穿帮；请补充「第 X 秒露出前表面空置」。')
      if (pStatus === 'pass') pStatus = 'warn'
    }

    // Offscreen trigger vs. boundary contact guard (applicable to any indoor/barrier scene)
    if (
      /(?:门外|窗外|室外|屋外|走廊外|画外)[^。\n]{0,20}(?:敲|叩|砸|拍|撞|摇)|(?:敲门|叩门|砸门|拍门|敲窗|撞门)[^。\n]{0,20}(?:门外|窗外|室外|屋外|画外)/.test(raw)
      && /(?:手|掌|拳|指).{0,10}(?:贴|抵|按|扶|碰|摸|握).{0,6}(?:门|窗|门板|门把|门锁|门闩|玻璃)|(?:贴|抵|按|握)(?:门闩|门把|门锁|门板)/.test(raw)
      && !/远离.{0,6}(?:门|窗)|未触|未碰|切室外|门外机位|窗外机位/.test(raw)
    ) {
      pMsgs.push('声源/动作来自门窗之外时，画内角色手部同时贴靠门窗易被模型误画成「从内向外施力」；建议让画内角色与门窗保持距离，或切至外侧机位拍摄。')
      pStatus = 'fail'
    }

    // Action density guard (prevent 2x fast-forward cramming in short segments)
    const RUSH_ACTION_RE = /放下|拿起|拎起|端起|喝|饮|起身|站起|坐下|落座|走到|走至|推门|开门|关门|合门|转身|回头|俯身|蹲下|捡起|递出|掏出|收起|戴上|摘下/g
    for (const seg of segLines) {
      const tm = seg.match(/^(\d+(?:\.\d+)?)\s*[-–~—]\s*(\d+(?:\.\d+)?)\s*秒/)
      if (!tm) continue
      const segDur = Number(tm[2]) - Number(tm[1])
      const actionHits = seg.match(RUSH_ACTION_RE) || []
      if (segDur <= 3.5 && actionHits.length >= 4 && !/打斗|厮杀|闪避|格挡/.test(seg)) {
        pMsgs.push(`片段「${tm[0]}」(${segDur.toFixed(1)}s) 塞入 ${actionHits.length} 个连续动作（${actionHits.slice(0, 4).join('、')}），视频模型易加速成快进；建议拆疏或拉长到 4–5s。`)
        if (pStatus === 'pass') pStatus = 'warn'
        break
      }
    }

    // Anti-slow-motion check: crisp physical impacts given >= 2s standalone segment without realtime/slow-mo note
    const SNAP_ACTION_RE = /打翻|摔碎|摔碗|坠地|砸碎|扇耳光|抽耳光|拍案|踹门|扑地|滚落|裂成/
    for (const seg of segLines) {
      const tm = seg.match(/^(\d+(?:\.\d+)?)\s*[-–~—]\s*(\d+(?:\.\d+)?)\s*秒/)
      if (!tm) continue
      const segDur = Number(tm[2]) - Number(tm[1])
      if (segDur >= 2.0 && SNAP_ACTION_RE.test(seg) && !/慢动作|升格|常速|实时|瞬间|0\.\d\s*秒|1\s*秒内|干脆|子弹时间|Bullet\s*Time|冲击帧|Impact\s*Frame|顿帧|Hitstop|Speed\s*Ramp|变速/i.test(seg)) {
        const hit = (seg.match(SNAP_ACTION_RE) || ['瞬发动作'])[0]
        pMsgs.push(`瞬发动作「${hit}」独占 ${segDur.toFixed(1)}s 且未标注常速，易被 AI 拉成慢动作；建议压到 0.5–1.0s 并写「常速实时，严禁慢动作」。`)
        if (pStatus === 'pass') pStatus = 'warn'
        break
      }
    }
    // VFX overload guard: stacking >=3 major time/camera VFX mechanics in one shot causes muddled generation
    const vfxHits = [
      /子弹时间|Bullet\s*Time/i.test(raw) ? '子弹时间' : '',
      /冲击帧|Impact\s*Frame/i.test(raw) ? '冲击帧' : '',
      /变速|Speed\s*Ramp/i.test(raw) ? '变速' : '',
      /甩镜|Whip\s*Pan/i.test(raw) ? '甩镜' : '',
      /急推|撞镜|Crash\s*Zoom/i.test(raw) ? '急推撞镜' : '',
      /Snorricam|绑身机位/i.test(raw) ? 'Snorricam' : '',
      /FPV|穿越机/i.test(raw) ? 'FPV' : '',
    ].filter(Boolean)
    if (vfxHits.length >= 3) {
      pMsgs.push(`单镜堆叠过多强特效/特种运镜（${vfxHits.join(' + ')}），极易导致画面糊乱失真；建议保留 1 个主导特效。`)
      if (pStatus === 'pass') pStatus = 'warn'
    }
    if (!pMsgs.length) pMsgs.push(`参考引用齐全，语速 ${speechRate} 字/秒（${dialogueChars} 字 / ${duration}s）合理，无慢动作注水隐患。`)
  }

  // Dimension 4: De-labeled acting
  const actMsgs: string[] = []
  let actStatus: AuditStatus = 'pass'
  const hitLabels = Array.from(new Set(raw.match(EMOTION_LABEL_RE) || []))
  if (hitLabels.length) {
    actMsgs.push(`发现空洞情绪/心理词：${hitLabels.join('、')}。建议改写为「眼神先行 → 呼吸重心 → 手部微动作 → 停顿」。`)
    actStatus = 'warn'
  }
  const hasCloseUp = /近景|特写/.test(raw) && /出场人物|@/.test(raw)
  const hasMicroLife = /眼神|目光|眨眼|瞳|眼皮|眼眸|眼底|呼吸|胸口起伏|唇|指节|喉结|肩|眉|睫毛|鼻息|手掌|指甲/.test(raw)
  if (hasCloseUp && !hasMicroLife) {
    actMsgs.push('含近景/特写但缺少眼神生命力或微生理反应（眨眼/目光靶点/呼吸/指节），易出现「AI 死鱼眼」。')
    if (actStatus === 'pass') actStatus = 'warn'
  }
  if (!actMsgs.length) actMsgs.push('未检出抽象情绪标签，表演与眼神微动作清晰。')

  // Dimension 5: AI fatal traps (zero-subtitle & duplicate quoted dialogue in negative tail)
  const sMsgs: string[] = []
  let sStatus: AuditStatus = 'pass'
  if (!hasHeader) {
    sMsgs.push('第 1 行缺少「出场人物：@…；场景：@…。」信息头。')
    sStatus = 'warn'
  }
  if (!hasNoSubtitleLine) {
    sMsgs.push('开头缺少「严禁字幕、纯人声口播、画面底部空白」高权重约束（可点击一键补齐）。')
    sStatus = 'fail'
  }
  const negIdx = raw.search(/(?:负面|避免|禁止|全场声音与负面控制)[：:｜|]/i)
  if (negIdx >= 0) {
    const tail = raw.slice(negIdx)
    if (/[「“"][^」”"]{4,}[」”"]/.test(tail)) {
      sMsgs.push('结尾负面控制区再次复述带引号完整台词，可能诱发 AI 视频模型自动打字幕。')
      sStatus = 'fail'
    }
  }
  const dialogueWithRef = extractDialogueLines(raw).find(line => /@图片\d+/.test(line))
  if (dialogueWithRef) {
    sMsgs.push(`引号台词内混入 @图片N 参考标记（「${dialogueWithRef.slice(0, 24)}」），会导致口播/字幕错乱，请移回画面描写句。`)
    sStatus = 'fail'
  }
  const leakMatch = raw.match(/同上|见上镜|如前所述|上一场|延续上一段|\bS0[1-9]\b/)
  if (leakMatch) {
    sMsgs.push(`含跨镜上下文泄漏词「${leakMatch[0]}」，视频模型不理解跨文档引用，请改写为本镜直接可见状态。`)
    if (sStatus === 'pass') sStatus = 'warn'
  }
  if (!sMsgs.length) sMsgs.push('信息头、零字幕铁律、密封隔离与负面区规范全部达标。')

  const dimensions: AuditDimension[] = [
    { key: 'grammar', title: '切镜语法', status: gStatus, messages: gMsgs },
    { key: 'lighting', title: '光影融合', status: lStatus, messages: lMsgs },
    { key: 'physics', title: '物理与语速', status: pStatus, messages: pMsgs },
    { key: 'performance', title: '表演去标签', status: actStatus, messages: actMsgs },
    { key: 'safety', title: 'AI 防雷', status: sStatus, messages: sMsgs },
  ]

  // Optional Dimension 6: Cross-shot continuity (duplicate dialogue + 180° screen-side flips + anti-copy)
  if (continuityOpts?.siblingShots && continuityOpts.siblingShots.length > 0) {
    const cMsgs: string[] = []
    let cStatus: AuditStatus = 'pass'
    const curId = continuityOpts.currentShotId != null ? String(continuityOpts.currentShotId) : null
    const curNum = Number(continuityOpts.currentShotNumber || 0)
    const curScene = continuityOpts.currentSceneId ?? null
    const curLoc = (continuityOpts.currentLocation || '').trim()
    const peers = continuityOpts.siblingShots.filter(sh => {
      const pid = sh.id != null ? String(sh.id) : null
      if (curId && pid === curId) return false
      const pnum = Number(sh.storyboard_number ?? sh.storyboardNumber ?? 0)
      if (!curId && curNum && pnum === curNum) return false
      return true
    })

    // 6a. Duplicate dialogue across shots (norm >= 3 chars to avoid intentional 1-word replies like 「签」)
    const curLines = extractDialogueLines(raw)
    const norm = (t: string) => t.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    const curNorms = curLines.map(l => ({ raw: l, key: norm(l) })).filter(x => x.key.length >= 3)
    const dupHits: string[] = []
    for (const peer of peers) {
      const pnum = Number(peer.storyboard_number ?? peer.storyboardNumber ?? 0)
      const pText = (peer.video_prompt ?? peer.videoPrompt ?? '')
      const pSet = new Set(extractDialogueLines(pText).map(norm).filter(k => k.length >= 3))
      for (const item of curNorms) {
        if (pSet.has(item.key)) {
          dupHits.push(`「${item.raw}」（与分镜 ${pnum || '?'} 重复）`)
        }
      }
    }
    if (dupHits.length) {
      cMsgs.push(`跨镜重复对白：${[...new Set(dupHits)].slice(0, 3).join('、')}，请删去重复句并改为反应/动作衔接。`)
      cStatus = 'fail'
    }

    // 6b. Screen-left/right flip vs immediately previous shot in the same scene (when not explicitly flagged as reverse-angle/turn)
    if (curNum > 1) {
      const prev = peers.find(sh => Number(sh.storyboard_number ?? sh.storyboardNumber ?? 0) === curNum - 1)
      if (prev) {
        const prevScene = prev.scene_id ?? prev.sceneId ?? null
        const prevLoc = (prev.location || '').trim()
        const sameScene = (curScene != null && prevScene != null && Number(curScene) === Number(prevScene))
          || (curLoc && prevLoc && curLoc === prevLoc)
        const explicitlyReversed = /反打|掉头|180度|左右.*互换|越轴/.test(raw)
        if (sameScene && !explicitlyReversed) {
          const prevSides = extractCharacterScreenSides(prev.video_prompt ?? prev.videoPrompt ?? '')
          const curSides = extractCharacterScreenSides(raw)
          const flips: string[] = []
          for (const [name, curSide] of curSides.entries()) {
            const prevSide = prevSides.get(name)
            if (prevSide && prevSide !== curSide) {
              flips.push(`${name}（分镜 ${curNum - 1} ${prevSide} → 本镜 ${curSide}）`)
            }
          }
          if (flips.length) {
            cMsgs.push(`画位跳反：${flips.join('、')}，请锁定同侧 180° 轴线或明确注明反打互换。`)
            if (cStatus === 'pass') cStatus = 'warn'
          }
        }
      }
    }

    // 6c. Anti-copy clause reminder
    if (!/不复刻.*(?:原图|参考图)|不自动复刻|不自动拉远/.test(raw)) {
      cMsgs.push('建议补上「不复刻参考图原构图、不自动拉远」，降低僵在参考图或尾帧的概率。')
      if (cStatus === 'pass') cStatus = 'warn'
    }

    // 6d. Prop carry/grip conflict across sibling shots (e.g. 双手端 vs 右手拎 on the same prop name)
    const extractPropGripModes = (text: string): Map<string, 'two_hand' | 'one_hand'> => {
      const modes = new Map<string, 'two_hand' | 'one_hand'>()
      const hdr = (text || '').split('\n')[0] || ''
      const pm = hdr.match(/道具[：:]([^；;。\n]+)/)
      if (!pm) return modes
      const propNames = [...pm[1]!.matchAll(/@图片\d+([\u4e00-\u9fa5A-Za-z0-9]+)/g)]
        .map(x => x[1]!.trim())
        .filter(n => n.length >= 2)
      const body = (text || '').split('\n').slice(1).join('\n')
      for (const name of propNames) {
        const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const twoRe = new RegExp(`(?:双手端|双手捧|双手抱|双臂抱|双臂一沉)[^。；\n]{0,18}${esc}`)
        const oneRe = new RegExp(`(?:单手拎|单手提|右手拎|左手拎|右手提|左手提)[^。；\n]{0,14}${esc}`)
        const hasTwo = twoRe.test(body)
        // Guard against negated instructions like 严禁改单手轻拎
        const oneMatch = body.match(oneRe)
        const hasOne = Boolean(oneMatch && !/(严禁|禁止|不得|不改|避免)/.test(body.slice(Math.max(0, (oneMatch.index ?? 0) - 8), oneMatch.index ?? 0)))
        if (hasTwo && !hasOne) modes.set(name, 'two_hand')
        else if (hasOne && !hasTwo) modes.set(name, 'one_hand')
      }
      return modes
    }
    const curGrips = extractPropGripModes(raw)
    if (curGrips.size) {
      const gripConflicts: string[] = []
      for (const peer of peers) {
        const pnum = Number(peer.storyboard_number ?? peer.storyboardNumber ?? 0)
        const pGrips = extractPropGripModes(peer.video_prompt ?? peer.videoPrompt ?? '')
        for (const [propName, mode] of curGrips.entries()) {
          const pMode = pGrips.get(propName)
          if (pMode && pMode !== mode) {
            const label = (m: 'two_hand' | 'one_hand') => m === 'two_hand' ? '双手/双臂重持' : '单手拎提'
            gripConflicts.push(`${propName}（本镜${label(mode)} vs 分镜 ${pnum || '?'}${label(pMode)}）`)
          }
        }
      }
      if (gripConflicts.length) {
        cMsgs.push(`道具握持力度冲突：${[...new Set(gripConflicts)].slice(0, 2).join('、')}，易导致模型跨镜缩放道具尺寸。`)
        if (cStatus === 'pass') cStatus = 'warn'
      }
    }

    // 6e. Roll/stow action without resting location / post-action visibility (check the comma-clause containing the verb, ignoring cross-shot references like 「与分镜8卷收尺寸一致」)
    for (const seg of segLines) {
      const clauses = seg.split(/[，,；;。]/)
      let flagged = false
      for (let ci = 0; ci < clauses.length; ci++) {
        const c = clauses[ci] || ''
        if (!/卷收|卷起|收拢|折入|揣进|塞进/.test(c)) continue
        if (/与分镜\d+.*(?:卷收|卷起|收拢)|(?:卷收|卷起|收拢)尺寸一致/.test(c)) continue
        if (/(?:卷起|卷动)(?:浮灰|尘|灰尘|微尘|落叶|黄沙|砂|雪|雾|衣摆|袍袖|袖口|裙摆|裤脚|长发|碎发)/.test(c)) continue
        // Include immediate continuation like 「，左臂扶底」
        const scope = c + (clauses[ci + 1] && /左臂|右手|左手|胸前|怀里|怀中|袖中|口袋|兜里|扶底|不消失|可见/.test(clauses[ci + 1]!) ? `，${clauses[ci + 1]}` : '')
        const hasRestLoc = /怀中|怀里|袖中|口袋|前袋|兜里|胸前|腰间|抱|扶底|账折|桌面|石台|台面|脚边|包内|背包|握于|手持|右手|左手|留于|搁/.test(scope)
        if (!hasRestLoc) {
          cMsgs.push('含「卷收/收起」动作但未写明收纳后尺寸或停放位置（如「卷成约35cm圆筒抱于胸前」），易导致物品凭空消失。')
          if (cStatus === 'pass') cStatus = 'warn'
          flagged = true
          break
        }
      }
      if (flagged) break
    }

    if (!cMsgs.length) cMsgs.push('无重复对白、画位轴线一致，道具握持连戏且已含防复刻约束。')
    dimensions.push({ key: 'continuity', title: '跨镜连戏', status: cStatus, messages: cMsgs })
  }
  const passCount = dimensions.filter(d => d.status === 'pass').length
  const warnCount = dimensions.filter(d => d.status === 'warn').length
  const failCount = dimensions.filter(d => d.status === 'fail').length

  return {
    dimensions,
    passCount,
    totalCount: dimensions.length,
    warnCount,
    failCount,
    dialogueChars,
    speechRate,
    duration,
    hasNoSubtitleLine,
    hasHeader,
    hasAxisCue,
    hasRestrainedLighting,
  }
}

/** Insert zero-subtitle rule right after the line-1 @ header (or at line 1 if no header yet) */
export function ensureNoSubtitleLine(videoPrompt: string): string {
  const raw = (videoPrompt || '').replace(/\r\n/g, '\n').trim()
  if (!raw) return NO_SUBTITLE_LINE
  const lines = raw.split('\n')
  if (/严禁字幕|禁止字幕|无字幕/.test(lines.slice(0, 3).join(' '))) return raw
  if (/^出场人物[：:]|^场景[：:]/.test(lines[0]!.trim())) {
    lines.splice(1, 0, NO_SUBTITLE_LINE)
    return lines.join('\n')
  }
  return `${NO_SUBTITLE_LINE}\n${raw}`
}

/** Replace any previous lighting preset clause in atmosphere cleanly, or append the selected one */
export function applyLightingPresetToAtmosphere(atmosphere: string, presetId: LightingPreset['id']): string {
  const preset = LIGHTING_PRESETS.find(p => p.id === presetId)
  if (!preset) return atmosphere
  let text = (atmosphere || '').trim()
  for (const p of LIGHTING_PRESETS) {
    if (text.includes(p.clause)) {
      text = text.replace(p.clause, '').replace(/[；;，,\s]{2,}/g, '；').replace(/^[；;，,\s]+|[；;，,\s]+$/g, '')
    }
  }
  if (!text) return preset.clause
  const sep = /[。；;]$/.test(text) ? '' : '；'
  return `${text}${sep}${preset.clause}`
}

function findMetaInsertIndex(lines: string[]): number {
  if (!lines.length) return 0
  let idx = 0
  if (/^出场人物[：:]|^场景[：:]/.test(lines[0]!.trim())) idx = 1
  if (idx < lines.length && /严禁字幕|禁止字幕|无字幕/.test(lines[idx]!.trim())) idx++
  return idx
}

/** Directly write/replace the lighting preset line inside video_prompt (WYSIWYG for video generation) */
export function applyLightingPresetToVideoPrompt(videoPrompt: string, presetId: LightingPreset['id']): string {
  const preset = LIGHTING_PRESETS.find(p => p.id === presetId)
  if (!preset) return videoPrompt
  const raw = (videoPrompt || '').replace(/\r\n/g, '\n')
  const lines = raw.split('\n').filter((line) => {
    const t = line.trim()
    return !LIGHTING_PRESETS.some(p => t === p.clause || t === `布光：${p.clause}`)
  })
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop()
  const lightingLine = `布光：${preset.clause}`
  if (!lines.length) return lightingLine
  const idx = findMetaInsertIndex(lines)
  lines.splice(idx, 0, lightingLine)
  return lines.join('\n')
}

/** Insert or replace the blocking/axis line right after header/zero-subtitle/lighting lines (never duplicating) */
export function insertBlockingIntoVideoPrompt(videoPrompt: string, blockingText: string): string {
  const clean = (blockingText || '').trim()
  if (!clean) return videoPrompt
  const line = `站位机位：${clean}`
  const raw = (videoPrompt || '').replace(/\r\n/g, '\n')
  const lines = raw.split('\n').filter(l => !/^站位机位[：:]/.test(l.trim()))
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop()
  if (!lines.length) return line
  let idx = findMetaInsertIndex(lines)
  if (idx < lines.length && /^布光[：:]/.test(lines[idx]!.trim())) idx++
  lines.splice(idx, 0, line)
  return lines.join('\n')
}
