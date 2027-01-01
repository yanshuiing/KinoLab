<template>
  <div class="cv-hub">
    <div class="cv-hub-inner">
      <header class="cv-hero">
        <div class="cv-hero-copy">
          <h1 class="cv-title">无限画布</h1>
          <p class="cv-sub">在一张自由画布中串联剧本、角色、场景、道具、分镜与成片视频</p>
        </div>
        <div class="cv-hero-actions">
          <button type="button" class="btn btn-lg" @click="openFromDrama">
            <Clapperboard :size="15" :stroke-width="1.9" />
            <span>从剧目生成</span>
          </button>
          <button type="button" class="btn btn-primary btn-lg" @click="createBlank">
            <Plus :size="16" :stroke-width="2.2" />
            <span>新建画布</span>
          </button>
        </div>
      </header>

      <div class="cv-toolbar">
        <label class="cv-search">
          <Search :size="14" />
          <input v-model.trim="searchQuery" placeholder="搜索画布名称…" />
        </label>
        <div class="seg">
          <button type="button" class="seg-item" :class="{ active: scopeFilter === 'all' }" @click="scopeFilter = 'all'">全部 ({{ canvases.length }})</button>
          <button type="button" class="seg-item" :class="{ active: scopeFilter === 'drama' }" @click="scopeFilter = 'drama'">剧目画布</button>
          <button type="button" class="seg-item" :class="{ active: scopeFilter === 'free' }" @click="scopeFilter = 'free'">自由画布</button>
        </div>
      </div>

      <div v-if="loading" class="cv-grid">
        <div v-for="i in 6" :key="i" class="cv-skel">
          <div class="cv-skel-cover" />
          <div class="cv-skel-body">
            <div class="cv-skel-line w-60" />
            <div class="cv-skel-line w-40" />
          </div>
        </div>
      </div>

      <div v-else-if="filteredCanvases.length" class="cv-grid">
        <article
          v-for="item in filteredCanvases"
          :key="item.id"
          class="cv-card"
          role="button"
          tabindex="0"
          @click="navigateTo(`/canvas/${item.id}`)"
          @keydown.enter="navigateTo(`/canvas/${item.id}`)"
        >
          <div class="cv-cover">
            <img v-if="item.thumbnail" :src="normalizeMedia(item.thumbnail)" :alt="item.title" class="cv-cover-img" loading="lazy" />
            <div v-else class="cv-cover-grid">
              <Workflow :size="28" :stroke-width="1.4" />
            </div>
            <span v-if="item.drama_id" class="cv-chip">已绑定剧目</span>
            <button type="button" class="cv-del-btn" title="删除画布" @click.stop="toDelete = item">
              <Trash2 :size="13" />
            </button>
          </div>
          <div class="cv-caption">
            <div class="cv-caption-top">
              <h2 class="cv-name truncate">{{ item.title }}</h2>
              <span class="cv-time">{{ fmtDate(item.updated_at) }}</span>
            </div>
            <div class="cv-meta mono">
              <span>{{ item.node_count || 0 }} 节点</span>
              <span>·</span>
              <span>{{ item.edge_count || 0 }} 连线</span>
            </div>
          </div>
        </article>
      </div>

      <div v-else class="cv-empty">
        <div class="cv-empty-orb">
          <Workflow :size="26" :stroke-width="1.6" />
        </div>
        <p class="cv-empty-title">还没有无限画布</p>
        <p class="cv-empty-desc">新建一张空白画布自由编排节点，或直接从现有剧目一键生成完整「剧本 → 资产 → 分镜 → 成片」工作流画布。</p>
        <div class="cv-empty-actions">
          <button type="button" class="btn btn-lg" @click="openFromDrama">
            <Clapperboard :size="15" />
            <span>从剧目生成</span>
          </button>
          <button type="button" class="btn btn-primary btn-lg" @click="createBlank">
            <Plus :size="16" />
            <span>新建空白画布</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Pick Drama Modal -->
    <div v-if="showDramaPicker" class="overlay" @click.self="showDramaPicker = false">
      <div class="dialog" style="width: min(560px, 100%)">
        <div class="dialog-head">
          <h2 class="dialog-title">从剧目一键生成无限画布</h2>
        </div>
        <div class="dialog-body">
          <p class="dim" style="font-size: 12.5px; margin-bottom: 14px">
            会自动把剧本、角色、场景、道具、分镜与成片排布成从左到右的连线工作流，且支持后续一键同步更新。
          </p>
          <div v-if="dramas.length" class="cv-drama-list">
            <button
              v-for="d in dramas"
              :key="d.id"
              type="button"
              class="cv-drama-item"
              :disabled="generatingFromDrama === d.id"
              @click="generateFromDrama(d)"
            >
              <div class="cv-drama-thumb">
                <img v-if="dramaThumb(d)" :src="dramaThumb(d)" :alt="d.title" />
                <Clapperboard v-else :size="16" />
              </div>
              <div class="cv-drama-info">
                <strong class="truncate">{{ d.title }}</strong>
                <span class="mono">{{ d.episodes?.length || 0 }} 集 · {{ d.characters?.length || 0 }} 角色 · {{ d.scenes?.length || 0 }} 场景</span>
              </div>
              <span class="cv-drama-go">{{ generatingFromDrama === d.id ? '生成中…' : '打开 →' }}</span>
            </button>
          </div>
          <p v-else class="dim">暂无剧目，请先在项目库创建剧目。</p>
        </div>
        <div class="dialog-foot">
          <button type="button" class="btn btn-ghost" @click="showDramaPicker = false">关闭</button>
        </div>
      </div>
    </div>

    <ConfirmDialog
      :open="!!toDelete"
      title="删除画布"
      :message="`确认删除画布「${toDelete?.title || ''}」？不会删除绑定的剧目、分镜或素材文件。`"
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="toDelete = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Clapperboard, Plus, Search, Trash2, Workflow } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { canvasAPI, dramaAPI } from '~/composables/useApi'
import { toastError } from '~/composables/useToast'
import { normalizeMedia } from '~/components/canvas/canvas-utils'

const loading = ref(true)
const canvases = ref<any[]>([])
const searchQuery = ref('')
const scopeFilter = ref<'all' | 'drama' | 'free'>('all')
const filteredCanvases = computed(() => {
  const q = searchQuery.value.toLowerCase()
  return canvases.value.filter((c) => {
    if (scopeFilter.value === 'drama' && !c.drama_id) return false
    if (scopeFilter.value === 'free' && c.drama_id) return false
    if (q && !String(c.title || '').toLowerCase().includes(q)) return false
    return true
  })
})
const dramas = ref<any[]>([])
const showDramaPicker = ref(false)
const generatingFromDrama = ref<number | null>(null)
const toDelete = ref<any | null>(null)
const deleting = ref(false)

async function load() {
  loading.value = true
  try {
    canvases.value = await canvasAPI.list()
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}

async function createBlank() {
  try {
    const c = await canvasAPI.create({
      title: `未命名画布 ${canvases.value.length + 1}`,
      nodes: [
        {
          id: 'welcome-text',
          type: 'text',
          title: '创作灵感',
          x: 160,
          y: 180,
          width: 300,
          height: 170,
          zIndex: 2,
          content: '在此写下故事构想、镜头风格或台词。\n\n• 从右侧圆点拖拽连线到分镜或图片节点\n• 直接把本地图片/视频/音频拖进画布\n• 滚轮缩放，空格+拖拽平移画布',
        },
        {
          id: 'welcome-sb',
          type: 'storyboard',
          title: '#01 开场镜头',
          x: 560,
          y: 150,
          width: 300,
          height: 228,
          zIndex: 2,
          content: '中景推镜，雨夜霓虹街角，人物撑伞走入画面。',
          meta: { shotType: '中景', movement: '推镜', duration: 4 },
        },
      ],
      edges: [
        { id: 'e-welcome', source: 'welcome-text', target: 'welcome-sb', kind: 'prompt', label: '提示词' },
      ],
      viewport: { x: 80, y: 40, k: 0.95 },
    })
    if (c?.id) navigateTo(`/canvas/${c.id}`)
  } catch (e) {
    toastError(e)
  }
}

async function openFromDrama() {
  showDramaPicker.value = true
  try {
    const res = await dramaAPI.list()
    dramas.value = res.items || []
  } catch (e) {
    toastError(e)
  }
}

function dramaThumb(d: any) {
  return normalizeMedia(d.thumbnail || d.scenes?.[0]?.image_url || d.characters?.[0]?.image_url)
}

async function generateFromDrama(d: any) {
  generatingFromDrama.value = d.id
  try {
    const c = await canvasAPI.fromDrama(d.id, { reuse_existing: true })
    showDramaPicker.value = false
    if (c?.id) navigateTo(`/canvas/${c.id}`)
  } catch (e) {
    toastError(e)
  } finally {
    generatingFromDrama.value = null
  }
}

async function confirmDelete() {
  if (!toDelete.value) return
  deleting.value = true
  try {
    await canvasAPI.del(toDelete.value.id)
    toast.success('已删除画布')
    toDelete.value = null
    load()
  } catch (e) {
    toastError(e)
  } finally {
    deleting.value = false
  }
}

function fmtDate(s?: string) {
  if (!s) return ''
  const d = new Date(s)
  const diff = Date.now() - d.getTime()
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

onMounted(load)
</script>

<style scoped>
.cv-hub {
  height: 100%;
  overflow-y: auto;
  padding: 28px 28px 56px;
}
.cv-hub-inner {
  max-width: 1380px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.cv-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}
.cv-hero-copy { display: flex; flex-direction: column; gap: 5px; }
.cv-title { font-size: 24px; font-weight: 720; letter-spacing: -0.025em; color: var(--text-0); }
.cv-sub { font-size: 13.5px; color: var(--text-2); }
.cv-hero-actions { display: flex; align-items: center; gap: 10px; }

.cv-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.cv-search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 240px;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-0);
  color: var(--text-3);
}
.cv-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); }
.cv-search input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-0);
  font-size: 13px;
}
.cv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 18px;
}
.cv-card {
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--surface-raised);
  box-shadow: var(--inset-highlight), var(--shadow-card);
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.24s var(--ease-out), border-color 0.24s var(--ease-out), box-shadow 0.24s var(--ease-out);
}
.cv-card:hover {
  transform: translateY(-3px);
  border-color: var(--accent-border);
  box-shadow: var(--inset-highlight), 0 14px 34px rgba(0, 0, 0, 0.26), 0 0 0 1px var(--accent-border);
}
.cv-cover {
  position: relative;
  aspect-ratio: 16 / 9;
  background: var(--bg-1);
  background-image: radial-gradient(circle, var(--canvas-dot) 1.2px, transparent 1.2px);
  background-size: 18px 18px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cv-cover-img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cv-cover-grid { color: var(--text-3); opacity: 0.7; }
.cv-chip {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 2px 9px;
  border-radius: 99px;
  background: rgba(12, 12, 14, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #f3f1ec;
  font-size: 10.5px;
  font-weight: 600;
  backdrop-filter: blur(8px);
}
.cv-del-btn {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(12, 12, 14, 0.72);
  color: #f3f1ec;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, background 0.15s;
}
.cv-card:hover .cv-del-btn { opacity: 1; }
.cv-del-btn:hover { background: var(--error); border-color: var(--error); }

.cv-caption { padding: 12px 14px 13px; display: flex; flex-direction: column; gap: 5px; }
.cv-caption-top { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.cv-name { font-size: 14.5px; font-weight: 650; color: var(--text-0); }
.cv-time { font-size: 11px; color: var(--text-3); white-space: nowrap; }
.cv-meta { display: flex; gap: 6px; font-size: 11.5px; color: var(--text-2); }

.cv-empty {
  min-height: 360px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border-radius: var(--radius-xl);
  border: 1px dashed var(--border-strong);
  background: var(--surface-raised);
  text-align: center;
  padding: 32px;
}
.cv-empty-orb {
  width: 56px;
  height: 56px;
  border-radius: 15px;
  background: var(--accent-bg);
  border: 1px solid var(--accent-border);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}
.cv-empty-title { font-size: 16.5px; font-weight: 680; color: var(--text-0); }
.cv-empty-desc { font-size: 13px; color: var(--text-2); max-width: 420px; line-height: 1.6; }
.cv-empty-actions { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; justify-content: center; }

.cv-skel { border-radius: var(--radius-lg); border: 1px solid var(--border); background: var(--surface-raised); overflow: hidden; }
.cv-skel-cover { aspect-ratio: 16 / 9; background: var(--bg-2); }
.cv-skel-body { padding: 13px; display: grid; gap: 8px; }
.cv-skel-line { height: 11px; border-radius: 6px; background: var(--bg-2); }
.cv-skel-line.w-60 { width: 60%; }
.cv-skel-line.w-40 { width: 40%; }

.cv-drama-list { display: flex; flex-direction: column; gap: 8px; }
.cv-drama-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-0);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s, background 0.14s;
}
.cv-drama-item:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-bg); }
.cv-drama-thumb {
  width: 56px;
  height: 36px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-2);
  color: var(--text-3);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.cv-drama-thumb img { width: 100%; height: 100%; object-fit: cover; }
.cv-drama-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cv-drama-info strong { font-size: 13.5px; font-weight: 650; }
.cv-drama-info span { font-size: 11px; color: var(--text-2); }
.cv-drama-go { font-size: 12px; font-weight: 620; color: var(--accent-text); flex-shrink: 0; }
</style>
