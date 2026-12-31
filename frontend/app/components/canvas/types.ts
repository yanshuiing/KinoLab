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
export type CanvasBgMode = 'dots' | 'lines' | 'blank'
export type CanvasToolMode = 'select' | 'pan'

export interface CanvasViewport {
  x: number
  y: number
  k: number
}

export interface CanvasSettings {
  bgMode: CanvasBgMode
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

export interface CanvasDoc {
  id: number
  drama_id: number | null
  episode_id: number | null
  title: string
  description: string
  thumbnail: string | null
  version: number
  node_count: number
  edge_count: number
  viewport: CanvasViewport
  settings: CanvasSettings
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  created_at: string
  updated_at: string
}
