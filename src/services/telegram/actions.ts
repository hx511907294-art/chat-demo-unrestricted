/**
 * Telegram 原生动作封装（2.7.56）：外链、原生下载、内联分享、扫码、触感、
 * 关闭确认、桌面快捷方式。全部 null-safe——非 TMA 环境退回浏览器等价行为，
 * 调用点无需再判环境。
 */
import { tg } from './sdk.js'

/** 用 Telegram 的链接打开器跳外域（等效 APK 壳的 openExternal Intent） */
export const openExternalLink = (url: string): boolean => {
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

/**
 * 保存 blob 为文件：TMA 优先原生 downloadFile 弹窗（iOS WebView 里 <a download>
 * 经常无效），SDK 报错（如 blob: 不被接受）则退回锚点下载。
 */
export const saveFileViaTelegram = (
  blob: Blob,
  fileName: string,
  fallbackAnchor: () => void,
): void => {
  const app = tg()
  if (!app?.downloadFile) {
    fallbackAnchor()
    return
  }
  const url = URL.createObjectURL(blob)
  let settled = false
  const anchor = () => {
    if (settled) {
      return
    }
    settled = true
    fallbackAnchor()
  }
  try {
    app.downloadFile(url, fileName, (error) => {
      URL.revokeObjectURL(url)
      if (error) {
        anchor()
      } else {
        settled = true
      }
    })
    // 部分端不回调（成功即弹窗），3 秒后若无错误视为已交给原生
    window.setTimeout(() => {
      settled = true
    }, 3000)
  } catch {
    URL.revokeObjectURL(url)
    anchor()
  }
}

/** 把文本塞进用户的 Telegram 输入框（选择聊天后发送）——无服务端的分享路径 */
export const shareTextToTelegram = (text: string): boolean => {
  const app = tg()
  if (!app?.switchInlineQuery) {
    return false
  }
  // 输入框长度有限，截前 2000 字符保可读
  const clipped = text.length > 2000 ? `${text.slice(0, 2000)}…` : text
  app.switchInlineQuery(clipped, ['users', 'groups'])
  return true
}

/** 扫码弹窗；确认（返回 true 关闭）的文本经 promise 交付，取消/失败为 null */
export const scanQrText = (): Promise<string | null> => {
  const app = tg()
  const showPopup = app?.showScanQrPopup
  if (!app || !showPopup) {
    return Promise.resolve(null)
  }
  return new Promise<string | null>((resolve) => {
    let done = false
    const finish = (value: string | null) => {
      if (done) {
        return
      }
      done = true
      resolve(value)
    }
    try {
      const opened = showPopup.call(app, {
        text: (scanned) => {
          finish(scanned)
          return true
        },
      })
      if (!opened) {
        finish(null)
      }
    } catch {
      finish(null)
    }
  })
}

type HapticStyle = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'

export const hapticImpact = (style: HapticStyle = 'light'): void => {
  try {
    tg()?.HapticFeedback?.impactOccurred(style)
  } catch {
    /* 老端不支持则静默 */
  }
}

export const hapticNotify = (type: 'error' | 'success' | 'warning'): void => {
  try {
    tg()?.HapticFeedback?.notificationOccurred(type)
  } catch {
    /* 同上 */
  }
}

export const hapticSelection = (): void => {
  try {
    tg()?.HapticFeedback?.selectionChanged()
  } catch {
    /* 同上 */
  }
}

/** 流式生成期间开启关闭确认，防止误滑丢回答 */
export const setClosingConfirmation = (enabled: boolean): void => {
  const app = tg()
  if (!app) {
    return
  }
  try {
    if (enabled) {
      app.enableClosingConfirmation?.()
    } else {
      app.disableClosingConfirmation?.()
    }
  } catch {
    /* 不支持则忽略 */
  }
}

/** 请求把 Mini App 添加到桌面（等效 PWA 安装位） */
export const addToHomeScreen = (): boolean => {
  const app = tg()
  if (!app?.addToHomeScreen) {
    return false
  }
  try {
    app.addToHomeScreen()
    return true
  } catch {
    return false
  }
}

/** 扫码文本 → 密钥：裸 key 直接用；URL 取 key/api-key/token 查询参数（2.7.56 扫码导入） */
export const parseKeyFromQr = (text: string | null): string | null => {
  if (!text) {
    return null
  }
  const trimmed = text.trim()
  if (/^https?:\/\/[^\s]+/i.test(trimmed)) {
    try {
      const params = new URL(trimmed).searchParams
      for (const name of ['key', 'api-key', 'apikey', 'token']) {
        const value = params.get(name)
        if (value && value.trim() !== '') {
          return value.trim()
        }
      }
    } catch {
      return null
    }
    return null
  }
  // 裸密钥形态：无空白、够长
  if (trimmed.length >= 16 && !/\s/.test(trimmed)) {
    return trimmed
  }
  return null
}
