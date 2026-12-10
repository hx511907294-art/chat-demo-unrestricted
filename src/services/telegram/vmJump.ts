/**
 * VM 外部浏览器跳转（2.7.56，Telegram Mini App 适配）。
 *
 * 调研结论（docs §3.107）：WebVM 需要 crossOriginIsolated（Android WebView 默认关闭、
 * 需宿主白名单 API 而 Telegram 不用；iOS WKWebView 无 Service Worker），UnkernelLinux
 * 需要 SW 分块缓存 GB 级镜像——两者在 Mini App 容器里都跑不起来。
 * 但本站作为 PWA 在外部浏览器完全可用，于是照 APK 壳的先例（MainActivity 把外域导航
 * 交给 openExternal Intent）做**跳转按钮**：`Telegram.WebApp.openLink(本站?open=<vm>)`
 * 在系统浏览器打开直达 VM 视图的深链。NanoVM 纯 WASM 不受影响，留在应用内。
 */
import { siteRootUrl, tg } from './sdk.js'

export type ExternalVm = 'webvm' | 'unkernel'

/** 直达某 VM 的本站深链（?open= 由 app 启动时消费） */
export const vmDeepLink = (vm: ExternalVm): string => `${siteRootUrl()}?open=${vm}`

/** 在外部浏览器打开 VM；SDK 缺失时退回 window.open */
export const openVmExternal = (vm: ExternalVm): boolean => {
  const url = vmDeepLink(vm)
  const app = tg()
  if (app?.openLink) {
    app.openLink(url)
    return true
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener')
    return true
  }
  return false
}

let openParamConsumed = false

/** 消费一次 ?open= 深链参数并清掉地址栏（非浏览器环境安全空转） */
export const consumeOpenParam = (): ExternalVm | 'nanovm' | null => {
  if (typeof window === 'undefined' || openParamConsumed) {
    return null
  }
  openParamConsumed = true
  let target: ExternalVm | 'nanovm' | null = null
  try {
    const params = new URLSearchParams(window.location.search)
    const raw = params.get('open')
    if (raw === 'webvm' || raw === 'unkernel' || raw === 'nanovm') {
      target = raw
    }
    if (raw !== null) {
      params.delete('open')
      const query = params.toString()
      const clean = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      window.history.replaceState(null, '', clean)
    }
  } catch {
    return null
  }
  return target
}

/** 测试钩子：重置一次性消费标记 */
export const __resetOpenParamForTest = () => {
  openParamConsumed = false
}
