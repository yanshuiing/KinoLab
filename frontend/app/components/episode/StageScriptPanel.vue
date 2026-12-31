<template>
  <div class="content-panel script-wizard-panel">
    <!-- Step 1 Studio Header Bar -->
    <div class="wizard-step-bar">
      <div class="wizard-step-info">
        <span class="wizard-badge">STEP 01</span>
        <h2 class="wizard-step-title">{{ isZh ? '剧本创作工作台' : t('episode.stage.script') }}</h2>
        <span class="wizard-step-sep" aria-hidden="true" />
        <span class="wizard-step-desc">
          {{ isZh ? '左侧放小说原文，右侧生成标准分场剧本（含场次/人物/可视化动作/对白）' : t('episode.script.emptyDesc') }}
        </span>
      </div>
      <div class="wizard-step-actions">
        <button
          v-if="hasFormattedScript"
          type="button"
          class="btn btn-sm"
          @click="rawCollapsed = !rawCollapsed"
        >
          <Columns2 :size="13" />
          {{ rawCollapsed ? (isZh ? '双栏对照' : 'Split View') : (isZh ? '专注剧本' : 'Focus Script') }}
        </button>
        <button v-if="episodeId" type="button" class="btn btn-sm" @click="$emit('openSnapshots')">
          <History :size="13" />
          {{ isZh ? '历史快照' : 'Snapshots' }}
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="!hasFormattedScript"
          :title="!hasFormattedScript ? (isZh ? '请先完成 AI 改写或点击「直接使用原文」' : '') : ''"
          @click="$emit('nextStep')"
        >
          {{ isZh ? '下一步：角色与场景' : t('episode.prod.assets') }}
          <ArrowRight :size="14" />
        </button>
      </div>
    </div>

    <!-- Full-Bleed Dual Screenplay Studio -->
    <div class="script-dual-grid" :class="{ 'is-single': rawCollapsed && hasFormattedScript }">
      <!-- Left Card: Raw Story Material -->
      <section v-if="!rawCollapsed || !hasFormattedScript" class="card script-pane-card is-source">
        <header class="script-card-head">
          <div class="script-card-title-group">
            <span class="pane-icon-box is-warm">
              <FileText :size="14" />
            </span>
            <div class="pane-title-stack">
              <strong class="script-card-title">{{ t('episode.script.raw') }}</strong>
              <span class="pane-sub">{{ isZh ? '小说章节 · 故事梗概 · 灵感片段' : 'Raw Story Input' }}</span>
            </div>
          </div>
          <div class="script-card-head-right">
            <span v-if="rawLen" class="char-pill">{{ t('episode.script.charCount', { n: rawLen }) }}</span>
            <button
              v-if="!localRaw.trim() && isZh"
              type="button"
              class="btn btn-sm sample-fill-btn"
              @click="fillSampleStory"
            >
              <WandSparkles :size="12" />
              填入示例
            </button>
            <button type="button" class="btn btn-sm" :disabled="!localRaw.trim()" @click="$emit('saveRaw')">
              {{ t('common.save') }}
            </button>
          </div>
        </header>

        <div class="script-editor-body">
          <textarea
            class="script-pane-textarea"
            :value="localRaw"
            :placeholder="t('episode.script.rawPlaceholder')"
            @input="$emit('update:localRaw', ($event.target as HTMLTextAreaElement).value)"
          />
        </div>

        <footer class="script-card-foot">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!localRaw.trim() || running"
            @click="$emit('rewrite')"
          >
            <Loader2 v-if="running && runningType === 'script_rewriter'" :size="14" class="animate-spin" />
            <Sparkles v-else :size="14" />
            {{ hasFormattedScript ? t('episode.script.rewriteAgain') : t('episode.script.startRewrite') }}
          </button>
          <button
            type="button"
            class="btn"
            :disabled="!localRaw.trim() || running"
            @click="$emit('skipRewrite')"
          >
            {{ isZh ? '直接使用原文' : t('episode.script.skipRewrite') }}
            <ArrowRight :size="13" />
          </button>
          <span v-if="!localRaw.trim() && isZh" class="foot-inline-tip">
            先在上方粘贴文本即可点亮操作
          </span>
        </footer>
      </section>

      <!-- Right Card: Standard Formatted Screenplay -->
      <section class="card script-pane-card is-target">
        <header class="script-card-head">
          <div class="script-card-title-group">
            <span class="pane-icon-box is-accent">
              <Sparkles :size="14" />
            </span>
            <div class="pane-title-stack">
              <strong class="script-card-title">{{ isZh ? '标准分场剧本' : t('episode.script.rewrite') }}</strong>
              <span class="pane-sub">{{ isZh ? '场次头 · 人物清单 · 可视化动作 · 情绪对白' : 'Formatted Screenplay' }}</span>
            </div>
          </div>
          <div class="script-card-head-right">
            <!-- Reader / Editor Toggle -->
            <div v-if="hasFormattedScript" class="seg sp-mode-seg">
              <button type="button" class="seg-item" :class="{ active: viewMode === 'preview' }" @click="viewMode = 'preview'">
                <BookOpen :size="12" />
                <span>{{ isZh ? '排版预览' : 'Reader' }}</span>
              </button>
              <button type="button" class="seg-item" :class="{ active: viewMode === 'edit' }" @click="viewMode = 'edit'">
                <Code2 :size="12" />
                <span>{{ isZh ? '源码编辑' : 'Edit' }}</span>
              </button>
            </div>
            <button
              v-if="hasFormattedScript"
              type="button"
              class="btn btn-icon btn-sm"
              :title="isZh ? '复制剧本' : 'Copy'"
              @click="copyScript"
            >
              <Copy :size="13" />
            </button>
            <button
              v-if="hasFormattedScript"
              type="button"
              class="btn btn-icon btn-sm"
              :title="isZh ? '导出 Markdown' : 'Export .md'"
              @click="downloadScript"
            >
              <Download :size="13" />
            </button>
            <button
              v-if="!hasFormattedScript && !manualScriptMode"
              type="button"
              class="btn btn-sm"
              @click="manualScriptMode = true; viewMode = 'edit'"
            >
              <PenLine :size="12" />
              {{ isZh ? '直接手写' : 'Manual' }}
            </button>
            <button
              v-if="hasFormattedScript"
              type="button"
              class="btn btn-sm"
              @click="$emit('saveScript')"
            >
              {{ t('common.save') }}
            </button>
          </div>
        </header>

        <!-- AI Rewriting Loading State -->
        <div v-if="running && runningType === 'script_rewriter'" class="script-empty-guide is-running">
          <div class="running-pulse-ring">
            <Loader2 :size="26" class="animate-spin" />
          </div>
          <div class="guide-title">{{ agentStepLabel || t('episode.script.rewriting') }}</div>
          <p class="guide-desc">{{ isZh ? 'AI 正在拆分场次、整理出场人物并打磨可拍摄的动作与对白，请稍候…' : '' }}</p>
          <button type="button" class="btn btn-sm" @click="$emit('abort')">{{ t('common.cancel') }}</button>
        </div>

        <!-- Designed Screenplay Blueprint Showcase (Aligned to Real Format) -->
        <div v-else-if="!hasFormattedScript && !manualScriptMode" class="script-blueprint-stage">
          <div class="blueprint-hero">
            <div class="blueprint-hero-badge">
              <Sparkles :size="20" />
            </div>
            <h3 class="blueprint-hero-title">{{ isZh ? 'AI 改写为标准分场剧本' : t('episode.script.emptyTitle') }}</h3>
            <p class="blueprint-hero-desc">
              {{ isZh
                ? '输入小说章节或梗概后点击「开始改写」，AI 会自动划分场次、列出本场人物、去心理词并按对白接话逻辑排版（镜头语言留到第 3 步拆镜）。'
                : t('episode.script.emptyDesc') }}
            </p>
          </div>

          <div class="blueprint-flow">
            <span class="bp-step"><i class="bp-num">1</i>{{ isZh ? '输入原文' : 'Raw Story' }}</span>
            <ArrowRight :size="13" class="bp-arrow" />
            <span class="bp-step is-hi"><Sparkles :size="12" />{{ isZh ? '分场改写 + 对白自检' : 'AI Rewrite' }}</span>
            <ArrowRight :size="13" class="bp-arrow" />
            <span class="bp-step"><i class="bp-num">2</i>{{ isZh ? '提取资产与拆镜' : 'Assets & Shots' }}</span>
          </div>

          <div class="blueprint-paper">
            <div class="bp-paper-head">
              <span class="bp-scene-tag">{{ isZh ? '## S01 | 外景 · 咖啡馆屋檐 | 暴雨夜' : '## S01 | EXT. CAFE ALLEY | RAINY NIGHT' }}</span>
              <span class="bp-demo-badge">{{ isZh ? '真实输出格式' : 'OUTPUT FORMAT' }}</span>
            </div>
            <div class="bp-paper-meta">
              <span><strong>{{ isZh ? '人物：' : 'Cast: ' }}</strong>{{ isZh ? '林深、苏晚' : 'Lin Shen, Su Wan' }}</span>
            </div>
            <div class="bp-paper-lines">
              <p class="bp-action">{{ isZh ? '暴雨砸在透明雨伞上，霓虹灯牌在积水路面晃出碎光。林深站在屋檐下，拇指拨开停在十一点零五分的铜壳怀表。' : 'Rain hammers a clear umbrella as neon reflects on wet asphalt.' }}</p>
              <p class="bp-dialogue"><strong>{{ isZh ? '苏晚' : 'SU WAN' }}</strong><em>{{ isZh ? '（压低声音，递出火漆信封）' : '(low, handing over envelope)' }}</em>{{ isZh ? '三年前美术馆失火，监控里最后出现的人不是馆长。' : 'The last person on tape three years ago was not the curator.' }}</p>
              <p class="bp-dialogue"><strong>{{ isZh ? '林深' : 'LIN SHEN' }}</strong><em>{{ isZh ? '（没接信封，盯着火漆）' : '(eyeing the wax seal)' }}</em>{{ isZh ? '那你找我干什么？' : 'Then why bring this to me?' }}</p>
            </div>
          </div>

          <div class="blueprint-foot-cta">
            <span class="dim">{{ isZh ? '已在外部写好标准剧本？' : 'Already have a formatted script?' }}</span>
            <button type="button" class="btn btn-sm" @click="manualScriptMode = true; viewMode = 'edit'">
              <PenLine :size="12" />
              {{ isZh ? '切换为直接手写 / 粘贴剧本' : 'Write script directly' }}
            </button>
          </div>
        </div>

        <!-- Populated Screenplay: Stats + Jump Bar + Reader/Editor -->
        <template v-else>
          <!-- Compact Metrics & Scene Navigator Strip -->
          <div v-if="hasFormattedScript" class="sp-stats-bar">
            <div class="sp-metrics mono">
              <span class="sp-metric"><b>{{ parsed.totalScenes }}</b> {{ isZh ? '场' : 'sc' }}</span>
              <span class="sp-metric"><b>{{ parsed.totalDialogues }}</b> {{ isZh ? '句对白' : 'lines' }}</span>
              <span class="sp-metric"><b>{{ parsed.allCharacters.length }}</b> {{ isZh ? '角色' : 'cast' }}</span>
              <span class="sp-metric"><b>~{{ formatDuration(parsed.estimatedSeconds) }}</b></span>
              <span class="sp-metric dim">{{ scriptLen }} {{ isZh ? '字' : 'ch' }}</span>
            </div>

            <div v-if="parsed.isStructured && parsed.scenes.length > 1 && viewMode === 'preview'" class="sp-scene-nav">
              <button
                v-for="sc in parsed.scenes"
                :key="sc.id"
                type="button"
                class="sp-jump-pill mono"
                :title="`${sc.location} ${sc.time}`"
                @click="scrollToScene(sc.id)"
              >
                {{ sc.code }}
              </button>
            </div>
          </div>

          <!-- Format Self-Check Warning Banner -->
          <div v-if="parsed.warnings.length && hasFormattedScript" class="sp-warn-bar">
            <TriangleAlert :size="13" />
            <span>{{ parsed.warnings[0] }}</span>
            <button v-if="localRaw.trim()" type="button" class="sp-warn-link" @click="$emit('rewrite')">
              {{ isZh ? 'AI 重排格式 →' : 'Format with AI →' }}
            </button>
          </div>

          <!-- Mode 1: Cinema-Paper Formatted Reader -->
          <div v-if="viewMode === 'preview' && hasFormattedScript" ref="readerRef" class="sp-reader">
            <article
              v-for="sc in parsed.scenes"
              :id="`sp-${sc.id}`"
              :key="sc.id"
              class="sp-scene-card"
            >
              <header class="sp-scene-head">
                <span class="sp-scene-code mono">{{ sc.code }}</span>
                <span v-if="sc.setting" class="sp-scene-setting">{{ sc.setting }}</span>
                <strong class="sp-scene-loc">{{ sc.location }}</strong>
                <span v-if="sc.time" class="sp-scene-time">{{ sc.time }}</span>
                <span class="sp-scene-dur mono ml-auto">~{{ formatDuration(sc.estimatedSeconds) }}</span>
              </header>

              <div v-if="sc.cast.length" class="sp-cast-row">
                <span class="sp-cast-lbl">{{ isZh ? '人物' : 'CAST' }}</span>
                <span v-for="c in sc.cast" :key="c" class="sp-cast-chip">{{ c }}</span>
              </div>

              <div class="sp-blocks">
                <template v-for="(blk, bi) in sc.blocks" :key="bi">
                  <p v-if="blk.kind === 'action'" class="sp-action" @dblclick="viewMode = 'edit'">
                    {{ blk.text }}
                  </p>
                  <div v-else-if="blk.kind === 'vo'" class="sp-vo" @dblclick="viewMode = 'edit'">
                    <span class="sp-vo-tag">{{ isZh ? '旁白' : 'VO' }}</span>
                    <span>{{ blk.text }}</span>
                  </div>
                  <div v-else class="sp-dialogue" @dblclick="viewMode = 'edit'">
                    <div class="sp-dlg-head">
                      <span class="sp-speaker">{{ blk.speaker }}</span>
                      <span v-if="blk.cue" class="sp-cue">（{{ blk.cue }}）</span>
                    </div>
                    <p class="sp-dlg-text">{{ blk.text }}</p>
                  </div>
                </template>
              </div>
            </article>
          </div>

          <!-- Mode 2: Raw Editable Screenplay Textarea -->
          <div v-else class="script-editor-body">
            <textarea
              class="script-pane-textarea is-screenplay"
              :value="localScript"
              :placeholder="t('episode.script.scriptPlaceholder')"
              @input="$emit('update:localScript', ($event.target as HTMLTextAreaElement).value)"
              @blur="$emit('saveScript')"
            />
          </div>

          <footer class="script-card-foot is-right">
            <span class="foot-ready-hint">
              {{ viewMode === 'preview' ? (isZh ? '双击任意段落可切到源码编辑 · 确认后即可提取角色与场景' : '') : (isZh ? '失焦自动保存 · 切回「排版预览」可查看分场与时长统计' : '') }}
            </span>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!localScript.trim()"
              @click="$emit('nextStep')"
            >
              {{ isZh ? '保存并进入下一步：角色与场景' : t('episode.prod.assets') }}
              <ArrowRight :size="14" />
            </button>
          </footer>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowRight,
  BookOpen,
  Code2,
  Columns2,
  Copy,
  Download,
  FileText,
  History,
  Loader2,
  PenLine,
  Sparkles,
  TriangleAlert,
  WandSparkles,
} from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { formatDuration, parseScreenplay } from '~/utils/screenplay'

const props = defineProps<{
  scriptStep: number
  episodeId: number
  localRaw: string
  localScript: string
  rawContent: string
  scriptContent: string
  rawLen: number
  scriptLen: number
  running: boolean
  runningType: string | null
  agentStepLabel: string
}>()

const emit = defineEmits<{
  (e: 'update:localRaw', v: string): void
  (e: 'update:localScript', v: string): void
  (e: 'saveRaw'): void
  (e: 'saveScript'): void
  (e: 'skipRewrite'): void
  (e: 'rewrite'): void
  (e: 'abort'): void
  (e: 'openSnapshots'): void
  (e: 'nextStep'): void
}>()

const { t, locale } = useI18n()
const isZh = computed(() => String(locale.value || 'zh').startsWith('zh'))
const rawCollapsed = ref(false)
const manualScriptMode = ref(false)
const viewMode = ref<'preview' | 'edit'>('preview')
const readerRef = ref<HTMLElement | null>(null)

const hasFormattedScript = computed(() => Boolean(props.localScript?.trim() || props.scriptContent?.trim()))
const effectiveScript = computed(() => props.localScript || props.scriptContent || '')
const parsed = computed(() => parseScreenplay(effectiveScript.value))

// Auto-switch to preview when AI rewrite finishes producing a structured script
watch(() => props.running, (nowRun, prevRun) => {
  if (prevRun && !nowRun && parsed.value.isStructured) {
    viewMode.value = 'preview'
  }
})

function scrollToScene(sceneId: string) {
  const el = readerRef.value?.querySelector(`#sp-${sceneId}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function copyScript() {
  try {
    await navigator.clipboard.writeText(effectiveScript.value)
    toast.success(isZh.value ? '已复制剧本全文' : 'Script copied')
  } catch {
    toast.error(isZh.value ? '复制失败' : 'Copy failed')
  }
}

function downloadScript() {
  const blob = new Blob([effectiveScript.value], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `episode-${props.episodeId || 'script'}.md`
  a.click()
  URL.revokeObjectURL(url)
  toast.success(isZh.value ? '已导出 Markdown 剧本' : 'Exported Markdown')
}

function fillSampleStory() {
  const sample = `暴雨夜的旧城区霓虹闪烁。私家侦探林深站在“白噪音”咖啡馆屋檐下，手里捏着一枚停在十一点零五分的怀表。
一辆黑色轿车悄然停在积水路边，身穿米色风衣的苏晚撑着黑伞走下车，将一封印有暗金鸢尾花火漆的信封递到林深面前。
“三年前那场美术馆失火案，监控里最后出现的人根本不是馆长。”苏晚声音很轻，却带着不容置疑的冷静。
林深垂眸看着信封里露出的半张旧底片，瞳孔微缩——照片背影里的人，正戴着与他手中一模一样的怀表。`
  emit('update:localRaw', sample)
}
</script>
