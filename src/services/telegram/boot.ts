/**
 * Telegram Mini App 启动装配（2.7.56）：main.tsx 里 `void initTelegram()`。
 * 非 TMA 环境（浏览器/PWA/APK）在第一步就返回，零副作用、零网络请求。
 */
import { isTelegramApp, loadTelegramSdk, tg } from './sdk.js'
import { applyTelegramTheme } from './theme.js'
import { setupTelegramBackButton } from './back.js'
import { setupTelegramCopilot } from './copilot.js'
import { startCloudSync } from './cloudSync.js'
import { startSecureKey } from './secureKey.js'

export const initTelegram = async (): Promise<void> => {
  if (!isTelegramApp()) {
    return
  }
  await loadTelegramSdk()
  const app = tg()
  if (!app) {
    // SDK 拉不下来（弱网/被拦）：按普通浏览器继续跑，功能自然降级
    return
  }
  app.ready()
  app.expand()
  applyTelegramTheme()
  setupTelegramBackButton()
  setupTelegramCopilot()
  startCloudSync()
  startSecureKey()
}
