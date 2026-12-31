import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { badRequest, created, notFound, now, success } from '../utils/response.js'

export type CanvasNodeType =
  | 'script'
  | 'text'
  | 'character'
  | 'scene'
  | 'prop'
  | 'storyboard'
  | 'image'
  | 'video'
  | 'audio'
  | 'group'

export type CanvasEdgeKind = 'sequence' | 'reference' | 'prompt'

export interface CanvasViewport {
  x: number
  y: number
  k: number
}

export interface CanvasSettings {
  bgMode: 'dots' | 'lines' | 'blank'
  snapToGrid: boolean
  showMinimap: boolean
}

export interface CanvasNode {
  id: string
  type: CanvasNodeType
  title: string
  x: number
  y: number
  width: number
  height: number
  zIndex?: number
  content?: string
  mediaUrl?: string
  thumbnail?: string
  status?: string
  color?: string
  entityKey?: string
  entityId?: number
  entityType?: 'drama' | 'episode' | 'character' | 'scene' | 'prop' | 'storyboard'
  meta?: Record<string, any>
}

export interface CanvasEdge {
  id: string
  source: string
  target: string
  kind?: CanvasEdgeKind
  label?: string
}

const VALID_NODE_TYPES = new Set<CanvasNodeType>([
  'script', 'text', 'character', 'scene', 'prop',
  'storyboard', 'image', 'video', 'audio', 'group',
])
const VALID_EDGE_KINDS = new Set<CanvasEdgeKind>(['sequence', 'reference', 'prompt'])
const VALID_BG_MODES = new Set<'dots' | 'lines' | 'blank'>(['dots', 'lines', 'blank'])

const DEFAULT_VIEWPORT: CanvasViewport = { x: 80, y: 80, k: 0.9 }
const DEFAULT_SETTINGS: CanvasSettings = { bgMode: 'dots', snapToGrid: false, showMinimap: true }

function finiteNum(val: unknown, fallback: number): number {
  const n = Number(val)
  return Number.isFinite(n) ? n : fallback
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function sanitizeViewport(input: unknown): CanvasViewport {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  return {
    x: clamp(finiteNum(obj.x, DEFAULT_VIEWPORT.x), -100000, 100000),
    y: clamp(finiteNum(obj.y, DEFAULT_VIEWPORT.y), -100000, 100000),
    k: clamp(finiteNum(obj.k, DEFAULT_VIEWPORT.k), 0.15, 3.0),
  }
}

export function sanitizeSettings(input: unknown): CanvasSettings {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const bg = typeof obj.bgMode === 'string' && VALID_BG_MODES.has(obj.bgMode as any)
    ? (obj.bgMode as CanvasSettings['bgMode'])
    : DEFAULT_SETTINGS.bgMode
  return {
    bgMode: bg,
    snapToGrid: Boolean(obj.snapToGrid),
    showMinimap: obj.showMinimap === undefined ? true : Boolean(obj.showMinimap),
  }
}

export function sanitizeNodes(input: unknown): CanvasNode[] {
  if (!Array.isArray(input)) return []
  const out: CanvasNode[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 128) : ''
    if (!id || seen.has(id)) continue
    const type = typeof r.type === 'string' && VALID_NODE_TYPES.has(r.type as CanvasNodeType)
      ? (r.type as CanvasNodeType)
      : 'text'
    const node: CanvasNode = {
      id,
      type,
      title: typeof r.title === 'string' ? r.title.slice(0, 200) : '',
      x: Math.round(clamp(finiteNum(r.x, 0), -50000, 50000)),
      y: Math.round(clamp(finiteNum(r.y, 0), -50000, 50000)),
      width: Math.round(clamp(finiteNum(r.width, type === 'group' ? 420 : 280), 120, 4000)),
      height: Math.round(clamp(finiteNum(r.height, type === 'group' ? 360 : 180), 64, 4000)),
    }
    if (r.zIndex !== undefined) node.zIndex = Math.round(finiteNum(r.zIndex, type === 'group' ? 0 : 1))
    if (typeof r.content === 'string') node.content = r.content.slice(0, 20000)
    if (typeof r.mediaUrl === 'string') node.mediaUrl = r.mediaUrl.slice(0, 1000)
    if (typeof r.thumbnail === 'string') node.thumbnail = r.thumbnail.slice(0, 1000)
    if (typeof r.status === 'string') node.status = r.status.slice(0, 64)
    if (typeof r.color === 'string') node.color = r.color.slice(0, 40)
    if (typeof r.entityKey === 'string') node.entityKey = r.entityKey.slice(0, 128)
    if (typeof r.entityId === 'number' && Number.isFinite(r.entityId)) node.entityId = r.entityId
    if (typeof r.entityType === 'string') node.entityType = r.entityType as CanvasNode['entityType']
    if (r.meta && typeof r.meta === 'object' && !Array.isArray(r.meta)) {
      node.meta = r.meta as Record<string, any>
    }
    seen.add(id)
    out.push(node)
  }
  return out
}

export function sanitizeEdges(input: unknown, validNodeIds?: Set<string>): CanvasEdge[] {
  if (!Array.isArray(input)) return []
  const out: CanvasEdge[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 160) : ''
    const source = typeof r.source === 'string' ? r.source.trim() : ''
    const target = typeof r.target === 'string' ? r.target.trim() : ''
    if (!id || !source || !target || source === target || seen.has(id)) continue
    if (validNodeIds && (!validNodeIds.has(source) || !validNodeIds.has(target))) continue
    const kind = typeof r.kind === 'string' && VALID_EDGE_KINDS.has(r.kind as CanvasEdgeKind)
      ? (r.kind as CanvasEdgeKind)
      : 'sequence'
    const edge: CanvasEdge = { id, source, target, kind }
    if (typeof r.label === 'string') edge.label = r.label.slice(0, 64)
    seen.add(id)
    out.push(edge)
  }
  return out
}

export interface DramaSnapshotForCanvas {
  drama: {
    id: number
    title: string
    description?: string | null
    style?: string | null
    aspectRatio?: string | null
    thumbnail?: string | null
  }
  episodes: Array<{
    id: number
    episodeNumber: number
    title: string
    content?: string | null
    scriptContent?: string | null
    videoUrl?: string | null
    thumbnail?: string | null
    duration?: number | null
    status?: string | null
  }>
  characters: Array<{
    id: number
    name: string
    role?: string | null
    description?: string | null
    appearance?: string | null
    imageUrl?: string | null
    voiceAudioUrl?: string | null
  }>
  scenes: Array<{
    id: number
    location: string
    time: string
    prompt?: string | null
    imageUrl?: string | null
    status?: string | null
  }>
  props: Array<{
    id: number
    name: string
    type?: string | null
    description?: string | null
    imageUrl?: string | null
    status?: string | null
  }>
  storyboards: Array<{
    id: number
    episodeId: number
    sceneId?: number | null
    storyboardNumber: number
    title?: string | null
    location?: string | null
    time?: string | null
    shotType?: string | null
    angle?: string | null
    movement?: string | null
    imagePrompt?: string | null
    videoPrompt?: string | null
    description?: string | null
    duration?: number | null
    composedImage?: string | null
    firstFrameImage?: string | null
    videoUrl?: string | null
    status?: string | null
  }>
  sbCharacters: Array<{ storyboardId: number; characterId: number }>
  sbProps: Array<{ storyboardId: number; propId: number }>
}

function previewText(raw: string | null | undefined, max = 380): string {
  const s = (raw || '').trim()
  if (s.length <= max) return s
  return `${s.slice(0, max)}…`
}

function normalizeMediaUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  const s = url.trim()
  if (!s) return undefined
  if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/')) return s
  return `/${s}`
}

/** Pure builder: lay out drama/episode assets & storyboards left-to-right with zero overlap */
export function buildGraphFromDrama(data: DramaSnapshotForCanvas, targetEpisodeId?: number | null): {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport: CanvasViewport
} {
  const nodes: CanvasNode[] = []
  const edges: CanvasEdge[] = []

  const eps = targetEpisodeId
    ? data.episodes.filter(e => e.id === targetEpisodeId)
    : data.episodes.slice(0, 1) // default to first episode for crisp layout if unscoped
  const activeEp = eps[0] || null
  const activeSbs = activeEp
    ? data.storyboards
      .filter(s => s.episodeId === activeEp.id)
      .sort((a, b) => a.storyboardNumber - b.storyboardNumber)
    : []

  // Column coordinates (aligned to reveric-style production flow)
  const COL_SCRIPT_X = 60
  const COL_ASSET_X = 440
  const COL_SB_X = 820
  const TOP_Y = 100

  // --- Column 0: Drama & Script ---
  const scriptNodes: CanvasNode[] = []
  const briefNode: CanvasNode = {
    id: `drama-${data.drama.id}`,
    type: 'text',
    title: data.drama.title,
    x: COL_SCRIPT_X,
    y: TOP_Y + 46,
    width: 300,
    height: 170,
    zIndex: 2,
    entityKey: `drama:${data.drama.id}`,
    entityType: 'drama',
    entityId: data.drama.id,
    content: previewText(data.drama.description || '在此梳理故事梗概、视觉风格与核心冲突，并连线至分镜节点。'),
    meta: { style: data.drama.style, aspectRatio: data.drama.aspectRatio },
  }
  scriptNodes.push(briefNode)

  let scriptCursorY = briefNode.y + briefNode.height + 28
  let primaryScriptId = briefNode.id
  if (activeEp) {
    const scriptNode: CanvasNode = {
      id: `ep-script-${activeEp.id}`,
      type: 'script',
      title: `EP${String(activeEp.episodeNumber).padStart(2, '0')} · ${activeEp.title}`,
      x: COL_SCRIPT_X,
      y: scriptCursorY,
      width: 300,
      height: 290,
      zIndex: 2,
      entityKey: `ep:${activeEp.id}:script`,
      entityType: 'episode',
      entityId: activeEp.id,
      status: activeEp.status || 'draft',
      content: previewText(activeEp.scriptContent || activeEp.content || '暂无剧本文本，双击右侧面板编辑或前往分集工作台使用 AI 改写。', 600),
      meta: { episodeNumber: activeEp.episodeNumber, duration: activeEp.duration || 0 },
    }
    scriptNodes.push(scriptNode)
    edges.push({
      id: `e-${briefNode.id}-${scriptNode.id}`,
      source: briefNode.id,
      target: scriptNode.id,
      kind: 'prompt',
      label: '改编',
    })
    primaryScriptId = scriptNode.id
    scriptCursorY = scriptNode.y + scriptNode.height + 32
  }
  nodes.push({
    id: 'grp-script',
    type: 'group',
    title: '01 · 剧本与设定',
    x: COL_SCRIPT_X - 24,
    y: TOP_Y,
    width: 348,
    height: Math.max(280, scriptCursorY - TOP_Y + 12),
    zIndex: 0,
    color: 'amber',
  })
  nodes.push(...scriptNodes)

  // --- Column 1: Assets (Characters / Scenes / Props) ---
  let assetCursorY = TOP_Y + 46
  const assetNodes: CanvasNode[] = []
  const charNodeIdById = new Map<number, string>()
  const sceneNodeIdById = new Map<number, string>()
  const propNodeIdById = new Map<number, string>()

  for (const ch of data.characters) {
    const id = `char-${ch.id}`
    charNodeIdById.set(ch.id, id)
    assetNodes.push({
      id,
      type: 'character',
      title: ch.name,
      x: COL_ASSET_X,
      y: assetCursorY,
      width: 280,
      height: ch.imageUrl ? 176 : 112,
      zIndex: 2,
      entityKey: `char:${ch.id}`,
      entityType: 'character',
      entityId: ch.id,
      thumbnail: normalizeMediaUrl(ch.imageUrl),
      mediaUrl: normalizeMediaUrl(ch.imageUrl),
      content: previewText(ch.appearance || ch.description || '', 180),
      meta: { role: ch.role || '', hasVoice: Boolean(ch.voiceAudioUrl) },
    })
    assetCursorY += (ch.imageUrl ? 176 : 112) + 22
  }

  for (const sc of data.scenes) {
    const id = `scene-${sc.id}`
    sceneNodeIdById.set(sc.id, id)
    assetNodes.push({
      id,
      type: 'scene',
      title: `${sc.location}${sc.time ? ` · ${sc.time}` : ''}`,
      x: COL_ASSET_X,
      y: assetCursorY,
      width: 280,
      height: sc.imageUrl ? 172 : 112,
      zIndex: 2,
      entityKey: `scene:${sc.id}`,
      entityType: 'scene',
      entityId: sc.id,
      thumbnail: normalizeMediaUrl(sc.imageUrl),
      mediaUrl: normalizeMediaUrl(sc.imageUrl),
      status: sc.status || 'pending',
      content: previewText(sc.prompt || '', 180),
      meta: { location: sc.location, time: sc.time },
    })
    assetCursorY += (sc.imageUrl ? 172 : 112) + 22
  }

  for (const pr of data.props) {
    const id = `prop-${pr.id}`
    propNodeIdById.set(pr.id, id)
    assetNodes.push({
      id,
      type: 'prop',
      title: pr.name,
      x: COL_ASSET_X,
      y: assetCursorY,
      width: 280,
      height: pr.imageUrl ? 160 : 104,
      zIndex: 2,
      entityKey: `prop:${pr.id}`,
      entityType: 'prop',
      entityId: pr.id,
      thumbnail: normalizeMediaUrl(pr.imageUrl),
      mediaUrl: normalizeMediaUrl(pr.imageUrl),
      status: pr.status || 'pending',
      content: previewText(pr.description || '', 160),
      meta: { propType: pr.type || '' },
    })
    assetCursorY += (pr.imageUrl ? 160 : 104) + 22
  }

  if (assetNodes.length > 0) {
    nodes.push({
      id: 'grp-assets',
      type: 'group',
      title: `02 · 角色 / 场景 / 道具 (${assetNodes.length})`,
      x: COL_ASSET_X - 24,
      y: TOP_Y,
      width: 328,
      height: Math.max(280, assetCursorY - TOP_Y + 12),
      zIndex: 0,
      color: 'teal',
    })
    nodes.push(...assetNodes)
  }

  // --- Column 2: Storyboard sequence grid ---
  const SB_W = 296
  const SB_H = 228
  const SB_GAP_X = 48
  const SB_GAP_Y = 34
  const SB_COLS = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(Math.max(1, activeSbs.length)))))
  const sbNodeIdById = new Map<number, string>()

  const sbNodes: CanvasNode[] = activeSbs.map((sb, idx) => {
    const col = idx % SB_COLS
    const row = Math.floor(idx / SB_COLS)
    const id = `sb-${sb.id}`
    sbNodeIdById.set(sb.id, id)
    const img = normalizeMediaUrl(sb.firstFrameImage || sb.composedImage)
    const vid = normalizeMediaUrl(sb.videoUrl)
    return {
      id,
      type: 'storyboard',
      title: `#${String(sb.storyboardNumber).padStart(2, '0')} ${sb.title || '镜头'}`,
      x: COL_SB_X + col * (SB_W + SB_GAP_X),
      y: TOP_Y + 46 + row * (SB_H + SB_GAP_Y),
      width: SB_W,
      height: SB_H,
      zIndex: 2,
      entityKey: `sb:${sb.id}`,
      entityType: 'storyboard',
      entityId: sb.id,
      thumbnail: img,
      mediaUrl: vid || img,
      status: vid ? 'completed' : (img ? 'image_ready' : (sb.status || 'pending')),
      content: previewText(sb.videoPrompt || sb.imagePrompt || sb.description || '', 220),
      meta: {
        storyboardNumber: sb.storyboardNumber,
        episodeId: sb.episodeId,
        episodeNumber: activeEp?.episodeNumber,
        shotType: sb.shotType || '',
        angle: sb.angle || '',
        movement: sb.movement || '',
        duration: sb.duration || 0,
        videoUrl: vid || '',
        imageUrl: img || '',
      },
    }
  })

  const sbGroupCols = activeSbs.length ? Math.min(SB_COLS, activeSbs.length) : 1
  const sbGroupRows = activeSbs.length ? Math.ceil(activeSbs.length / SB_COLS) : 1
  const sbGroupW = sbGroupCols * SB_W + Math.max(0, sbGroupCols - 1) * SB_GAP_X + 48
  const sbGroupH = Math.max(280, sbGroupRows * SB_H + Math.max(0, sbGroupRows - 1) * SB_GAP_Y + 76)

  nodes.push({
    id: 'grp-storyboards',
    type: 'group',
    title: `03 · 分镜序列 (${activeSbs.length})`,
    x: COL_SB_X - 24,
    y: TOP_Y,
    width: sbGroupW,
    height: sbGroupH,
    zIndex: 0,
    color: 'slate',
  })
  nodes.push(...sbNodes)

  // Connect script -> first storyboard
  if (sbNodes.length > 0) {
    edges.push({
      id: `e-${primaryScriptId}-${sbNodes[0].id}`,
      source: primaryScriptId,
      target: sbNodes[0].id,
      kind: 'prompt',
      label: '拆镜',
    })
  }

  // Connect sequential storyboards
  for (let i = 0; i < sbNodes.length - 1; i++) {
    edges.push({
      id: `e-seq-${sbNodes[i].id}-${sbNodes[i + 1].id}`,
      source: sbNodes[i].id,
      target: sbNodes[i + 1].id,
      kind: 'sequence',
    })
  }

  // Connect assets -> storyboards using join tables (limit visual noise if huge)
  const edgeKeys = new Set(edges.map(e => `${e.source}->${e.target}`))
  const pushRefEdge = (source: string | undefined, target: string | undefined) => {
    if (!source || !target) return
    const k = `${source}->${target}`
    if (edgeKeys.has(k)) return
    edgeKeys.add(k)
    edges.push({
      id: `e-ref-${source}-${target}`,
      source,
      target,
      kind: 'reference',
    })
  }

  for (const sb of activeSbs) {
    const targetId = sbNodeIdById.get(sb.id)
    if (sb.sceneId) pushRefEdge(sceneNodeIdById.get(sb.sceneId), targetId)
  }
  for (const link of data.sbCharacters) {
    pushRefEdge(charNodeIdById.get(link.characterId), sbNodeIdById.get(link.storyboardId))
  }
  for (const link of data.sbProps) {
    pushRefEdge(propNodeIdById.get(link.propId), sbNodeIdById.get(link.storyboardId))
  }

  // --- Column 3: Final Output ---
  const outputX = COL_SB_X - 24 + sbGroupW + 64
  const outputId = activeEp ? `ep-video-${activeEp.id}` : `drama-output-${data.drama.id}`
  const mergedUrl = normalizeMediaUrl(activeEp?.videoUrl)
  nodes.push({
    id: 'grp-output',
    type: 'group',
    title: '04 · 成片输出',
    x: outputX - 24,
    y: TOP_Y,
    width: 368,
    height: 310,
    zIndex: 0,
    color: 'emerald',
  })
  nodes.push({
    id: outputId,
    type: 'video',
    title: activeEp ? `EP${String(activeEp.episodeNumber).padStart(2, '0')} 成片` : '最终成片',
    x: outputX,
    y: TOP_Y + 46,
    width: 320,
    height: 230,
    zIndex: 2,
    entityKey: activeEp ? `ep:${activeEp.id}:video` : `drama:${data.drama.id}:video`,
    entityType: activeEp ? 'episode' : 'drama',
    entityId: activeEp ? activeEp.id : data.drama.id,
    mediaUrl: mergedUrl,
    thumbnail: normalizeMediaUrl(activeEp?.thumbnail || data.drama.thumbnail),
    status: mergedUrl ? 'completed' : 'pending',
    content: mergedUrl ? '已合成成片，点击可直接播放预览。' : '分镜视频全部就绪后，前往分集工作台合成导出成片。',
    meta: { duration: activeEp?.duration || 0, episodeNumber: activeEp?.episodeNumber },
  })
  if (sbNodes.length > 0) {
    edges.push({
      id: `e-out-${sbNodes[sbNodes.length - 1].id}-${outputId}`,
      source: sbNodes[sbNodes.length - 1].id,
      target: outputId,
      kind: 'sequence',
      label: '合成',
    })
  }

  return {
    nodes,
    edges,
    viewport: { x: 40, y: 20, k: 0.72 },
  }
}

/** Merge latest drama snapshot into existing canvas while preserving user-positioned nodes */
export function syncDramaIntoGraph(
  existingNodes: CanvasNode[],
  existingEdges: CanvasEdge[],
  data: DramaSnapshotForCanvas,
  targetEpisodeId?: number | null,
): { nodes: CanvasNode[]; edges: CanvasEdge[]; addedNodes: number; updatedNodes: number } {
  const fresh = buildGraphFromDrama(data, targetEpisodeId)
  const nodes = existingNodes.map(n => ({ ...n }))
  const edges = existingEdges.map(e => ({ ...e }))
  const byEntityKey = new Map<string, CanvasNode>()
  const idByEntityKey = new Map<string, string>()

  for (const n of nodes) {
    if (n.entityKey) {
      byEntityKey.set(n.entityKey, n)
      idByEntityKey.set(n.entityKey, n.id)
    }
  }

  let addedNodes = 0
  let updatedNodes = 0
  const maxExistingYByType = new Map<string, number>()
  for (const n of nodes) {
    const prev = maxExistingYByType.get(n.type) ?? 100
    maxExistingYByType.set(n.type, Math.max(prev, n.y + n.height))
  }

  const freshIdToActualId = new Map<string, string>()
  for (const fn of fresh.nodes) {
    if (fn.type === 'group') {
      if (!nodes.some(n => n.id === fn.id)) {
        nodes.push(fn)
        addedNodes++
      }
      continue
    }
    const existing = fn.entityKey ? byEntityKey.get(fn.entityKey) : undefined
    if (existing) {
      // Preserve position, size, and zIndex! Refresh latest server metadata/media
      existing.title = fn.title
      existing.content = fn.content
      existing.mediaUrl = fn.mediaUrl
      existing.thumbnail = fn.thumbnail
      existing.status = fn.status
      existing.meta = { ...(existing.meta || {}), ...(fn.meta || {}) }
      freshIdToActualId.set(fn.id, existing.id)
      updatedNodes++
    } else {
      const y = (maxExistingYByType.get(fn.type) ?? fn.y) + 28
      const placed = { ...fn, y }
      maxExistingYByType.set(fn.type, y + placed.height)
      nodes.push(placed)
      if (placed.entityKey) idByEntityKey.set(placed.entityKey, placed.id)
      freshIdToActualId.set(fn.id, placed.id)
      addedNodes++
    }
  }

  const existingEdgeKeys = new Set(edges.map(e => `${e.source}->${e.target}`))
  for (const fe of fresh.edges) {
    const source = freshIdToActualId.get(fe.source) || fe.source
    const target = freshIdToActualId.get(fe.target) || fe.target
    if (source === target) continue
    const key = `${source}->${target}`
    if (existingEdgeKeys.has(key)) continue
    if (!nodes.some(n => n.id === source) || !nodes.some(n => n.id === target)) continue
    edges.push({ ...fe, id: `${fe.id}-sync`, source, target })
    existingEdgeKeys.add(key)
  }

  return { nodes, edges, addedNodes, updatedNodes }
}

async function loadDramaSnapshot(dramaId: number): Promise<DramaSnapshotForCanvas | null> {
  const [drama] = await db.select().from(schema.dramas)
    .where(and(eq(schema.dramas.id, dramaId), isNull(schema.dramas.deletedAt)))
  if (!drama) return null

  const [episodes, characters, scenes, props] = await Promise.all([
    db.select().from(schema.episodes)
      .where(and(eq(schema.episodes.dramaId, dramaId), isNull(schema.episodes.deletedAt))),
    db.select().from(schema.characters)
      .where(and(eq(schema.characters.dramaId, dramaId), isNull(schema.characters.deletedAt))),
    db.select().from(schema.scenes)
      .where(and(eq(schema.scenes.dramaId, dramaId), isNull(schema.scenes.deletedAt))),
    db.select().from(schema.props)
      .where(and(eq(schema.props.dramaId, dramaId), isNull(schema.props.deletedAt))),
  ])

  const epIds = episodes.map(e => e.id)
  const storyboards = epIds.length
    ? await db.select().from(schema.storyboards)
      .where(and(inArray(schema.storyboards.episodeId, epIds), isNull(schema.storyboards.deletedAt)))
    : []

  const sbIds = storyboards.map(s => s.id)
  const [sbCharacters, sbProps] = sbIds.length
    ? await Promise.all([
      db.select({
        storyboardId: schema.storyboardCharacters.storyboardId,
        characterId: schema.storyboardCharacters.characterId,
      }).from(schema.storyboardCharacters).where(inArray(schema.storyboardCharacters.storyboardId, sbIds)),
      db.select({
        storyboardId: schema.storyboardProps.storyboardId,
        propId: schema.storyboardProps.propId,
      }).from(schema.storyboardProps).where(inArray(schema.storyboardProps.storyboardId, sbIds)),
    ])
    : [[], []]

  return {
    drama,
    episodes: episodes.sort((a, b) => a.episodeNumber - b.episodeNumber),
    characters,
    scenes,
    props,
    storyboards,
    sbCharacters,
    sbProps,
  }
}

function serializeCanvasRow(row: typeof schema.canvases.$inferSelect, includeGraph = false) {
  const nodes = safeParseJson<CanvasNode[]>(row.nodesJson, [])
  const edges = safeParseJson<CanvasEdge[]>(row.edgesJson, [])
  const base: Record<string, any> = {
    id: row.id,
    drama_id: row.dramaId,
    episode_id: row.episodeId,
    title: row.title,
    description: row.description || '',
    thumbnail: row.thumbnail || nodes.find(n => n.thumbnail)?.thumbnail || null,
    version: row.version,
    node_count: nodes.length,
    edge_count: edges.length,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
  if (includeGraph) {
    base.viewport = sanitizeViewport(safeParseJson(row.viewportJson, DEFAULT_VIEWPORT))
    base.settings = sanitizeSettings(safeParseJson(row.settingsJson, DEFAULT_SETTINGS))
    base.nodes = nodes
    base.edges = edges
  }
  return base
}

const CANVAS_MAX_BODY = 5 * 1024 * 1024 // 5MB
const app = new Hono()
app.use('*', bodyLimit({ maxSize: CANVAS_MAX_BODY, onError: c => badRequest(c, '画布数据过大（超过 5MB 限制）') }))

// GET /canvases — Lightweight list
app.get('/', async (c) => {
  const dramaIdRaw = c.req.query('drama_id')
  const episodeIdRaw = c.req.query('episode_id')
  const filters = [isNull(schema.canvases.deletedAt)]
  if (dramaIdRaw) {
    const id = Number(dramaIdRaw)
    if (Number.isFinite(id) && id > 0) filters.push(eq(schema.canvases.dramaId, id))
  }
  if (episodeIdRaw) {
    const id = Number(episodeIdRaw)
    if (Number.isFinite(id) && id > 0) filters.push(eq(schema.canvases.episodeId, id))
  }
  const rows = await db.select().from(schema.canvases)
    .where(and(...filters))
    .orderBy(desc(schema.canvases.updatedAt))
  return success(c, rows.map(r => serializeCanvasRow(r, false)))
})

// POST /canvases — Create a new canvas
app.post('/', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : '未命名画布'
  const ts = now()
  const nodes = sanitizeNodes(body.nodes)
  const edges = sanitizeEdges(body.edges, new Set(nodes.map(n => n.id)))
  const viewport = sanitizeViewport(body.viewport)
  const settings = sanitizeSettings(body.settings)

  const res = await db.insert(schema.canvases).values({
    dramaId: typeof body.drama_id === 'number' ? body.drama_id : null,
    episodeId: typeof body.episode_id === 'number' ? body.episode_id : null,
    title,
    description: typeof body.description === 'string' ? body.description.slice(0, 500) : null,
    viewportJson: JSON.stringify(viewport),
    nodesJson: JSON.stringify(nodes),
    edgesJson: JSON.stringify(edges),
    settingsJson: JSON.stringify(settings),
    thumbnail: typeof body.thumbnail === 'string' ? body.thumbnail : null,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
  })
  const [row] = await db.select().from(schema.canvases).where(eq(schema.canvases.id, getInsertId(res)))
  return created(c, serializeCanvasRow(row, true))
})

// POST /canvases/from-drama/:dramaId — Reuse or generate connected canvas from drama/episode
app.post('/from-drama/:dramaId', async (c) => {
  const dramaId = Number(c.req.param('dramaId'))
  if (!Number.isFinite(dramaId) || dramaId <= 0) return badRequest(c, '无效的剧目 ID')

  const body = await c.req.json().catch(() => ({}))
  const episodeId = typeof body.episode_id === 'number' && body.episode_id > 0 ? body.episode_id : null
  const reuseExisting = body.reuse_existing !== false

  if (reuseExisting) {
    const conds = [isNull(schema.canvases.deletedAt), eq(schema.canvases.dramaId, dramaId)]
    if (episodeId) conds.push(eq(schema.canvases.episodeId, episodeId))
    const existingRows = await db.select().from(schema.canvases)
      .where(and(...conds))
      .orderBy(desc(schema.canvases.updatedAt))
    const matched = episodeId
      ? existingRows[0]
      : existingRows.find(r => r.episodeId === null) || existingRows[0]
    if (matched) return success(c, serializeCanvasRow(matched, true))
  }

  const snap = await loadDramaSnapshot(dramaId)
  if (!snap) return notFound(c, '剧目不存在')

  const targetEp = episodeId
    ? snap.episodes.find(e => e.id === episodeId) || null
    : snap.episodes[0] || null
  const graph = buildGraphFromDrama(snap, targetEp?.id || null)
  const ts = now()
  const title = typeof body.title === 'string' && body.title.trim()
    ? body.title.trim().slice(0, 120)
    : targetEp
      ? `${snap.drama.title} · EP${String(targetEp.episodeNumber).padStart(2, '0')}`
      : `${snap.drama.title} · 创作画布`

  const thumb = normalizeMediaUrl(snap.drama.thumbnail || snap.characters[0]?.imageUrl || snap.scenes[0]?.imageUrl) || null
  const res = await db.insert(schema.canvases).values({
    dramaId,
    episodeId: episodeId || null,
    title,
    description: snap.drama.description || null,
    viewportJson: JSON.stringify(graph.viewport),
    nodesJson: JSON.stringify(graph.nodes),
    edgesJson: JSON.stringify(graph.edges),
    settingsJson: JSON.stringify(DEFAULT_SETTINGS),
    thumbnail: thumb,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
  })
  const [row] = await db.select().from(schema.canvases).where(eq(schema.canvases.id, getInsertId(res)))
  return created(c, serializeCanvasRow(row, true))
})

// GET /canvases/:id — Full canvas graph
app.get('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id) || id <= 0) return badRequest(c, '无效的画布 ID')
  const [row] = await db.select().from(schema.canvases)
    .where(and(eq(schema.canvases.id, id), isNull(schema.canvases.deletedAt)))
  if (!row) return notFound(c, '画布不存在')
  return success(c, serializeCanvasRow(row, true))
})

// PUT /canvases/:id — Save canvas
app.put('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id) || id <= 0) return badRequest(c, '无效的画布 ID')
  const [existing] = await db.select().from(schema.canvases)
    .where(and(eq(schema.canvases.id, id), isNull(schema.canvases.deletedAt)))
  if (!existing) return notFound(c, '画布不存在')

  const body = await c.req.json().catch(() => ({}))
  const updates: Partial<typeof schema.canvases.$inferInsert> = {
    updatedAt: now(),
    version: (existing.version || 1) + 1,
  }
  if (typeof body.title === 'string' && body.title.trim()) {
    updates.title = body.title.trim().slice(0, 120)
  }
  if (typeof body.description === 'string') {
    updates.description = body.description.slice(0, 500)
  }
  if ('drama_id' in body) {
    updates.dramaId = typeof body.drama_id === 'number' && body.drama_id > 0 ? body.drama_id : null
  }
  if ('episode_id' in body) {
    updates.episodeId = typeof body.episode_id === 'number' && body.episode_id > 0 ? body.episode_id : null
  }
  if (body.viewport !== undefined) {
    updates.viewportJson = JSON.stringify(sanitizeViewport(body.viewport))
  }
  if (body.settings !== undefined) {
    updates.settingsJson = JSON.stringify(sanitizeSettings(body.settings))
  }
  if (body.nodes !== undefined) {
    const cleanNodes = sanitizeNodes(body.nodes)
    updates.nodesJson = JSON.stringify(cleanNodes)
    if (body.edges !== undefined) {
      updates.edgesJson = JSON.stringify(sanitizeEdges(body.edges, new Set(cleanNodes.map(n => n.id))))
    }
    const autoThumb = cleanNodes.find(n => n.thumbnail)?.thumbnail
    if (autoThumb && !existing.thumbnail) updates.thumbnail = autoThumb
  } else if (body.edges !== undefined) {
    const currentNodes = safeParseJson<CanvasNode[]>(existing.nodesJson, [])
    updates.edgesJson = JSON.stringify(sanitizeEdges(body.edges, new Set(currentNodes.map(n => n.id))))
  }
  if (typeof body.thumbnail === 'string') {
    updates.thumbnail = body.thumbnail.slice(0, 1000) || null
  }

  await db.update(schema.canvases).set(updates).where(eq(schema.canvases.id, id))
  const [updated] = await db.select().from(schema.canvases).where(eq(schema.canvases.id, id))
  return success(c, serializeCanvasRow(updated, true))
})

// POST /canvases/:id/sync-drama — Pull latest drama assets/storyboards without moving user nodes
app.post('/:id/sync-drama', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id) || id <= 0) return badRequest(c, '无效的画布 ID')
  const [existing] = await db.select().from(schema.canvases)
    .where(and(eq(schema.canvases.id, id), isNull(schema.canvases.deletedAt)))
  if (!existing) return notFound(c, '画布不存在')
  if (!existing.dramaId) return badRequest(c, '当前画布未绑定剧目')

  const snap = await loadDramaSnapshot(existing.dramaId)
  if (!snap) return notFound(c, '绑定的剧目不存在')

  const currentNodes = safeParseJson<CanvasNode[]>(existing.nodesJson, [])
  const currentEdges = safeParseJson<CanvasEdge[]>(existing.edgesJson, [])
  const merged = syncDramaIntoGraph(currentNodes, currentEdges, snap, existing.episodeId)
  const ts = now()

  await db.update(schema.canvases).set({
    nodesJson: JSON.stringify(merged.nodes),
    edgesJson: JSON.stringify(merged.edges),
    version: (existing.version || 1) + 1,
    updatedAt: ts,
  }).where(eq(schema.canvases.id, id))

  const [updated] = await db.select().from(schema.canvases).where(eq(schema.canvases.id, id))
  return success(c, {
    ...serializeCanvasRow(updated, true),
    sync_summary: { added_nodes: merged.addedNodes, updated_nodes: merged.updatedNodes },
  })
})

// DELETE /canvases/:id — Soft delete
app.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isFinite(id) || id <= 0) return badRequest(c, '无效的画布 ID')
  await db.update(schema.canvases).set({ deletedAt: now() }).where(eq(schema.canvases.id, id))
  return success(c, { id, deleted: true })
})

export default app
