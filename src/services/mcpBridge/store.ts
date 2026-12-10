/**
 * MCP 暴露 · 浏览器执行器配置与状态（2.7.54，全前端 + 公共中继版）。
 *
 * 一切凭据都在浏览器生成、留在浏览器：
 *   room   —— 128-bit 随机房间号，能力 URL 模型（知道链接=有权访问，可随时重置吊销）
 *   secret —— 32 字节随机 HMAC 密钥，浏览器内 OAuth 服务器签 token 用（换房即换钥）
 *   relay  —— 公共中继 Worker 地址（作者一次部署，所有用户共用；默认 https://gemini.fur0.com）
 * 模型 API Key 完全复用 settings 里已有的配置，本模块不新增任何密钥。
 *
 * 专属 MCP 地址 = `${relay}/r/${room}/mcp`，填进 Gemini 网页端 Connected Apps 即可。
 */
import { create } from 'zustand'

export type BridgeStatus = 'off' | 'connecting' | 'online' | 'executing' | 'error'

export type BridgeConfig = { enabled: boolean; relay: string; room: string; secret: string }

export type BridgeState = BridgeConfig & {
  status: BridgeStatus
  lastError: string
}

const STORAGE_KEY = 'chat-demo:mcp-bridge'

/** 作者部署的公共中继默认地址；设置页高级项可覆盖（自部署党填自己的） */
export const DEFAULT_RELAY = 'https://gemini.fur0.com'

const randomToken = (bytes: number): string => {
  const u = new Uint8Array(bytes)
  crypto.getRandomValues(u)
  let s = ''
  for (const b of u) {
    s += String.fromCharCode(b)
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const newRoom = (): string => randomToken(16) // 128-bit
export const newSecret = (): string => randomToken(32)

const readConfig = (): BridgeConfig => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      return {
        enabled: !!raw.enabled,
        relay: typeof raw.relay === 'string' && raw.relay.trim() ? raw.relay.trim() : DEFAULT_RELAY,
        room: typeof raw.room === 'string' ? raw.room : '',
        secret: typeof raw.secret === 'string' ? raw.secret : '',
      }
    }
  } catch {
    /* 存储不可用时退回关闭态 */
  }
  return { enabled: false, relay: DEFAULT_RELAY, room: '', secret: '' }
}

const persist = (config: BridgeConfig) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
  } catch {
    /* 隐私模式等写入失败：只改内存态 */
  }
}

export const useMcpBridge = create<BridgeState>(() => ({
  ...readConfig(),
  status: 'off',
  lastError: '',
}))

export const getBridgeConfig = (): BridgeConfig => {
  const s = useMcpBridge.getState()
  return { enabled: s.enabled, relay: s.relay, room: s.room, secret: s.secret }
}

/** 更新配置并持久化；返回是否发生变化（调用方据此决定重连）。relay 空值回退默认。 */
export const setMcpBridge = (patch: Partial<BridgeConfig>): boolean => {
  const before = getBridgeConfig()
  const next: BridgeConfig = {
    ...before,
    ...patch,
    relay: (patch.relay ?? before.relay).trim() || DEFAULT_RELAY,
  }
  const changed =
    before.enabled !== next.enabled ||
    before.relay !== next.relay ||
    before.room !== next.room ||
    before.secret !== next.secret
  persist(next)
  useMcpBridge.setState(next)
  return changed
}

/** 开启执行器：没有房间号/密钥就现场生成（重置后也走这里） */
export const ensureRoom = (): void => {
  const current = getBridgeConfig()
  if (!current.room || !current.secret) {
    const next = { ...current, room: newRoom(), secret: newSecret() }
    persist(next)
    useMcpBridge.setState(next)
  }
}

/** 重置房间号+密钥：旧地址与旧 token 即刻吊销 */
export const resetRoom = (): void => {
  const next = { room: newRoom(), secret: newSecret() }
  persist({ ...getBridgeConfig(), ...next })
  useMcpBridge.setState(next)
}

export const setBridgeStatus = (status: BridgeStatus, lastError = '') =>
  useMcpBridge.setState({ status, lastError })

/** 房间相对路径之外的完整地址拼装 */
export const roomIssuer = (config: BridgeConfig): string => {
  const relay = config.relay.trim().replace(/\/$/, '')
  if (!/^https?:\/\//.test(relay) || !config.room) {
    return ''
  }
  return `${relay}/r/${config.room}`
}

/** 给 Gemini 填的 MCP 地址 */
export const mcpEndpointUrl = (config: BridgeConfig): string => {
  const issuer = roomIssuer(config)
  return issuer ? `${issuer}/mcp` : ''
}

/**
 * Grok（grok.com Connect Apps）等「表头鉴权」客户端用的房间静态密钥：
 * base64url(SHA-256(host::room::chat-demo-mcp-static-v1))，与 worker 端
 * staticRoomToken() 同公式（见 workers-mcp.js 头部密钥模型声明）。
 * 能力凭据仍是房间号本身：重置房间即同时吊销地址与这枚密钥。
 */
export const mcpStaticToken = async (config: BridgeConfig): Promise<string> => {
  const relay = config.relay.trim().replace(/\/$/, '')
  if (!/^https?:\/\//.test(relay) || !config.room) {
    return ''
  }
  let host = ''
  try {
    host = new URL(relay).host
  } catch {
    return ''
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${host}::${config.room}::chat-demo-mcp-static-v1`))
  const u = new Uint8Array(digest)
  let bin = ''
  for (const b of u) {
    bin += String.fromCharCode(b)
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 执行器 WS 拨入地址 */
export const bridgeSocketUrl = (config: BridgeConfig): string => {
  const issuer = roomIssuer(config)
  return issuer ? `${issuer.replace(/^http/, 'ws')}/bridge` : ''
}
