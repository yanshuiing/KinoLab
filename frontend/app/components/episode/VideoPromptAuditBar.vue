<template>
  <div class="vpa-root">
    <div class="vpa-strip">
      <button
        type="button"
        class="vpa-score-btn"
        :class="'is-' + overallStatus"
        @click="expanded = !expanded"
      >
        <ShieldCheck v-if="overallStatus === 'pass'" :size="12" />
        <TriangleAlert v-else :size="12" />
        <span>{{ result.totalCount >= 6 ? '六维自检' : '五维自检' }} {{ result.passCount }}/{{ result.totalCount }}</span>
        <span class="vpa-rate mono">{{ result.speechRate }}字/秒</span>
        <ChevronDown :size="12" :class="['vpa-chev', { 'is-open': expanded }]" />
      </button>

      <div class="vpa-lighting-group" role="group" aria-label="布光取向">
        <span class="vpa-lbl">布光</span>
        <button
          v-for="p in LIGHTING_PRESETS"
          :key="p.id"
          type="button"
          class="vpa-chip"
          :class="{ active: activePresetId === p.id }"
          :title="p.clause"
          @click="$emit('applyLighting', p.id)"
        >
          {{ p.label }}
        </button>
      </div>

      <button
        v-if="!result.hasNoSubtitleLine"
        type="button"
        class="vpa-fix-btn"
        @click="$emit('fixNoSubtitle')"
      >
        + 补零字幕
      </button>
    </div>

    <div v-if="expanded" class="vpa-panel">
      <div
        v-for="d in result.dimensions"
        :key="d.key"
        class="vpa-row"
        :class="'is-' + d.status"
      >
        <span class="vpa-dim-badge">{{ d.status === 'pass' ? '通过' : d.status === 'warn' ? '提醒' : '高危' }}</span>
        <strong class="vpa-dim-title">{{ d.title }}</strong>
        <span class="vpa-dim-msg">{{ d.messages.join(' ') }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import {
  LIGHTING_PRESETS,
  auditVideoPrompt,
  type LightingPreset,
  type StoryboardContinuityPeer,
} from '~/utils/video-prompt-lint'

const props = defineProps<{
  videoPrompt: string
  atmosphere: string
  duration: number
  currentShotId?: number | string | null
  currentShotNumber?: number | null
  currentSceneId?: number | null
  currentLocation?: string | null
  siblingShots?: StoryboardContinuityPeer[]
}>()

defineEmits<{
  fixNoSubtitle: []
  applyLighting: [presetId: LightingPreset['id']]
}>()

const expanded = ref(false)

const result = computed(() =>
  auditVideoPrompt(props.videoPrompt, props.duration, props.atmosphere, {
    currentShotId: props.currentShotId,
    currentShotNumber: props.currentShotNumber,
    currentSceneId: props.currentSceneId,
    currentLocation: props.currentLocation,
    siblingShots: props.siblingShots,
  })
)

const overallStatus = computed<'pass' | 'warn' | 'fail'>(() => {
  if (result.value.failCount > 0) return 'fail'
  if (result.value.warnCount > 0) return 'warn'
  return 'pass'
})

const activePresetId = computed(() => {
  const combined = props.videoPrompt || ''
  for (const p of LIGHTING_PRESETS) {
    if (combined.includes(p.clause)) return p.id
  }
  return ''
})
</script>

<style scoped>
.vpa-root {
  flex-shrink: 0;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-1);
}
.vpa-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding: 6px 10px;
}
.vpa-score-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-0);
  color: var(--text-1);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
}
.vpa-score-btn.is-pass {
  border-color: rgba(52, 211, 153, 0.35);
  background: rgba(52, 211, 153, 0.1);
  color: var(--ok, #34d399);
}
.vpa-score-btn.is-warn {
  border-color: var(--warn-border, rgba(245, 158, 11, 0.35));
  background: var(--warn-bg, rgba(245, 158, 11, 0.12));
  color: var(--warn-text, #f59e0b);
}
.vpa-score-btn.is-fail {
  border-color: rgba(248, 113, 113, 0.4);
  background: rgba(248, 113, 113, 0.12);
  color: var(--err, #f87171);
}
.vpa-rate {
  opacity: 0.85;
  font-size: 10.5px;
  padding-left: 4px;
  border-left: 1px solid currentColor;
}
.vpa-chev { transition: transform 0.15s ease; }
.vpa-chev.is-open { transform: rotate(180deg); }

.vpa-lighting-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex-wrap: wrap;
}
.vpa-lbl {
  font-size: 10.5px;
  color: var(--text-3);
  margin-right: 2px;
}
.vpa-chip {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--bg-0);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.14s ease;
}
.vpa-chip:hover { border-color: var(--accent-border); color: var(--text-0); }
.vpa-chip.active {
  border-color: var(--accent-border);
  background: var(--accent-bg);
  color: var(--accent-text);
  font-weight: 650;
}
.vpa-fix-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--warn-border, rgba(245, 158, 11, 0.4));
  background: var(--warn-bg, rgba(245, 158, 11, 0.12));
  color: var(--warn-text, #f59e0b);
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
}
.vpa-panel {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px 10px;
  border-top: 1px dashed var(--border-subtle);
}
.vpa-row {
  display: grid;
  grid-template-columns: 36px 68px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  font-size: 11.5px;
  line-height: 1.45;
  padding: 4px 6px;
  border-radius: 6px;
  background: var(--bg-0);
}
.vpa-dim-badge {
  display: inline-flex;
  justify-content: center;
  padding: 1px 4px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
}
.vpa-row.is-pass .vpa-dim-badge { background: rgba(52, 211, 153, 0.14); color: var(--ok, #34d399); }
.vpa-row.is-warn .vpa-dim-badge { background: rgba(245, 158, 11, 0.16); color: var(--warn-text, #f59e0b); }
.vpa-row.is-fail .vpa-dim-badge { background: rgba(248, 113, 113, 0.16); color: var(--err, #f87171); }
.vpa-dim-title { color: var(--text-0); font-weight: 650; }
.vpa-dim-msg { color: var(--text-2); }
</style>
