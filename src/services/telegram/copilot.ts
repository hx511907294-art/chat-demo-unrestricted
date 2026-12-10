/**
 * MCP 执行器「前台副驾」模式（2.7.56，Telegram Mini App 适配）。
 *
 * 调研结论（docs §3.107）：Mini App 切后台即冻结 WebView（JS 定时器与网络栈挂起、
 * iOS 直接挂起 WebContent 进程），「浏览器常驻执行器」的前提不成立——Gemini/Grok
 * 的远程调用会在用户不在场时超时。与其假装常驻，不如把语义改成**前台副驾**：
 * 窗口可见时连接照常工作，隐藏即主动断开（避免僵尸半开连接），回到前台自动重连。
 * 事件源双保险：SDK 8.0 的 activated/deactivated + 标准 visibilitychange（老端兜底）。
 */
import { getBridgeConfig } from '../mcpBridge/store.js'
import { stopBridge, syncBridge } from '../mcpBridge/executor.js'
import { tg } from './sdk.js'

const onVisibility = () => {
  if (typeof document === 'undefined') {
    return
  }
  const config = getBridgeConfig()
  if (!config.enabled) {
    return
  }
  if (document.visibilityState === 'hidden') {
    stopBridge()
  } else {
    syncBridge()
  }
}

/** 接线；返回清理函数（非 TMA 空操作） */
export const setupTelegramCopilot = (): (() => void) => {
  const app = tg()
  if (!app) {
    return () => {}
  }
  const onActivated = () => {
    if (getBridgeConfig().enabled) {
      syncBridge()
    }
  }
  const onDeactivated = () => {
    if (getBridgeConfig().enabled) {
      stopBridge()
    }
  }
  app.onEvent('activated', onActivated)
  app.onEvent('deactivated', onDeactivated)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    app.offEvent('activated', onActivated)
    app.offEvent('deactivated', onDeactivated)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
