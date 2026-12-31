import type { CanvasEdge, CanvasEdgeKind, CanvasNode, CanvasNodeType, CanvasViewport } from './types'

export const GRID_SIZE = 20

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val))
}

export function snapVal(val: number, enabled: boolean, grid = GRID_SIZE): number {
  return enabled ? Math.round(val / grid) * grid : Math.round(val)
}

export function screenToWorld(clientX: number, clientY: number, rect: DOMRect, vp: CanvasViewport) {
  return {
    x: (clientX - rect.left - vp.x) / vp.k,
    y: (clientY - rect.top - vp.y) / vp.k,
  }
}

export function buildBezierPath(sx: number, sy: number, ex: number, ey: number): string {
  const dx = Math.abs(ex - sx)
  const curvature = Math.max(dx * 0.48, 56)
  return `M ${sx} ${sy} C ${sx + curvature} ${sy}, ${ex - curvature} ${ey}, ${ex} ${ey}`
}

export function edgeAnchorPair(from: CanvasNode, to: CanvasNode) {
  const sx = from.x + from.width
  const sy = from.y + from.height / 2
  const ex = to.x
  const ey = to.y + to.height / 2
  return { sx, sy, ex, ey, mx: (sx + ex) / 2, my: (sy + ey) / 2 }
}

export function edgeKindMeta(kind?: CanvasEdgeKind) {
  switch (kind) {
    case 'reference':
      return { label: '参考', color: '#3f9a90', dash: '5 4' }
    case 'prompt':
      return { label: '提示词', color: '#5d90dc', dash: '' }
    default:
      return { label: '顺序', color: 'var(--accent)', dash: '' }
  }
}

export function nodeTypeMeta(type: CanvasNodeType): { label: string; color: string; defaultW: number; defaultH: number } {
  switch (type) {
    case 'script':
      return { label: '剧本', color: '#d98a2b', defaultW: 300, defaultH: 250 }
    case 'text':
      return { label: '文本', color: '#8c8579', defaultW: 280, defaultH: 170 }
    case 'character':
      return { label: '角色', color: '#e06c42', defaultW: 276, defaultH: 176 }
    case 'scene':
      return { label: '场景', color: '#3f9a90', defaultW: 280, defaultH: 172 }
    case 'prop':
      return { label: '道具', color: '#c0843c', defaultW: 268, defaultH: 156 }
    case 'storyboard':
      return { label: '分镜', color: '#5d90dc', defaultW: 296, defaultH: 228 }
    case 'image':
      return { label: '图片', color: '#4ca388', defaultW: 280, defaultH: 210 }
    case 'video':
      return { label: '视频', color: '#cf5d35', defaultW: 320, defaultH: 224 }
    case 'audio':
      return { label: '音频', color: '#a17be0', defaultW: 280, defaultH: 132 }
    case 'group':
      return { label: '分组', color: '#8c8579', defaultW: 420, defaultH: 340 }
  }
}

export function computeFitViewport(nodes: CanvasNode[], viewW: number, viewH: number, pad = 64): CanvasViewport {
  if (!nodes.length || viewW <= 0 || viewH <= 0) return { x: 80, y: 80, k: 0.9 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + n.width)
    maxY = Math.max(maxY, n.y + n.height)
  }
  const contentW = Math.max(200, maxX - minX)
  const contentH = Math.max(160, maxY - minY)
  const scale = clamp(Math.min((viewW - pad * 2) / contentW, (viewH - pad * 2) / contentH), 0.18, 1.35)
  return {
    k: scale,
    x: (viewW - contentW * scale) / 2 - minX * scale,
    y: (viewH - contentH * scale) / 2 - minY * scale,
  }
}

export function uid(prefix = 'n'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/** Smart left-to-right cinema stage auto-layout preserving edges */
export function autoLayoutNodes(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  const stageOrder: Record<CanvasNodeType, number> = {
    group: -1,
    text: 0,
    script: 0,
    character: 1,
    scene: 1,
    prop: 1,
    audio: 1,
    image: 2,
    storyboard: 2,
    video: 3,
  }
  const buckets = new Map<number, CanvasNode[]>()
  for (const n of nodes) {
    if (n.type === 'group') continue
    const col = stageOrder[n.type] ?? 2
    const list = buckets.get(col) || []
    list.push(n)
    buckets.set(col, list)
  }

  const nextMap = new Map<string, { x: number; y: number }>()
  let cursorX = 60
  for (const col of [0, 1, 2, 3]) {
    const items = (buckets.get(col) || []).sort((a, b) => {
      if (col === 2) {
        const na = Number(a.meta?.storyboardNumber ?? 9999)
        const nb = Number(b.meta?.storyboardNumber ?? 9999)
        if (na !== nb) return na - nb
      }
      return a.y - b.y
    })
    if (!items.length) continue
    if (col === 2 && items.length > 3) {
      const cols = Math.min(3, Math.ceil(Math.sqrt(items.length)))
      const colW = Math.max(...items.map(i => i.width)) + 44
      const rowH = Math.max(...items.map(i => i.height)) + 34
      items.forEach((n, idx) => {
        nextMap.set(n.id, {
          x: cursorX + (idx % cols) * colW,
          y: 120 + Math.floor(idx / cols) * rowH,
        })
      })
      cursorX += cols * colW + 84
    } else {
      let cursorY = 120
      let maxW = 0
      for (const n of items) {
        nextMap.set(n.id, { x: cursorX, y: cursorY })
        cursorY += n.height + 26
        maxW = Math.max(maxW, n.width)
      }
      cursorX += maxW + 92
    }
  }

  // Reposition bound groups around their stages neatly
  return nodes.map((n) => {
    const pos = nextMap.get(n.id)
    if (pos) return { ...n, x: pos.x, y: pos.y }
    return n
  })
}

export function normalizeMedia(url?: string | null): string {
  if (!url) return ''
  const s = url.trim()
  if (!s) return ''
  if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/') || s.startsWith('data:')) return s
  return `/${s}`
}

export function formatEdgeList(edges: CanvasEdge[]) {
  return edges
}
