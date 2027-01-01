import { useSyncExternalStore } from 'react'
import { buttonColor, type AppearanceOptions } from '../services/appearance.js'
import { useSettings, type ThemePreference } from '../services/settings.js'

export type Theme = 'light' | 'dark'

declare global {
  interface Window {
    /** APK 原生层注入的系统深浅色（1 暗色 / 0 亮色）；浏览器里不存在 */
    __dshNightMode?: number
  }
}

const query = window.matchMedia('(prefers-color-scheme: dark)')

/** 系统深浅色：APK 以原生注入为准（老版 WebView 的媒体查询不可靠），浏览器用媒体查询 */
const getOsTheme = (): Theme => {
  const flag = window.__dshNightMode
  if (flag === 0 || flag === 1) {
    return flag === 1 ? 'dark' : 'light'
  }
  return query.matches ? 'dark' : 'light'
}

const subscribeOsTheme = (listener: () => void) => {
  query.addEventListener('change', listener)
  window.addEventListener('dsh-night-mode', listener)
  return () => {
    query.removeEventListener('change', listener)
    window.removeEventListener('dsh-night-mode', listener)
  }
}

const resolveTheme = (preference: ThemePreference, osTheme: Theme): Theme =>
  preference === 'system' ? osTheme : preference

/** 当前实际生效的深浅色：手动选择优先，「跟随系统」时取系统设置 */
export const useTheme = (): Theme => {
  const preference = useSettings((state) => state.themePreference)
  const osTheme = useSyncExternalStore(subscribeOsTheme, getOsTheme)
  return resolveTheme(preference, osTheme)
}

const syncPageBackground = () => {
  const backgroundColor = getComputedStyle(document.body).backgroundColor
  document.documentElement.style.backgroundColor = backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', backgroundColor)
}

/** 同步页面主题、根画布背景和支持 theme-color 的浏览器栏。 */
const applyTheme = (theme: Theme) => {
  const body = document.body
  // 主题切换帧禁用过渡，使页面颜色同步更新
  body.classList.add('change-theme')
  body.classList.toggle('dark', theme === 'dark')
  body.classList.toggle('light', theme === 'light')
  if (theme === 'dark') {
    body.setAttribute('data-ds-dark-theme', 'dark')
  } else {
    body.removeAttribute('data-ds-dark-theme')
  }
  document.documentElement.style.colorScheme = theme
  // 首次背景色同步在样式表加载完成后执行，适配 WebKit 的 defer 脚本执行顺序。
  if (document.readyState === 'complete') {
    syncPageBackground()
  }
  setTimeout(() => {
    body.classList.remove('change-theme')
  }, 0)
}

let appliedTheme: Theme | null = null
let appliedOptions: AppearanceOptions | undefined

function applyOptions(root: HTMLElement, options: AppearanceOptions = {}) {
  root.dataset.motion = options.motion === false ? 'off' : 'auto'
  const { accent, opacity, blur, radius, fontSize, speed } = options
  const variables = {
    accent: accent && buttonColor(accent),
    opacity: opacity && String(opacity / 100),
    blur: blur !== undefined ? `${blur}px` : '',
    radius: radius !== undefined ? `${radius}px` : '',
    speed: speed && String(speed),
    font: fontSize && `${fontSize}px`,
  }
  for (const [key, value] of Object.entries(variables)) {
    root.style.setProperty(`--custom-${key}`, value || '')
    root.toggleAttribute(`data-custom-${key}`, !!value)
  }
}

const syncTheme = () => {
  const { themePreference, appearance, appearanceProfiles } = useSettings.getState()
  const theme = resolveTheme(themePreference, getOsTheme())
  const root = document.documentElement
  if (root.dataset.appearance !== appearance || appliedOptions !== appearanceProfiles[appearance]) {
    appliedOptions = appearanceProfiles[appearance]
    applyOptions(root, appliedOptions)
  }
  if (theme !== appliedTheme || root.dataset.appearance !== appearance) {
    root.dataset.appearance = appearance
    appliedTheme = theme
    applyTheme(theme)
  }
}

/** 首屏渲染前同步应用一次，之后随主题设置与系统深浅色变化更新 */
export const setupTheme = () => {
  syncTheme()
  if (document.readyState !== 'complete') {
    window.addEventListener('load', syncPageBackground, { once: true })
  }
  query.addEventListener('change', syncTheme)
  window.addEventListener('dsh-night-mode', syncTheme)
  useSettings.subscribe(syncTheme)
}
