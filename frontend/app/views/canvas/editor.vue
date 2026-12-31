<template>
  <div class="ce-root">
    <!-- Minimal Full-Viewport Canvas Topbar -->
    <header class="ce-topbar">
      <div class="ce-left">
        <button type="button" class="ce-back" title="返回画布列表" @click="navigateTo('/canvas')">
          <ArrowLeft :size="14" :stroke-width="2.1" />
          <span>画布</span>
        </button>
        <span class="ce-vsep" />
        <input
          v-model="titleDraft"
          class="ce-title-input"
          placeholder="未命名画布"
          @blur="commitTitle"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
        />
        <button
          v-if="doc?.drama_id"
          type="button"
          class="ce-drama-chip"
          title="前往关联剧目"
          @click="navigateTo(`/drama/${doc.drama_id}`)"
        >
          <Clapperboard :size="12" />
          <span>剧目 #{{ doc.drama_id }}</span>
        </button>
      </div>

      <div class="ce-right">
        <button
          v-if="doc?.drama_id"
          type="button"
          class="btn btn-sm"
          :disabled="syncing"
          title="从绑定的剧目拉取最新角色/场景/道具/分镜（保留当前节点位置）"
          @click="syncFromDrama"
        >
          <RefreshCw :size="13" :class="{ 'animate-spin': syncing }" />
          <span>{{ syncing ? '同步中…' : '同步剧集' }}</span>
        </button>

        <div class="ce-hist">
          <button type="button" class="ce-icon-btn" title="撤销 (⌘Z)" @click="boardRef?.undo()">
            <Undo2 :size="14" />
          </button>
          <button type="button" class="ce-icon-btn" title="重做 (⌘⇧Z)" @click="boardRef?.redo()">
            <Redo2 :size="14" />
          </button>
        </div>

        <button type="button" class="ce-save-pill" :class="saveState" @click="saveNow">
          <span class="ce-save-dot" />
          <span>{{ saveLabel }}</span>
        </button>

        <AccentPicker />
        <ThemeToggle />
      </div>
    </header>

    <div v-if="loading" class="ce-loading">
      <div class="ce-spinner" />
      <span>正在加载无限画布…</span>
    </div>

    <div v-else-if="loadError" class="ce-loading">
      <p>{{ loadError }}</p>
      <button type="button" class="btn btn-primary" @click="navigateTo('/canvas')">返回画布列表</button>
    </div>

    <InfiniteCanvasBoard
      v-else
      ref="boardRef"
      v-model:nodes="nodes"
      v-model:edges="edges"
      v-model:viewport="viewport"
      v-model:settings="settings"
      :drama-assets="dramaAssets"
      :generating-node-id="generatingNodeId"
      @save-now="saveNow"
      @generate-image="handleGenerateImage"
      @open-episode="handleOpenEpisode"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Clapperboard, Redo2, RefreshCw, Undo2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import AccentPicker from '~/components/AccentPicker.vue'
import InfiniteCanvasBoard from '~/components/canvas/InfiniteCanvasBoard.vue'
import type { CanvasDoc, CanvasEdge, CanvasNode, CanvasSettings, CanvasViewport } from '~/components/canvas/types'
import { canvasAPI, characterAPI, dramaAPI, sceneAPI } from '~/composables/useApi'
import { toastError } from '~/composables/useToast'

definePageMeta({ layout: 'studio' })

const route = useRoute()
const canvasId = computed(() => Number(route.params.id))

const loading = ref(true)
const loadError = ref('')
const doc = ref<CanvasDoc | null>(null)
const titleDraft = ref('')
const nodes = ref<CanvasNode[]>([])
const edges = ref<CanvasEdge[]>([])
const viewport = ref<CanvasViewport>({ x: 80, y: 80, k: 0.9 })
const settings = ref<CanvasSettings>({ bgMode: 'dots', snapToGrid: false, showMinimap: true })
const dramaAssets = ref<{ characters: any[]; scenes: any[]; props: any[] } | null>(null)
const boardRef = ref<InstanceType<typeof InfiniteCanvasBoard> | null>(null)

const saveState = ref<'saved' | 'dirty' | 'saving' | 'error'>('saved')
const syncing = ref(false)
const generatingNodeId = ref<string | null>(null)
let hydrated = false
let saveTimer: ReturnType<typeof setTimeout> | null = null

const saveLabel = computed(() => {
  if (saveState.value === 'saving') return '保存中…'
  if (saveState.value === 'dirty') return '未保存'
  if (saveState.value === 'error') return '保存失败'
  return '已保存'
})

async function loadCanvas() {
  loading.value = true
  loadError.value = ''
  hydrated = false
  try {
    const res = await canvasAPI.get(canvasId.value)
    doc.value = res
    titleDraft.value = res.title || '未命名画布'
    nodes.value = Array.isArray(res.nodes) ? res.nodes : []
    edges.value = Array.isArray(res.edges) ? res.edges : []
    viewport.value = res.viewport || { x: 80, y: 80, k: 0.9 }
    settings.value = res.settings || { bgMode: 'dots', snapToGrid: false, showMinimap: true }
    saveState.value = 'saved'
    if (res.drama_id) {
      dramaAPI.get(res.drama_id).then((d: any) => {
        dramaAssets.value = {
          characters: d.characters || [],
          scenes: d.scenes || [],
          props: d.props || [],
        }
      }).catch(() => { /* optional */ })
    }
    requestAnimationFrame(() => { hydrated = true })
  } catch (e: any) {
    loadError.value = e?.message || '画布不存在或加载失败'
  } finally {
    loading.value = false
  }
}

function scheduleSave() {
  if (!hydrated) return
  saveState.value = 'dirty'
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { saveNow() }, 900)
}

async function saveNow() {
  if (!doc.value) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  saveState.value = 'saving'
  try {
    await canvasAPI.update(doc.value.id, {
      title: titleDraft.value.trim() || doc.value.title,
      viewport: viewport.value,
      settings: settings.value,
      nodes: nodes.value,
      edges: edges.value,
    })
    saveState.value = 'saved'
  } catch (err: any) {
    saveState.value = 'error'
    toastError(err?.message || '画布保存失败，请点击右上角重试')
  }
}

function commitTitle() {
  if (!doc.value) return
  const next = titleDraft.value.trim()
  if (!next) {
    titleDraft.value = doc.value.title
    return
  }
  if (next !== doc.value.title) {
    doc.value.title = next
    saveNow()
  }
}

async function syncFromDrama() {
  if (!doc.value?.drama_id) return
  syncing.value = true
  try {
    await saveNow()
    const res = await canvasAPI.syncDrama(doc.value.id)
    hydrated = false
    nodes.value = res.nodes || []
    edges.value = res.edges || []
    requestAnimationFrame(() => { hydrated = true })
    const added = res.sync_summary?.added_nodes || 0
    const updated = res.sync_summary?.updated_nodes || 0
    toast.success(`同步完成：新增 ${added} 个节点，更新 ${updated} 个节点`)
  } catch (e) {
    toastError(e)
  } finally {
    syncing.value = false
  }
}

async function handleGenerateImage(node: CanvasNode) {
  if (!doc.value?.drama_id || !node.entityId) return
  const epId = doc.value.episode_id || node.meta?.episodeId
  if (!epId) {
    toast.info('请先前往分集工作台触发首次生成（当前画布未绑定具体分集）')
    return
  }
  generatingNodeId.value = node.id
  try {
    if (node.entityType === 'character') {
      await characterAPI.generateImage(node.entityId, epId)
      toast.success(`已提交「${node.title}」生图任务，完成后点击顶部「同步剧集」刷新`)
    } else if (node.entityType === 'scene') {
      await sceneAPI.generateImage(node.entityId, epId)
      toast.success(`已提交「${node.title}」生图任务，完成后点击顶部「同步剧集」刷新`)
    }
  } catch (e) {
    toastError(e)
  } finally {
    generatingNodeId.value = null
  }
}

function handleOpenEpisode(node: CanvasNode) {
  if (!doc.value?.drama_id) return
  const epNum = node.meta?.episodeNumber || 1
  navigateTo(`/drama/${doc.value.drama_id}/episode/${epNum}`)
}

watch([nodes, edges, viewport, settings], scheduleSave)
watch(canvasId, () => { loadCanvas() })

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (saveState.value === 'dirty' || saveState.value === 'saving') {
    e.preventDefault()
    e.returnValue = ''
  }
}

onMounted(() => {
  loadCanvas()
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
    if (saveState.value === 'dirty' && doc.value) {
      void canvasAPI.update(doc.value.id, {
        title: titleDraft.value.trim() || doc.value.title,
        viewport: viewport.value,
        settings: settings.value,
        nodes: nodes.value,
        edges: edges.value,
      }).catch(() => { /* best effort flush */ })
    }
  }
})
</script>

<style scoped>
.ce-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-base);
}
.ce-topbar {
  height: 50px;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--border);
  background: var(--header-bg);
  backdrop-filter: blur(14px);
  flex-shrink: 0;
  z-index: 60;
}
.ce-left, .ce-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.ce-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-1);
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
}
.ce-back:hover { background: var(--bg-hover); color: var(--text-0); }
.ce-vsep { width: 1px; height: 18px; background: var(--border); }
.ce-title-input {
  width: min(260px, 28vw);
  height: 30px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-0);
  font-family: var(--font-body);
  font-size: 13.5px;
  font-weight: 660;
  outline: none;
}
.ce-title-input:hover { background: var(--bg-hover); }
.ce-title-input:focus { background: var(--bg-input); border-color: var(--accent); }

.ce-drama-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border-radius: 99px;
  border: 1px solid var(--accent-border);
  background: var(--accent-bg);
  color: var(--accent-text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.ce-hist {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-1);
}
.ce-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}
.ce-icon-btn:hover { background: var(--bg-hover); color: var(--text-0); }

.ce-save-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 99px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 560;
  cursor: pointer;
}
.ce-save-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--success); }
.ce-save-pill.dirty .ce-save-dot { background: var(--warning); }
.ce-save-pill.saving .ce-save-dot { background: var(--accent); }
.ce-save-pill.error .ce-save-dot { background: var(--error); }

.ce-loading {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-2);
  font-size: 13px;
}
.ce-spinner {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2.5px solid var(--border-strong);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
</style>
