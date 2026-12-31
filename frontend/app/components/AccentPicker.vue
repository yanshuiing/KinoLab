<template>
  <div class="accent-picker" role="group" aria-label="Theme accent">
    <button
      v-for="item in items"
      :key="item.value"
      type="button"
      class="accent-dot-btn"
      :class="{ active: accentPreset === item.value }"
      :title="item.label"
      :aria-label="item.label"
      @click="setAccentPreset(item.value)"
    >
      <span class="accent-dot" :style="{ background: item.color }" />
    </button>
  </div>
</template>

<script setup lang="ts">
import type { AccentPreset } from '~/composables/useTheme'

const { accentPreset, setAccentPreset } = useTheme()

const items: Array<{ value: AccentPreset; label: string; color: string }> = [
  { value: 'amber', label: '胶片琥珀 · Cine Amber', color: '#d9653b' },
  { value: 'jade', label: '龙影墨青 · Ink Jade', color: '#3f8f87' },
  { value: 'slate', label: '银幕冷蓝 · Film Slate', color: '#4c82d4' },
]
</script>

<style scoped>
.accent-picker {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 5px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--bg-1);
}
.accent-dot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1.5px solid transparent;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  transition: transform 0.16s var(--ease-out), border-color 0.16s var(--ease-out);
}
.accent-dot-btn:hover {
  transform: scale(1.1);
}
.accent-dot-btn.active {
  border-color: var(--text-0);
}
.accent-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  display: block;
}
</style>
