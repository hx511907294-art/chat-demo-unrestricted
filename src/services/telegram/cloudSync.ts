/**
 * Telegram CloudStorage 设置云同步（2.7.56）。
 *
 * Mini App 的 WebView 存储**持久性不可信**（iOS ITP 7 天无交互清除、系统清缓存、
 * 内存压力回收——调研 docs §3.107），而 CloudStorage 是 Telegram 官方的
 * 每用户×每 bot 云端 KV（1024 键、单值 ≤4096 字符，跨设备）。本站设置本体
 * 就是 localStorage 上的一组 `chat-demo:*` 键，于是：
 * - 序列化整组设置（**排除密钥类**：api-key / other-api-key / mcp-bridge 房间凭据
 *   绝不上云；密钥走 SecureStorage 设备侧托管，见 secureKey.ts）；
 * - 分块写 `cd:<i>` + `cd:count` + `cd:stamp`；
 * - 启动时拉取：云端时间戳更新 → 覆盖本地并 reload（避免为上百个字段写热更新）；
 * - 运行中防抖推送（1.5s），内容未变则跳过。
 * 纯编解码函数独立导出供单测。
 */
import { useSettings } from '../settings.js'
import { tg } from './sdk.js'

export const CLOUD_PREFIX = 'cd:'
export const CHUNK_SIZE = 3800
const LOCAL_PREFIX = 'chat-demo:'
const STAMP_KEY = `${LOCAL_PREFIX}tg-cloud-stamp`
/** 永不上云的本地键（密钥与房间凭据） */
export const CLOUD_EXCLUDED = [
  `${LOCAL_PREFIX}api-key`,
  `${LOCAL_PREFIX}other-api-key`,
  `${LOCAL_PREFIX}mcp-bridge`,
  STAMP_KEY,
]

export type SettingsBlob = { map: Record<string, string>; stamp: number }

/** localStorage 快照 → {map, stamp}（排除密钥类） */
export const collectLocalSettings = (
  storage: { length: number; key: (i: number) => string | null; getItem: (k: string) => string | null },
): Record<string, string> => {
  const map: Record<string, string> = {}
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i)
    if (!key || !key.startsWith(LOCAL_PREFIX) || CLOUD_EXCLUDED.includes(key)) {
      continue
    }
    const value = storage.getItem(key)
    if (value !== null) {
      map[key] = value
    }
  }
  return map
}

/** JSON → 分块 KV（含 count 与 stamp 元键） */
export const encodeSettingsBlob = (map: Record<string, string>, stamp: number): Record<string, string> => {
  const json = JSON.stringify(map)
  const items: Record<string, string> = {}
  let index = 0
  for (let offset = 0; offset < json.length; offset += CHUNK_SIZE, index += 1) {
    items[`${CLOUD_PREFIX}${index}`] = json.slice(offset, offset + CHUNK_SIZE)
  }
  items[`${CLOUD_PREFIX}count`] = String(index)
  items[`${CLOUD_PREFIX}stamp`] = String(stamp)
  return items
}

/** 分块 KV → JSON；结构不符返回 null */
export const decodeSettingsBlob = (items: Record<string, string>): { map: Record<string, string>; stamp: number } | null => {
  const count = Number(items[`${CLOUD_PREFIX}count`])
  const stamp = Number(items[`${CLOUD_PREFIX}stamp`])
  if (!Number.isFinite(count) || count < 0 || !Number.isFinite(stamp)) {
    return null
  }
  let json = ''
  for (let i = 0; i < count; i += 1) {
    const part = items[`${CLOUD_PREFIX}${i}`]
    if (typeof part !== 'string') {
      return null
    }
    json += part
  }
  try {
    const map = JSON.parse(json) as unknown
    if (!map || typeof map !== 'object' || Array.isArray(map)) {
      return null
    }
    return { map: map as Record<string, string>, stamp }
  } catch {
    return null
  }
}

const readStamp = (): number => {
  try {
    return Number(localStorage.getItem(STAMP_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

const writeStamp = (stamp: number) => {
  try {
    localStorage.setItem(STAMP_KEY, String(stamp))
  } catch {
    /* 存储不可用时放弃记账 */
  }
}

const applyMap = (map: Record<string, string>) => {
  const doomed: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key && key.startsWith(LOCAL_PREFIX) && !CLOUD_EXCLUDED.includes(key) && !(key in map)) {
      doomed.push(key)
    }
  }
  for (const key of doomed) {
    localStorage.removeItem(key)
  }
  for (const [key, value] of Object.entries(map)) {
    if (!CLOUD_EXCLUDED.includes(key) && key.startsWith(LOCAL_PREFIX)) {
      localStorage.setItem(key, value)
    }
  }
}

let pushTimer: number | null = null
let lastPushedJson = ''
let started = false

/** 启动云同步（幂等；非 TMA 或无 CloudStorage 时空操作） */
export const startCloudSync = (): void => {
  if (started) {
    return
  }
  const cloud = tg()?.CloudStorage
  // 部分端会挂一个空壳对象：按方法存在性判定，而非对象存在性
  if (!cloud || typeof cloud.getKeys !== 'function' || typeof cloud.setItems !== 'function' || typeof localStorage === 'undefined') {
    return
  }
  started = true

  // 1) 启动拉取：云端更新则覆盖本地并 reload
  cloud.getKeys((error, keys) => {
    if (error || !keys?.length) {
      return
    }
    const wanted = keys.filter((key) => key.startsWith(CLOUD_PREFIX))
    if (!wanted.length) {
      return
    }
    cloud.getItems(wanted, (itemsError, values) => {
      if (itemsError || !values) {
        return
      }
      const decoded = decodeSettingsBlob(values)
      if (!decoded || decoded.stamp <= readStamp()) {
        return
      }
      applyMap(decoded.map)
      writeStamp(decoded.stamp)
      lastPushedJson = JSON.stringify(decoded.map)
      window.location.reload()
    })
  })

  // 2) 运行中防抖推送
  const push = () => {
    const map = collectLocalSettings(localStorage)
    const json = JSON.stringify(map)
    if (json === lastPushedJson) {
      return
    }
    lastPushedJson = json
    const stamp = Date.now()
    writeStamp(stamp)
    cloud.setItems(encodeSettingsBlob(map, stamp), () => {
      /* 失败静默：下次变更会再推 */
    })
  }
  useSettings.subscribe(() => {
    if (pushTimer !== null) {
      window.clearTimeout(pushTimer)
    }
    pushTimer = window.setTimeout(push, 1500)
  })
}
