/**
 * Telegram SecureStorage 密钥托管（2.7.56）。
 *
 * SDK 9.0 的 SecureStorage 落在 **iOS Keychain / Android Keystore**：设备本地、
 * 每用户 10 项、明文不进 WebView 存储——正好安置 BYOK 用户的 API Key，
 * 把「localStorage 可被清/可读」的暴露面降到系统级安全存储。
 * 策略：
 * - 启动：SecureStorage 有值而本地没有 → 灌回本地（reload 让全部派生状态一致）；
 *   本地有值而 SecureStorage 没有 → 迁移进托管。
 * - 运行中：apiKey / otherApiKey 每次变化都镜像写入（4096 字符上限远大于 key 长度）。
 * - 云端永不见密钥（cloudSync 已排除）。
 */
import { useSettings } from '../settings.js'
import { tg } from './sdk.js'

const ITEM_OFFICIAL = 'chat-demo:api-key'
const ITEM_OTHER = 'chat-demo:other-api-key'

let started = false

const mirror = (itemName: string, value: string | null) => {
  const secure = tg()?.SecureStorage
  if (!secure) {
    return
  }
  try {
    if (value) {
      secure.setItem(itemName, value)
    } else {
      secure.removeItem(itemName)
    }
  } catch {
    /* 老端无 SecureStorage 则静默 */
  }
}

/** 启动密钥托管接线（幂等；非 TMA 空操作） */
export const startSecureKey = (): void => {
  const secure = tg()?.SecureStorage
  if (started || !secure || typeof secure.getItem !== 'function' || typeof secure.setItem !== 'function' || typeof localStorage === 'undefined') {
    return
  }
  started = true

  const pairs: { item: string; localKey: string; field: 'apiKey' | 'otherApiKey' }[] = [
    { item: ITEM_OFFICIAL, localKey: 'chat-demo:api-key', field: 'apiKey' },
    { item: ITEM_OTHER, localKey: 'chat-demo:other-api-key', field: 'otherApiKey' },
  ]
  let restored = 0
  let pending = pairs.length
  for (const pair of pairs) {
    secure.getItem(pair.item, (value) => {
      const local = localStorage.getItem(pair.localKey) ?? ''
      if (value && !local) {
        localStorage.setItem(pair.localKey, value)
        restored += 1
      } else if (!value && local) {
        secure.setItem(pair.item, local)
      }
      pending -= 1
      if (pending === 0 && restored > 0) {
        // 覆盖式恢复后 reload：让 store 与各派生状态（如 401 门闩）从同一份数据起步
        window.location.reload()
      }
    })
  }

  let lastOfficial = useSettings.getState().apiKey ?? ''
  let lastOther = useSettings.getState().otherApiKey ?? ''
  useSettings.subscribe((state) => {
    const official = state.apiKey ?? ''
    const other = state.otherApiKey ?? ''
    if (official !== lastOfficial) {
      lastOfficial = official
      mirror(ITEM_OFFICIAL, official || null)
    }
    if (other !== lastOther) {
      lastOther = other
      mirror(ITEM_OTHER, other || null)
    }
  })
}
