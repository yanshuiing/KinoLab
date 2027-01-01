<template>
  <Teleport to="body">
    <div v-if="open" class="bpm-overlay" @click.self="$emit('close')">
      <div class="bpm-dialog" role="dialog" aria-label="白膜机位与站位预演">
        <header class="bpm-head">
          <div>
            <h3 class="bpm-title">白膜机位与站位预演</h3>
            <p class="bpm-sub">拖拽角色、机位与主光，自动换算画左/画右与 180° 轴线描述（点击角色可旋转朝向）</p>
          </div>
          <button type="button" class="btn btn-icon btn-sm" @click="$emit('close')">
            <X :size="15" />
          </button>
        </header>

        <div class="bpm-body">
          <div class="bpm-stage-wrap">
            <svg
              ref="svgRef"
              viewBox="0 0 600 380"
              class="bpm-svg"
              @pointermove="onPointerMove"
              @pointerup="endDrag"
              @pointerleave="endDrag"
            >
              <!-- Floor Grid -->
              <rect x="0" y="0" width="600" height="380" class="bpm-floor" />
              <g class="bpm-grid">
                <line v-for="x in gridX" :key="'gx' + x" :x1="x" y1="0" :x2="x" y2="380" />
                <line v-for="y in gridY" :key="'gy' + y" x1="0" :y1="y" x2="600" :y2="y" />
              </g>
              <text x="292" y="18" class="bpm-compass">北 / 景深后方</text>
              <text x="282" y="370" class="bpm-compass">南 / 摄影机侧</text>
              <text x="10" y="194" class="bpm-compass">西</text>
              <text x="576" y="194" class="bpm-compass">东</text>

              <!-- 180-degree Axis Line between first two actors -->
              <line
                v-if="actors.length >= 2"
                :x1="actors[0].x"
                :y1="actors[0].y"
                :x2="actors[1].x"
                :y2="actors[1].y"
                class="bpm-axis"
                stroke-dasharray="6 5"
              />

              <!-- Camera FOV Cone -->
              <polygon :points="fovPolygon" class="bpm-fov" />
              <line :x1="camera.x" :y1="camera.y" :x2="camTarget.x" :y2="camTarget.y" class="bpm-cam-ray" />

              <!-- Main Light Ray -->
              <line :x1="light.x" :y1="light.y" :x2="sceneCenter.x" :y2="sceneCenter.y" class="bpm-light-ray" stroke-dasharray="4 4" />

              <!-- Actors -->
              <g
                v-for="(a, idx) in actors"
                :key="a.id"
                :transform="`translate(${a.x}, ${a.y})`"
                class="bpm-node"
                @pointerdown.stop="startDrag('actor', idx, $event)"
                @click.stop="rotateActor(idx)"
              >
                <!-- Facing wedge -->
                <polygon
                  :points="facingArrow(a.angle)"
                  class="bpm-facing"
                />
                <circle r="20" :class="['bpm-actor-circle', idx === 0 ? 'is-primary' : 'is-secondary']" />
                <text y="4" text-anchor="middle" class="bpm-actor-label">{{ shortLabel(a.name) }}</text>
                <text y="45" text-anchor="middle" class="bpm-node-sub">{{ a.name }}</text>
              </g>

              <!-- Main Light Marker -->
              <g
                :transform="`translate(${light.x}, ${light.y})`"
                class="bpm-node"
                @pointerdown.stop="startDrag('light', 0, $event)"
              >
                <circle r="15" class="bpm-light-circle" />
                <text y="5" text-anchor="middle" class="bpm-emoji">☀</text>
                <text y="28" text-anchor="middle" class="bpm-node-sub">主光</text>
              </g>

              <!-- Camera Marker -->
              <g
                :transform="`translate(${camera.x}, ${camera.y})`"
                class="bpm-node"
                @pointerdown.stop="startDrag('camera', 0, $event)"
              >
                <rect x="-18" y="-13" width="36" height="26" rx="6" class="bpm-cam-box" />
                <text y="4" text-anchor="middle" class="bpm-cam-text">{{ focalMm }}mm</text>
                <text y="27" text-anchor="middle" class="bpm-node-sub">机位</text>
              </g>
            </svg>
          </div>

          <aside class="bpm-controls">
            <div class="bpm-ctrl-group">
              <label class="bpm-lbl">焦段</label>
              <div class="bpm-pills">
                <button
                  v-for="mm in [24, 35, 50, 65, 85]"
                  :key="mm"
                  type="button"
                  class="bpm-pill"
                  :class="{ active: focalMm === mm }"
                  @click="focalMm = mm"
                >
                  {{ mm }}mm
                </button>
              </div>
            </div>

            <div class="bpm-ctrl-group">
              <label class="bpm-lbl">机位高度</label>
              <div class="bpm-pills">
                <button
                  v-for="h in heights"
                  :key="h"
                  type="button"
                  class="bpm-pill"
                  :class="{ active: heightLabel === h }"
                  @click="heightLabel = h"
                >
                  {{ h }}
                </button>
              </div>
            </div>

            <div class="bpm-ctrl-group">
              <label class="bpm-lbl">主体受光取向</label>
              <div class="bpm-pills">
                <button
                  v-for="p in LIGHTING_PRESETS"
                  :key="p.id"
                  type="button"
                  class="bpm-pill"
                  :class="{ active: lightingId === p.id }"
                  @click="lightingId = p.id"
                >
                  {{ p.label }}
                </button>
              </div>
            </div>

            <div class="bpm-ctrl-group">
              <label class="bpm-lbl">自动换算的轴线与机位描述</label>
              <textarea :value="generatedSummary" readonly class="textarea bpm-output" rows="6" />
            </div>

            <div class="bpm-hint">提示：拖动圆点移动站位，单击角色旋转朝向（45°/次）；虚线为 180° 对话轴线。</div>
          </aside>
        </div>

        <footer class="bpm-foot">
          <button type="button" class="btn" @click="exportPng">
            <Download :size="13" />
            导出白膜图 PNG
          </button>
          <button type="button" class="btn btn-primary" @click="applyToPrompt">
            写入当前视频提示词
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Download, X } from 'lucide-vue-next'
import { LIGHTING_PRESETS, type LightingPreset } from '~/utils/video-prompt-lint'

const props = defineProps<{
  open: boolean
  characterNames: string[]
  sceneName: string
}>()

const emit = defineEmits<{
  close: []
  insertPrompt: [text: string]
}>()

const gridX = [60, 120, 180, 240, 300, 360, 420, 480, 540]
const gridY = [60, 120, 180, 240, 300]
const heights = ['低机位', '平视', '微俯', '高俯瞰']

const svgRef = ref<SVGSVGElement | null>(null)
const focalMm = ref(35)
const heightLabel = ref('平视')
const lightingId = ref<LightingPreset['id']>('restrained')
const camera = ref({ x: 300, y: 315 })
const light = ref({ x: 110, y: 95 })
const actors = ref<Array<{ id: string; name: string; x: number; y: number; angle: number }>>([])

watch(() => props.open, (isOpen) => {
  if (!isOpen) return
  const names = props.characterNames.length ? props.characterNames : ['角色A', '角色B']
  actors.value = names.slice(0, 5).map((name, i) => {
    const count = Math.min(names.length, 5)
    const x = count === 1 ? 300 : Math.round(180 + (240 / Math.max(1, count - 1)) * i)
    const y = i % 2 === 0 ? 155 : 170
    const angle = count === 1 ? 90 : (i === 0 ? 0 : 180)
    return { id: `actor-${i}`, name, x, y, angle }
  })
})

const sceneCenter = computed(() => {
  if (!actors.value.length) return { x: 300, y: 165 }
  const sx = actors.value.reduce((s, a) => s + a.x, 0) / actors.value.length
  const sy = actors.value.reduce((s, a) => s + a.y, 0) / actors.value.length
  return { x: sx, y: sy }
})

const camTarget = computed(() => sceneCenter.value)

const fovPolygon = computed(() => {
  const dx = camTarget.value.x - camera.value.x
  const dy = camTarget.value.y - camera.value.y
  const baseAngle = Math.atan2(dy, dx)
  const halfRad = (Math.max(18, 95 - focalMm.value * 0.85) * Math.PI) / 180 / 2
  const dist = 250
  const p1x = camera.value.x + Math.cos(baseAngle - halfRad) * dist
  const p1y = camera.value.y + Math.sin(baseAngle - halfRad) * dist
  const p2x = camera.value.x + Math.cos(baseAngle + halfRad) * dist
  const p2y = camera.value.y + Math.sin(baseAngle + halfRad) * dist
  return `${camera.value.x},${camera.value.y} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`
})

function facingArrow(deg: number) {
  const rad = (deg * Math.PI) / 180
  const tipX = Math.cos(rad) * 32
  const tipY = Math.sin(rad) * 32
  const leftX = Math.cos(rad + 0.5) * 20
  const leftY = Math.sin(rad + 0.5) * 20
  const rightX = Math.cos(rad - 0.5) * 20
  const rightY = Math.sin(rad - 0.5) * 20
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`
}

function shortLabel(name: string) {
  return name.trim().slice(0, 1)
}

function cardinalSide(dx: number, dy: number) {
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? '南侧' : '北侧'
  return dx >= 0 ? '东侧' : '西侧'
}

const generatedSummary = computed(() => {
  const cx = sceneCenter.value.x
  const cy = sceneCenter.value.y
  const fx = cx - camera.value.x
  const fy = cy - camera.value.y
  const fLen = Math.hypot(fx, fy) || 1
  const fnx = fx / fLen
  const fny = fy / fLen
  // Camera right vector = (-fny, fnx) in SVG coordinates (y down)
  const rnx = -fny
  const rny = fnx

  const camSide = cardinalSide(camera.value.x - cx, camera.value.y - cy)
  const ldx = light.value.x - cx
  const ldy = light.value.y - cy
  const lRight = ldx * rnx + ldy * rny
  const lFront = -(ldx * fnx + ldy * fny)
  const lightSide = `${lRight < -25 ? '左' : lRight > 25 ? '右' : '正'}${lFront > 25 ? '前' : lFront < -25 ? '后' : '侧'}方`

  const actorDescs = actors.value.map((a) => {
    const relRight = (a.x - cx) * rnx + (a.y - cy) * rny
    const pos = relRight < -22 ? '画左' : relRight > 22 ? '画右' : '画面中央'
    const rad = (a.angle * Math.PI) / 180
    const faceRight = Math.cos(rad) * rnx + Math.sin(rad) * rny
    const faceFwd = Math.cos(rad) * fnx + Math.sin(rad) * fny
    const facing = Math.abs(faceRight) >= Math.abs(faceFwd)
      ? (faceRight >= 0 ? '面向画右' : '面向画左')
      : (faceFwd >= 0 ? '背向镜头' : '面向镜头')
    return `@${a.name} 位于${pos}${facing}`
  })

  const preset = LIGHTING_PRESETS.find(p => p.id === lightingId.value)
  const sceneTag = props.sceneName ? `@${props.sceneName}，` : ''
  return `${sceneTag}机位位于${camSide}（${focalMm.value}mm，${heightLabel.value}）；主光来自${lightSide}；${actorDescs.join('，')}。以上仅定空间与180°轴线关系，首帧直接呈现实拍画面不复刻示意图。${preset ? preset.clause : ''}`
})

let dragging: { kind: 'actor' | 'camera' | 'light'; idx: number; moved: boolean } | null = null

function svgPoint(ev: PointerEvent) {
  const svg = svgRef.value
  if (!svg) return null
  const pt = svg.createSVGPoint()
  pt.x = ev.clientX
  pt.y = ev.clientY
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const res = pt.matrixTransform(ctm.inverse())
  return { x: Math.max(24, Math.min(576, Math.round(res.x))), y: Math.max(24, Math.min(356, Math.round(res.y))) }
}

function startDrag(kind: 'actor' | 'camera' | 'light', idx: number, _ev: PointerEvent) {
  dragging = { kind, idx, moved: false }
}

function onPointerMove(ev: PointerEvent) {
  if (!dragging) return
  const pt = svgPoint(ev)
  if (!pt) return
  dragging.moved = true
  if (dragging.kind === 'actor') {
    const a = actors.value[dragging.idx]
    if (a) { a.x = pt.x; a.y = pt.y }
  } else if (dragging.kind === 'camera') {
    camera.value = pt
  } else {
    light.value = pt
  }
}

function endDrag() {
  dragging = null
}

function rotateActor(idx: number) {
  const a = actors.value[idx]
  if (a) a.angle = (a.angle + 45) % 360
}

function applyToPrompt() {
  emit('insertPrompt', generatedSummary.value)
  emit('close')
}

function exportPng() {
  const svg = svgRef.value
  if (!svg) return
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const bg = clone.querySelector('.bpm-floor')
  if (bg) bg.setAttribute('fill', '#f8fafc')
  const serializer = new XMLSerializer()
  const svgBlob = new Blob([serializer.serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 760
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const a = document.createElement('a')
      a.href = canvas.toDataURL('image/png')
      a.download = `blocking-${props.sceneName || 'shot'}.png`
      a.click()
    }
    URL.revokeObjectURL(url)
  }
  img.src = url
}
</script>

<style scoped>
.bpm-overlay {
  position: fixed;
  inset: 0;
  z-index: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 9, 12, 0.72);
  backdrop-filter: blur(6px);
  padding: 20px;
}
.bpm-dialog {
  width: min(940px, 100%);
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg, 14px);
  border: 1px solid var(--border);
  background: var(--bg-0);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}
.bpm-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-1);
}
.bpm-title { margin: 0; font-size: 15px; font-weight: 700; color: var(--text-0); }
.bpm-sub { margin: 3px 0 0; font-size: 12px; color: var(--text-2); }
.bpm-body {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(240px, 1fr);
  gap: 16px;
  padding: 16px 18px;
  overflow-y: auto;
}
.bpm-stage-wrap {
  border-radius: 10px;
  border: 1px solid var(--border);
  overflow: hidden;
  background: var(--bg-1);
}
.bpm-svg { width: 100%; height: auto; display: block; user-select: none; touch-action: none; }
.bpm-floor { fill: var(--bg-1); }
.bpm-grid line { stroke: var(--border-subtle); stroke-width: 1; }
.bpm-compass { fill: var(--text-3); font-size: 11px; }
.bpm-axis { stroke: #f59e0b; stroke-width: 1.8; opacity: 0.75; }
.bpm-fov { fill: rgba(234, 88, 12, 0.14); stroke: rgba(234, 88, 12, 0.45); stroke-width: 1; }
.bpm-cam-ray { stroke: #ea580c; stroke-width: 1.2; opacity: 0.55; }
.bpm-light-ray { stroke: #facc15; stroke-width: 1.5; opacity: 0.7; }
.bpm-node { cursor: grab; }
.bpm-node:active { cursor: grabbing; }
.bpm-actor-circle.is-primary { fill: #3b82f6; stroke: #ffffff; stroke-width: 2; }
.bpm-actor-circle.is-secondary { fill: #10b981; stroke: #ffffff; stroke-width: 2; }
.bpm-facing { fill: #ffffff; opacity: 0.92; }
.bpm-actor-label { fill: #ffffff; font-size: 11px; font-weight: 700; pointer-events: none; }
.bpm-light-circle { fill: #eab308; stroke: #fef08a; stroke-width: 2; }
.bpm-emoji { fill: #1c1917; font-size: 15px; pointer-events: none; }
.bpm-cam-box { fill: #ea580c; stroke: #ffffff; stroke-width: 1.8; }
.bpm-cam-text { fill: #ffffff; font-size: 10.5px; font-weight: 700; pointer-events: none; }
.bpm-node-sub { fill: var(--text-1); font-size: 11px; font-weight: 600; pointer-events: none; }

.bpm-controls { display: flex; flex-direction: column; gap: 12px; }
.bpm-ctrl-group { display: flex; flex-direction: column; gap: 6px; }
.bpm-lbl { font-size: 11.5px; font-weight: 650; color: var(--text-2); }
.bpm-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.bpm-pill {
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-1);
  font-size: 11.5px;
  cursor: pointer;
}
.bpm-pill.active {
  border-color: var(--accent-border);
  background: var(--accent-bg);
  color: var(--accent-text);
  font-weight: 650;
}
.bpm-output { font-size: 12px; line-height: 1.55; resize: none; }
.bpm-hint { font-size: 11px; color: var(--text-3); line-height: 1.45; }
.bpm-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-1);
}
@media (max-width: 780px) {
  .bpm-body { grid-template-columns: 1fr; }
}
</style>
