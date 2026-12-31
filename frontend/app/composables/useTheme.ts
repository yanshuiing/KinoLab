import { computed, readonly, ref, watch, type ComputedRef } from 'vue'

export const THEME_STORAGE_KEY = 'huobao:gallery-theme'
export const ACCENT_STORAGE_KEY = 'kinolab:accent-preset'

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'
export type AccentPreset = 'amber' | 'jade' | 'slate'

export const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system']
export const ACCENT_PRESETS: AccentPreset[] = ['amber', 'jade', 'slate']

export function readStoredThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY)
    if (v && (THEME_MODES as string[]).includes(v)) return v as ThemeMode
  } catch { /* localStorage unavailable */ }
  return 'dark'
}

export function readStoredAccentPreset(): AccentPreset {
  try {
    const v = localStorage.getItem(ACCENT_STORAGE_KEY)
    if (v && (ACCENT_PRESETS as string[]).includes(v)) return v as AccentPreset
  } catch { /* localStorage unavailable */ }
  return 'amber'
}

export function persistThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch { /* ignore */ }
}

export function persistAccentPreset(preset: AccentPreset) {
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, preset)
  } catch { /* ignore */ }
}

const themeMode = ref<ThemeMode>(readStoredThemeMode())
const accentPreset = ref<AccentPreset>(readStoredAccentPreset())
const systemDark = ref(true)

export const resolvedTheme: ComputedRef<ResolvedTheme> = computed(() =>
  themeMode.value === 'system' ? (systemDark.value ? 'dark' : 'light') : themeMode.value,
)

function applyTheme() {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = resolvedTheme.value
  document.documentElement.dataset.accent = accentPreset.value
  document.documentElement.style.colorScheme = resolvedTheme.value
}

if (typeof window !== 'undefined') {
  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  systemDark.value = mql.matches
  applyTheme()
  mql.addEventListener('change', (e) => {
    systemDark.value = e.matches
    applyTheme()
  })
  watch([themeMode, accentPreset], applyTheme)
}

export function setThemeMode(mode: ThemeMode) {
  themeMode.value = mode
  persistThemeMode(mode)
}

export function setAccentPreset(preset: AccentPreset) {
  accentPreset.value = preset
  persistAccentPreset(preset)
}

export function cycleThemeMode() {
  const i = THEME_MODES.indexOf(themeMode.value)
  setThemeMode(THEME_MODES[(i + 1) % THEME_MODES.length]!)
}

export function useTheme() {
  return {
    themeMode: readonly(themeMode),
    accentPreset: readonly(accentPreset),
    resolvedTheme,
    setThemeMode,
    setAccentPreset,
    cycleThemeMode,
  }
}
