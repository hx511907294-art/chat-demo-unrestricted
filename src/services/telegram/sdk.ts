/**
 * Telegram Mini App（TMA）SDK 门面（2.7.56）。
 *
 * Mini App 本质是 Telegram 各端内嵌的系统 WebView 加载本站域名 + 注入
 * `window.Telegram.WebApp`（官方 SDK：telegram.org/js/telegram-web-app.js）。
 * Telegram 不代理流量，本站对 api.deepseek.com 等的直连与 CORS 行为与浏览器一致。
 *
 * 设计：
 * - **只在 Telegram 容器里加载 SDK**：URL 带 tgWebApp* 参数或 UA 含 Telegram 才注入
 *   脚本；普通浏览器/PWA/APK 零额外请求、零泄漏。
 * - 门面 `tg()` 每次调用现取 window.Telegram?.WebApp——SDK 脚本异步就绪前返回 null，
 *   所有调用点必须 null-safe；就绪后同一对象引用稳定。
 * - 能力位 `tgCaps()` 驱动 UI 分层（调研结论见 docs §3.107）：
 *   WebVM/Unkernel 依赖 crossOriginIsolated/Service Worker，Mini App 容器给不了
 *   （Android WebView 默认关闭跨源隔离、iOS WKWebView 无 SW）→ 降级为「跳外部浏览器」；
 *   MCP 执行器切后台即冻结 → 只能做「前台副驾」；WebLLM/Web Speech 不可用。
 */

export type TgThemeParams = {
  bg_color?: string
  text_color?: string
  hint_color?: string
  link_color?: string
  button_color?: string
  button_text_color?: string
  secondary_bg_color?: string
  header_bg_color?: string
  bottom_bar_bg_color?: string
}

export type TgCloudStorage = {
  getKeys: (callback: (error: string | null, keys?: string[]) => void) => void
  getItems: (
    keys: string[],
    callback: (error: string | null, values?: Record<string, string>) => void,
  ) => void
  setItems: (items: Record<string, string>, callback?: (error: string | null) => void) => void
  remove: (key: string, callback?: (error: string | null) => void) => void
}

export type TgSecureStorage = {
  setItem: (key: string, value: string, callback?: (value: string | null) => void) => void
  getItem: (key: string, callback: (value: string | null) => void) => void
  removeItem: (key: string, callback?: (value: null) => void) => void
}

export type TgWebApp = {
  ready: () => void
  expand: () => void
  close: () => void
  version: string
  platform: string
  colorScheme: 'light' | 'dark'
  themeParams: TgThemeParams
  viewportStableHeight: number
  isWindowAvailable: boolean
  initDataUnsafe: Record<string, unknown> | undefined
  onEvent: (name: string, callback: (payload?: unknown) => void) => void
  offEvent: (name: string, callback: (payload?: unknown) => void) => void
  setHeaderColor: (color: string) => void
  setBackgroundColor: (color: string) => void
  openLink: (url: string, params?: { tryInstantView?: boolean }) => void
  downloadFile?: (
    url: string,
    fileName: string,
    callback?: (error: string | null, payload?: unknown) => void,
  ) => void
  showScanQrPopup?: (options: {
    text_for_button?: string
    params?: string
    find_by_content?: boolean
    error?: string
    // SDK 契约：回调收到扫描文本；返回 true 停止弹窗
    text?: (text: string) => boolean
  }) => boolean
  closeScanQrPopup?: () => void
  switchInlineQuery?: (query: string, chatTypes?: string[]) => void
  /** WebApp v8.0：参数是 savePreparedInlineMessage 返回的一次性 prepared id */
  shareMessage?: (
    preparedMessageId: string,
    callback?: (error: string | null, result?: { url?: string }) => void,
  ) => void
  addToHomeScreen?: () => void
  enableClosingConfirmation?: () => void
  disableClosingConfirmation?: () => void
  hideKeyboard?: () => void
  BackButton?: { show: () => void; hide: () => void }
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void
    selectionChanged: () => void
  }
  CloudStorage?: TgCloudStorage
  SecureStorage?: TgSecureStorage
  DeviceStorage?: TgSecureStorage
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

const SDK_URL = 'https://telegram.org/js/telegram-web-app.js'

/** 是否运行在 Telegram Mini App 容器（SDK 已注入或 URL/UA 特征明显） */
export const isTelegramApp = (): boolean => {
  if (typeof window === 'undefined') {
    return false
  }
  if (window.Telegram?.WebApp?.initDataUnsafe) {
    return true
  }
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.has('tgWebAppVersion') || params.has('tgWebAppPlatform')) {
      return true
    }
  } catch {
    /* location 异常按非 TMA 处理 */
  }
  return /Telegram-?(Android|iOS|macOS|Windows|Linux|WebK|WebZ|Web)/i.test(
    navigator.userAgent ?? '',
  )
}

let loader: Promise<boolean> | null = null

/** 注入官方 SDK 脚本（仅 TMA 环境；重复调用共享同一 promise） */
export const loadTelegramSdk = (): Promise<boolean> => {
  if (typeof window === 'undefined') {
    return Promise.resolve(false)
  }
  if (window.Telegram?.WebApp) {
    return Promise.resolve(true)
  }
  if (!isTelegramApp()) {
    return Promise.resolve(false)
  }
  if (loader) {
    return loader
  }
  loader = new Promise<boolean>((resolve) => {
    const script = document.createElement('script')
    script.src = SDK_URL
    script.async = true
    const finish = (ok: boolean) => {
      resolve(ok)
    }
    script.onload = () => finish(!!window.Telegram?.WebApp)
    script.onerror = () => finish(false)
    document.head.appendChild(script)
    // 弱网/被墙兜底：6 秒后无论就绪与否都放行（后续以门面现取为准）
    window.setTimeout(() => finish(!!window.Telegram?.WebApp), 6000)
  })
  return loader
}

/** 现取 WebApp 对象；未就绪/非 TMA 返回 null，调用方必须 null-safe */
export const tg = (): TgWebApp | null => {
  if (typeof window === 'undefined') {
    return null
  }
  return window.Telegram?.WebApp ?? null
}

export type TgCaps = {
  /** 在 Mini App 内（能力分层总开关） */
  inApp: boolean
  /** WebVM/Unkernel 跳外部浏览器按钮（容器内跑不了隔离态 VM） */
  vmExternalJump: boolean
  /** MCP 执行器降级为前台副驾（activated/deactivated 联动） */
  mcpCopilot: boolean
  /** CloudStorage 设置云同步可用 */
  cloudSync: boolean
  /** SecureStorage（Keychain/Keystore）密钥托管可用 */
  secureKey: boolean
  /** 原生下载弹窗（导出 JSON/工作区文件） */
  nativeDownload: boolean
  /** 扫码弹窗导入 API Key */
  qrScan: boolean
  /** 触感反馈 */
  haptic: boolean
  /** 返回按钮接管 */
  backButton: boolean
}

/** 能力位快照：SDK 就绪后 CloudStorage/SecureStorage 等才存在，故每次现算 */
export const tgCaps = (): TgCaps => {
  const app = tg()
  const inApp = isTelegramApp()
  return {
    inApp,
    vmExternalJump: inApp,
    mcpCopilot: inApp,
    cloudSync: !!app?.CloudStorage,
    secureKey: !!app?.SecureStorage,
    nativeDownload: !!app?.downloadFile,
    qrScan: !!app?.showScanQrPopup,
    haptic: !!app?.HapticFeedback,
    backButton: !!app?.BackButton,
  }
}

/** 本站站点根地址（外部浏览器跳转与 ?open= 深链的基座） */
export const siteRootUrl = (): string => {
  if (typeof window === 'undefined') {
    return 'https://chat-unrestricted.fur0.com/'
  }
  return `${window.location.origin}${window.location.pathname.split('/').slice(0, -1).join('/')}/`.replace(
    /\/{2,}$/,
    '/',
  )
}
