<template>
  <div class="shell">
    <header class="topbar">
      <div class="topbar-left">
        <button class="brand" @click="navigateTo('/')">
          <div class="brand-mark">
            <img v-if="showBrandImage" :src="brandLogo" alt="KinoLab" class="brand-logo" @error="showBrandImage = false" />
            <span v-else class="brand-fallback">K</span>
          </div>
          <div class="brand-copy">
            <span class="brand-name">KinoLab</span>
            <span class="brand-sub">FILM LAB</span>
          </div>
        </button>
      </div>

      <nav class="topbar-nav">
        <NuxtLink
          to="/"
          class="nav-link"
          :class="{ active: route.path === '/' || route.path.startsWith('/drama') }"
        >
          <LayoutGrid :size="14" :stroke-width="1.9" />
          <span>{{ t('layout.nav.projects') }}</span>
        </NuxtLink>
        <NuxtLink
          to="/canvas"
          class="nav-link"
          :class="{ active: route.path.startsWith('/canvas') }"
        >
          <Workflow :size="14" :stroke-width="1.9" />
          <span>{{ t('layout.nav.canvas') }}</span>
        </NuxtLink>
        <NuxtLink
          to="/settings"
          class="nav-link"
          :class="{ active: route.path === '/settings' }"
        >
          <Settings :size="14" :stroke-width="1.9" />
          <span>{{ t('layout.nav.settings') }}</span>
          <span v-if="missingConfigLabels.length" class="nav-dot" />
        </NuxtLink>
      </nav>

      <div class="topbar-right">
        <AccentPicker />
        <ThemeToggle />
        <LocaleSwitcher />
        <a
          class="github-link"
          href="https://github.com/yanshuiing/KinoLab"
          target="_blank"
          rel="noopener"
          aria-label="GitHub"
          title="GitHub"
        >
          <Github :size="15" :stroke-width="1.8" />
        </a>
      </div>
    </header>

    <div v-if="missingConfigLabels.length && route.path !== '/settings' && !route.path.startsWith('/canvas')" class="config-banner">
      <TriangleAlert :size="14" :stroke-width="1.9" />
      <span>{{ t('layout.banner.missing', { types: missingConfigLabels.join(t('common.listJoin')) }) }}</span>
      <NuxtLink to="/settings" class="config-banner-link">{{ t('layout.banner.goSettings') }} →</NuxtLink>
    </div>

    <main class="content">
      <slot />
    </main>
  </div>
</template>

<script setup>
import { LayoutGrid, Workflow, Settings, TriangleAlert, Github } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { aiConfigAPI } from '~/composables/useApi'
import AccentPicker from '~/components/AccentPicker.vue'
import brandLogo from '~/assets/brand-logo.png'

const { t, locale } = useI18n()
const route = useRoute()
const showBrandImage = ref(true)

const SERVICE_TYPE_LABELS = computed(() => ({
  text: t('common.serviceType.text'),
  image: t('common.serviceType.image'),
  video: t('common.serviceType.video'),
}))
const missingConfigLabels = ref([])

async function checkAiConfigs() {
  try {
    const configs = await aiConfigAPI.list()
    const labels = SERVICE_TYPE_LABELS.value
    missingConfigLabels.value = Object.entries(labels)
      .filter(([type]) => !configs.some(c => c.service_type === type && c.is_active))
      .map(([, label]) => label)
  } catch { /* ignore */ }
}

onMounted(checkAiConfigs)
watch(() => route.path, checkAiConfigs)
watch(locale, checkAiConfigs)
</script>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-base);
}

.topbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  height: 54px;
  padding: 0 22px;
  background: var(--header-bg);
  backdrop-filter: blur(24px) saturate(165%);
  -webkit-backdrop-filter: blur(24px) saturate(165%);
  border-bottom: 1px solid var(--border);
  box-shadow: inset 0 -1px 0 var(--border-subtle);
  flex-shrink: 0;
  z-index: 20;
}

.topbar-left { display: flex; align-items: center; }

.brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 4px 10px 4px 4px;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
  transition: background 0.14s var(--ease-out);
}
.brand:hover { background: var(--bg-hover); }
.brand-mark {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.brand-logo { width: 20px; height: 20px; object-fit: contain; display: block; }
.brand-fallback { font-size: 13px; font-weight: 800; color: var(--accent); }
.brand-copy { display: flex; align-items: baseline; gap: 6px; }
.brand-name { font-size: 14.5px; font-weight: 720; letter-spacing: -0.025em; color: var(--text-0); }
.brand-sub {
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--accent-text);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--accent-bg);
  border: 1px solid var(--accent-border);
}

.topbar-nav {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  box-shadow: var(--inset-highlight);
}

.nav-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 13px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 540;
  color: var(--text-2);
  text-decoration: none;
  transition: color 0.14s var(--ease-out), background 0.14s var(--ease-out);
}
.nav-link:hover { color: var(--text-0); }
.nav-link.active {
  background: var(--seg-active-bg);
  color: var(--text-0);
  font-weight: 650;
  box-shadow: var(--inset-highlight), var(--shadow-xs);
  border: 1px solid var(--border-hover);
}
.nav-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning);
}

.topbar-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.github-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--button-radius);
  color: var(--text-2);
  transition: all 0.14s var(--ease-out);
}
.github-link:hover { color: var(--text-0); background: var(--bg-hover); }

.config-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 22px;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--warn-text);
  background: var(--warn-bg);
  border-bottom: 1px solid var(--warn-border);
}
.config-banner-link {
  margin-left: auto;
  font-weight: 600;
  color: var(--warn-link);
  text-decoration: none;
}
.config-banner-link:hover { text-decoration: underline; }

.content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

@media (max-width: 720px) {
  .topbar { padding: 0 12px; }
  .brand-copy { display: none; }
  .nav-link { padding: 0 10px; font-size: 12px; }
}
</style>
