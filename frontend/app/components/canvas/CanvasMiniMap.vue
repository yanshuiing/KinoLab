<template>
  <div
    ref="mapRef"
    class="minimap"
    @pointerdown.stop="onPointerDown"
    @pointermove.stop="onPointerMove"
    @pointerup.stop="onPointerUp"
  >
    <div class="minimap-nodes">
      <div
        v-for="item in mappedNodes"
        :key="item.id"
        class="minimap-node"
        :class="{ active: selectedIds.includes(item.id), group: item.isGroup }"
        :style="{
          left: `${item.x}px`,
          top: `${item.y}px`,
          width: `${item.w}px`,
          height: `${item.h}px`,
          background: item.isGroup ? 'transparent' : item.color,
          borderColor: item.isGroup ? item.color : undefined,
        }"
      />
    </div>
    <div
      class="minimap-viewport"
      :style="{
        left: `${vpRect.x}px`,
        top: `${vpRect.y}px`,
        width: `${vpRect.w}px`,
        height: `${vpRect.h}px`,
      }"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CanvasNode, CanvasViewport } from './types'
import { nodeTypeMeta } from './canvas-utils'

const props = defineProps<{
  nodes: CanvasNode[]
  selectedIds: string[]
  viewport: CanvasViewport
  viewWidth: number
  viewHeight: number
}>()

const emit = defineEmits<{
  (e: 'jump', vp: CanvasViewport): void
}>()

const MAP_W = 196
const MAP_H = 124
const mapRef = ref<HTMLElement | null>(null)
const dragging = ref(false)

const bounds = computed(() => {
  if (!props.nodes.length) {
    return { x: -400, y: -300, scale: 0.14, ox: 30, oy: 20 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of props.nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + n.width)
    maxY = Math.max(maxY, n.y + n.height)
  }
  minX -= 220
  minY -= 180
  maxX += 220
  maxY += 180
  const bw = Math.max(600, maxX - minX)
  const bh = Math.max(400, maxY - minY)
  const scale = Math.min(MAP_W / bw, MAP_H / bh)
  return {
    x: minX,
    y: minY,
    scale,
    ox: (MAP_W - bw * scale) / 2,
    oy: (MAP_H - bh * scale) / 2,
  }
})

const mappedNodes = computed(() => {
  const b = bounds.value
  return props.nodes.map((n) => ({
    id: n.id,
    x: (n.x - b.x) * b.scale + b.ox,
    y: (n.y - b.y) * b.scale + b.oy,
    w: Math.max(4, n.width * b.scale),
    h: Math.max(3, n.height * b.scale),
    color: nodeTypeMeta(n.type).color,
    isGroup: n.type === 'group',
  }))
})

const vpRect = computed(() => {
  const b = bounds.value
  const vx = -props.viewport.x / props.viewport.k
  const vy = -props.viewport.y / props.viewport.k
  const vw = props.viewWidth / props.viewport.k
  const vh = props.viewHeight / props.viewport.k
  return {
    x: (vx - b.x) * b.scale + b.ox,
    y: (vy - b.y) * b.scale + b.oy,
    w: Math.max(10, vw * b.scale),
    h: Math.max(8, vh * b.scale),
  }
})

function jumpAt(e: PointerEvent) {
  const rect = mapRef.value?.getBoundingClientRect()
  if (!rect) return
  const b = bounds.value
  const wx = (e.clientX - rect.left - b.ox) / b.scale + b.x
  const wy = (e.clientY - rect.top - b.oy) / b.scale + b.y
  emit('jump', {
    k: props.viewport.k,
    x: props.viewWidth / 2 - wx * props.viewport.k,
    y: props.viewHeight / 2 - wy * props.viewport.k,
  })
}

function onPointerDown(e: PointerEvent) {
  dragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  jumpAt(e)
}
function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  jumpAt(e)
}
function onPointerUp() {
  dragging.value = false
}
</script>

<style scoped>
.minimap {
  position: relative;
  width: 196px;
  height: 124px;
  border-radius: 12px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  cursor: crosshair;
  user-select: none;
}
.minimap-nodes {
  position: absolute;
  inset: 0;
}
.minimap-node {
  position: absolute;
  border-radius: 2px;
  opacity: 0.72;
}
.minimap-node.group {
  border: 1px dashed;
  opacity: 0.45;
}
.minimap-node.active {
  opacity: 1;
  box-shadow: 0 0 0 1px #fff;
}
.minimap-viewport {
  position: absolute;
  border: 1.5px solid var(--accent);
  background: var(--accent-bg);
  border-radius: 3px;
  pointer-events: none;
}
</style>
