/**
 * Telegram Mini App 主题联动（2.7.56）。
 *
 * 两条腿：
 * 1. **深浅色**：把 WebApp.colorScheme 灌进既有的 `window.__dshNightMode` 通道并派发
 *    `dsh-night-mode` 事件——APK 早就用这套驱动「跟随系统」，TMA 直接复用，零侵入。
 * 2. **色板**：themeParams 的七色映射到本站 `--dsw-alias-*` 设计令牌（documentElement
 *    行内覆盖，优先级高于深浅色样式表），让卡片/按钮/品牌色跟随用户 Telegram 主题；
 *    同时 setHeaderColor/setBackgroundColor 把 Telegram 头部与画布染成同色。
 */
import { tg } from './sdk.js'

const THEME_TOKENS: Record<string, string[]> = {
  bg_color: ['--dsw-alias-bg-base'],
  text_color: ['--dsw-alias-label-primary'],
  hint_color: ['--dsw-alias-label-secondary', '--dsw-alias-label-caption'],
  link_color: ['--dsw-alias-brand-text', '--dsw-alias-brand-primary'],
  button_color: ['--dsw-alias-button-primary-fill', '--dsw-alias-button-primary-hover'],
  button_text_color: ['--dsw-alias-label-primary-foreground', '--dsw-alias-brand-primary-invert'],
  secondary_bg_color: ['--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-active'],
}

const hexForTelegramHeader = (color: string | undefined): string => {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) {
    return ''
  }
  return color.slice(1)
}

const applyOnce = () => {
  const app = tg()
  if (!app) {
    return
  }
  window.__dshNightMode = app.colorScheme === 'dark' ? 1 : 0
  window.dispatchEvent(new Event('dsh-night-mode'))
  const root = document.documentElement
  const params = app.themeParams ?? {}
  for (const [key, tokens] of Object.entries(THEME_TOKENS)) {
    const value = params[key as keyof typeof params]
    for (const token of tokens) {
      if (value) {
        root.style.setProperty(token, value)
      } else {
        root.style.removeProperty(token)
      }
    }
  }
  const bg = typeof params.bg_color === 'string' ? params.bg_color : ''
  const header = hexForTelegramHeader(
    typeof params.header_bg_color === 'string' && params.header_bg_color
      ? params.header_bg_color
      : bg,
  )
  if (header) {
    app.setHeaderColor(`#${header}`)
  }
  if (bg) {
    app.setBackgroundColor(bg)
  }
}

// window.__dshNightMode 的全局声明在 app/theme.ts（APK 通道），此处直接复用。

/** 订阅主题事件并立即应用一次；返回清理函数（非 TMA 为空操作） */
export const applyTelegramTheme = (): (() => void) => {
  const app = tg()
  if (!app) {
    return () => {}
  }
  applyOnce()
  const onTheme = () => applyOnce()
  app.onEvent('themeChanged', onTheme)
  app.onEvent('themeParamsChanged', onTheme)
  return () => {
    app.offEvent('themeChanged', onTheme)
    app.offEvent('themeParamsChanged', onTheme)
  }
}
