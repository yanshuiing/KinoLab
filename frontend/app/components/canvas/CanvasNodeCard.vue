<template>
  <div
    class="cn-node"
    :class="[
      `cn-type-${node.type}`,
      { selected, dragging, 'is-group': node.type === 'group', 'connect-target': isConnectTarget },
    ]"
    :style="nodeStyle"
    :data-node-id="node.id"
    @pointerdown.stop="onNodePointerDown"
    @contextmenu.prevent.stop="emit('contextmenu', $event, node)"
  >
    <!-- Group Header -->
    <template v-if="node.type === 'group'">
      <div class="cn-group-label" :style="{ color: accentColor }" @dblclick.stop="startRename">
        <span class="cn-group-dot" :style="{ background: accentColor }" />
        <input
          v-if="renaming"
          ref="renameInputRef"
          v-model="draftTitle"
          class="cn-rename-input"
          @pointerdown.stop
          @blur="commitRename"
          @keydown.enter.prevent="commitRename"
          @keydown.esc.prevent="cancelRename"
        />
        <span v-else>{{ node.title || '分组' }}</span>
      </div>
    </template>

    <!-- Standard Node Card -->
    <template v-else>
      <div class="cn-stripe" :style="{ background: accentColor }" />

      <div class="cn-head" @dblclick.stop="startRename">
        <span class="cn-badge" :style="{ color: accentColor, background: `color-mix(in srgb, ${accentColor} 14%, transparent)` }">
          <component :is="typeIcon" :size="12" :stroke-width="2.1" />
        </span>

        <input
          v-if="renaming"
          ref="renameInputRef"
          v-model="draftTitle"
          class="cn-rename-input"
          @pointerdown.stop
          @blur="commitRename"
          @keydown.enter.prevent="commitRename"
          @keydown.esc.prevent="cancelRename"
        />
        <span v-else class="cn-title truncate" :title="node.title" @click.stop="onTitleClick">
          {{ node.title || meta.label }}
        </span>

        <span v-if="statusPill" class="cn-status" :class="statusPill.cls">
          {{ statusPill.text }}
        </span>
      </div>

      <!-- Media Area -->
      <div v-if="showMedia" class="cn-media">
        <video
          v-if="videoSrc && (node.type === 'video' || (node.type === 'storyboard' && showInlineVideo))"
          :src="videoSrc"
          :poster="imageSrc || undefined"
          controls
          preload="metadata"
          class="cn-video"
          @pointerdown.stop
        />
        <img
          v-else-if="imageSrc"
          :src="imageSrc"
          :alt="node.title"
          class="cn-img"
          draggable="false"
          title="双击放大预览"
          @dblclick.stop="emit('preview-media', imageSrc, node.title)"
        />
        <div v-else class="cn-media-empty">
          <component :is="typeIcon" :size="20" :stroke-width="1.5" />
          <span>{{ emptyMediaText }}</span>
        </div>

        <button
          v-if="node.type === 'storyboard' && videoSrc"
          type="button"
          class="cn-media-toggle"
          :title="showInlineVideo ? '显示首帧' : '播放视频'"
          @pointerdown.stop
          @click.stop="showInlineVideo = !showInlineVideo"
        >
          <Play v-if="!showInlineVideo" :size="11" :stroke-width="2.4" />
          <ImageIcon v-else :size="11" :stroke-width="2.2" />
          <span>{{ showInlineVideo ? '首帧' : '视频' }}</span>
        </button>

        <span v-if="node.meta?.duration" class="cn-duration mono">
          {{ node.meta.duration }}s
        </span>
      </div>

      <!-- Audio Area -->
      <div v-if="node.type === 'audio'" class="cn-audio-body" @pointerdown.stop>
        <audio v-if="audioSrc" :src="audioSrc" controls preload="metadata" class="cn-audio" />
        <div v-else class="cn-audio-empty">
          <Music2 :size="16" :stroke-width="1.7" />
          <span>拖入或上传音频文件</span>
        </div>
      </div>

      <!-- Body Text / Meta -->
      <div v-if="node.content || metaChips.length" class="cn-body">
        <div v-if="metaChips.length" class="cn-chips">
          <span v-for="chip in metaChips" :key="chip" class="cn-chip">{{ chip }}</span>
        </div>
        <p v-if="node.content" class="cn-text" :class="textClampClass">
          {{ node.content }}
        </p>
      </div>

      <!-- Left Target Handle & Right Source Handle -->
      <button
        type="button"
        class="cn-port cn-port-in"
        title="拖至此连接输入"
        @pointerdown.stop="emit('port-down', $event, node, 'target')"
        @pointerup.stop="emit('port-up', $event, node, 'target')"
      />
      <button
        type="button"
        class="cn-port cn-port-out"
        title="拖拽连线到下游节点"
        @pointerdown.stop="emit('port-down', $event, node, 'source')"
        @pointerup.stop="emit('port-up', $event, node, 'source')"
      />

      <!-- Resize corner handle -->
      <div
        v-if="selected"
        class="cn-resize"
        title="调整大小"
        @pointerdown.stop="emit('resize-start', $event, node)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  Box,
  Clapperboard,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  MapPin,
  Music2,
  Play,
  Type,
  User,
} from 'lucide-vue-next'
import type { CanvasNode } from './types'
import { nodeTypeMeta, normalizeMedia } from './canvas-utils'

const props = defineProps<{
  node: CanvasNode
  selected: boolean
  dragging: boolean
  isConnectTarget: boolean
}>()

const emit = defineEmits<{
  (e: 'node-down', ev: PointerEvent, node: CanvasNode): void
  (e: 'port-down', ev: PointerEvent, node: CanvasNode, side: 'source' | 'target'): void
  (e: 'port-up', ev: PointerEvent, node: CanvasNode, side: 'source' | 'target'): void
  (e: 'resize-start', ev: PointerEvent, node: CanvasNode): void
  (e: 'contextmenu', ev: MouseEvent, node: CanvasNode): void
  (e: 'rename', nodeId: string, title: string): void
  (e: 'preview-media', url: string, title: string): void
}>()

const renaming = ref(false)
const draftTitle = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)
const showInlineVideo = ref(false)

const meta = computed(() => nodeTypeMeta(props.node.type))

const GROUP_COLORS: Record<string, string> = {
  amber: '#d98a2b',
  teal: '#3f9a90',
  slate: '#5d90dc',
  emerald: '#34a875',
}

const accentColor = computed(() => {
  if (props.node.color && GROUP_COLORS[props.node.color]) return GROUP_COLORS[props.node.color]
  if (props.node.color && props.node.color.startsWith('#')) return props.node.color
  return meta.value.color
})

const typeIcon = computed(() => {
  switch (props.node.type) {
    case 'script': return FileText
    case 'text': return Type
    case 'character': return User
    case 'scene': return MapPin
    case 'prop': return Box
    case 'storyboard': return Clapperboard
    case 'image': return ImageIcon
    case 'video': return Film
    case 'audio': return Music2
    default: return Layers
  }
})

const nodeStyle = computed(() => ({
  transform: `translate3d(${props.node.x}px, ${props.node.y}px, 0)`,
  width: `${props.node.width}px`,
  height: `${props.node.height}px`,
  zIndex: props.node.type === 'group' ? (props.node.zIndex ?? 0) : (props.selected ? 40 : (props.node.zIndex ?? 2)),
  borderColor: props.node.type === 'group' ? `color-mix(in srgb, ${accentColor.value} 38%, transparent)` : undefined,
  background: props.node.type === 'group' ? `color-mix(in srgb, ${accentColor.value} 5%, transparent)` : undefined,
}))

const imageSrc = computed(() => {
  if (props.node.type === 'video') return normalizeMedia(props.node.thumbnail)
  return normalizeMedia(props.node.thumbnail || props.node.meta?.imageUrl || (props.node.type === 'image' || props.node.type === 'character' || props.node.type === 'scene' || props.node.type === 'prop' ? props.node.mediaUrl : ''))
})

const videoSrc = computed(() => {
  if (props.node.type === 'video') return normalizeMedia(props.node.mediaUrl)
  if (props.node.type === 'storyboard') return normalizeMedia(props.node.meta?.videoUrl || (props.node.mediaUrl?.match(/\.(mp4|webm|mov)(\?|$)/i) ? props.node.mediaUrl : ''))
  return ''
})

const audioSrc = computed(() => {
  if (props.node.type === 'audio') return normalizeMedia(props.node.mediaUrl)
  return ''
})

const showMedia = computed(() => {
  if (['storyboard', 'image', 'video'].includes(props.node.type)) return true
  if (['character', 'scene', 'prop'].includes(props.node.type)) return Boolean(imageSrc.value)
  return false
})

const emptyMediaText = computed(() => {
  if (props.node.type === 'video') return '待合成 / 上传视频'
  if (props.node.type === 'storyboard') return '待生成分镜画面'
  return '拖入或上传图片'
})

const statusPill = computed(() => {
  const s = props.node.status
  if (!s) return null
  if (s === 'completed') return { text: '完成', cls: 'ok' }
  if (s === 'image_ready') return { text: '已出图', cls: 'info' }
  if (s === 'processing' || s === 'generating') return { text: '生成中', cls: 'run' }
  if (s === 'failed' || s === 'error') return { text: '失败', cls: 'err' }
  return null
})

const metaChips = computed(() => {
  const m = props.node.meta || {}
  const chips: string[] = []
  if (props.node.type === 'character' && m.role) chips.push(m.role)
  if (props.node.type === 'character' && m.hasVoice) chips.push('有音色')
  if (props.node.type === 'storyboard') {
    if (m.shotType) chips.push(m.shotType)
    if (m.angle) chips.push(m.angle)
    if (m.movement) chips.push(m.movement)
  }
  return chips.slice(0, 3)
})

const textClampClass = computed(() => {
  if (props.node.type === 'script') return 'clamp-10'
  if (props.node.type === 'text') return 'clamp-6'
  return 'clamp-2'
})

function onNodePointerDown(ev: PointerEvent) {
  emit('node-down', ev, props.node)
}

function onTitleClick() {
  if (props.selected) startRename()
}

function startRename() {
  draftTitle.value = props.node.title || ''
  renaming.value = true
  nextTick(() => {
    renameInputRef.value?.focus()
    renameInputRef.value?.select()
  })
}

function commitRename() {
  if (!renaming.value) return
  renaming.value = false
  const next = draftTitle.value.trim()
  if (next && next !== props.node.title) emit('rename', props.node.id, next)
}

function cancelRename() {
  renaming.value = false
}
</script>

<style scoped>
.cn-node {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--border-strong);
  background: var(--surface-raised);
  box-shadow: var(--shadow-sm);
  user-select: none;
  cursor: grab;
  transition: box-shadow 0.14s var(--ease-out), border-color 0.14s var(--ease-out);
  will-change: transform;
  contain: layout style;
}
.cn-node:hover {
  border-color: var(--text-3);
  box-shadow: var(--shadow-md);
}
.cn-node.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-glow), var(--shadow-lg);
}
.cn-node.connect-target {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-glow);
}
.cn-node.dragging {
  cursor: grabbing;
  transition: none;
  box-shadow: var(--shadow-xl);
}
.cn-node.is-group {
  border-style: dashed;
  border-width: 1.5px;
  border-radius: 16px;
  box-shadow: none;
  cursor: move;
}
.cn-node.is-group.selected {
  border-style: solid;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-glow);
}

.cn-group-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  width: fit-content;
}
.cn-group-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.cn-stripe {
  position: absolute;
  top: 10px;
  bottom: 10px;
  left: -1px;
  width: 2.5px;
  border-radius: 2px;
  opacity: 0.85;
}

.cn-head {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 10px 7px 12px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.cn-badge {
  width: 21px;
  height: 21px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.cn-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 640;
  color: var(--text-0);
  letter-spacing: -0.01em;
}
.cn-rename-input {
  flex: 1;
  min-width: 0;
  font-family: var(--font-body);
  font-size: 12.5px;
  font-weight: 620;
  color: var(--text-0);
  background: var(--bg-input);
  border: 1px solid var(--accent);
  border-radius: 5px;
  padding: 1px 6px;
  outline: none;
}

.cn-status {
  font-size: 10px;
  font-weight: 650;
  padding: 1px 6px;
  border-radius: 99px;
  flex-shrink: 0;
}
.cn-status.ok { background: var(--success-bg); color: var(--tag-success-text); }
.cn-status.info { background: var(--accent-bg); color: var(--accent-text); }
.cn-status.run { background: var(--warning-bg); color: var(--warning); animation: pulseStatus 1.5s ease-in-out infinite; }
@keyframes pulseStatus { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
.cn-status.err { background: var(--error-bg); color: var(--error); }

.cn-media {
  position: relative;
  flex: 1 1 auto;
  min-height: 76px;
  margin: 6px 8px 4px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  overflow: hidden;
  background: var(--media-surface);
  display: flex;
  align-items: center;
  justify-content: center;
}
.cn-img, .cn-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.cn-media-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  color: var(--text-3);
  font-size: 11px;
}
.cn-media-toggle {
  position: absolute;
  top: 6px;
  right: 6px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 99px;
  background: rgba(12, 12, 14, 0.72);
  color: #f3f1ec;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}
.cn-duration {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.68);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
}

.cn-audio-body {
  padding: 10px;
  flex: 1;
  display: flex;
  align-items: center;
}
.cn-audio { width: 100%; height: 34px; }
.cn-audio-empty {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--text-3);
  font-size: 11.5px;
}

.cn-body {
  padding: 5px 11px 9px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
}
.cn-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cn-chip {
  font-size: 10px;
  font-weight: 560;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-2);
  color: var(--text-2);
}
.cn-text {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
}
.clamp-2 { -webkit-line-clamp: 2; }
.clamp-6 { -webkit-line-clamp: 6; }
.clamp-10 { -webkit-line-clamp: 10; }

/* Connection ports */
.cn-port {
  position: absolute;
  top: 50%;
  width: 13px;
  height: 13px;
  margin-top: -6.5px;
  border-radius: 50%;
  border: 2px solid var(--surface-raised);
  background: var(--text-3);
  cursor: crosshair;
  opacity: 0;
  transition: opacity 0.14s, transform 0.14s, background 0.14s;
  z-index: 6;
}
.cn-port-in { left: -7px; }
.cn-port-out { right: -7px; }
.cn-node:hover .cn-port,
.cn-node.selected .cn-port,
.cn-node.connect-target .cn-port {
  opacity: 1;
}
.cn-port:hover {
  transform: scale(1.3);
  background: var(--accent);
}

.cn-resize {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
  border-right: 2px solid var(--text-3);
  border-bottom: 2px solid var(--text-3);
  border-bottom-right-radius: 4px;
  opacity: 0.7;
}
</style>
