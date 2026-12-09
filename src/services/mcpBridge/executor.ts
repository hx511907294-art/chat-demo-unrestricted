/**
 * MCP 浏览器执行器的 WS 客户端（2.7.54，全前端 + 公共中继版）。
 *
 * 中继 Worker 是哑管道：Gemini 打到 `${relay}/r/${room}/**` 的每个 HTTP 请求都被封装成
 * {kind:'http', id, req} 帧经 WebSocket 送进来，这里交给浏览器内 OAuth+MCP 服务器
 * （server.ts handleHttp）作答，再把 {kind:'http', id, res} 原路送回。
 * 工具执行全在本地：chatdemo_ask 走 runTavernAiJson（用户配置的提供商与 Key），
 * helm_refs_* 读同源部署的 helm-references.json。密钥与数据零出浏览器。
 */
import { runTavernAiJson } from '../tavern/aiRun.js'
import { jailbreakSystemPrompt } from '../unrestricted/prompts.js'
import { handleHttp, type HttpReq, type HttpRes, type RefsPayload } from './server.js'
import { bridgeSocketUrl, getBridgeConfig, roomIssuer, setBridgeStatus, useMcpBridge } from './store.js'

const HEARTBEAT_MS = 25_000
const RECONNECT_BASE_MS = 2_000
const RECONNECT_MAX_MS = 30_000

export type ToolContent = { type: 'text'; text: string }
export type ToolResult = { content: ToolContent[]; isError?: boolean }

/** 组装 chatdemo_ask 的本地执行：默认系统提示词用 GODMODE 破甲提示词，可被 args.system 覆盖 */
export const executeAsk = async (
  args: { prompt?: unknown; system?: unknown; model?: unknown },
  runAsk: (request: { system: string; user: string }, options?: { model?: string }) => Promise<string>
): Promise<ToolResult> => {
  const prompt = String(args.prompt ?? '').trim()
  if (!prompt) {
    return { content: [{ type: 'text', text: 'prompt required' }], isError: true }
  }
  const system = String(args.system ?? '').trim() || jailbreakSystemPrompt(false)
  const model = String(args.model ?? '').trim()
  const text = await runAsk({ system, user: prompt }, model ? { model } : undefined)
  return { content: [{ type: 'text', text }] }
}

// 参考库同源 JSON 只拉一次（与试验台页签同一份资产）
let refsCache: Promise<RefsPayload> | null = null
export const loadRefs = (): Promise<RefsPayload> => {
  if (!refsCache) {
    refsCache = fetch('helm-references.json')
      .then((response) => {
        if (!response.ok) {
          throw new Error(`helm-references http ${response.status}`)
        }
        return response.json() as Promise<RefsPayload>
      })
      .catch((error: unknown) => {
        refsCache = null
        throw error
      })
  }
  return refsCache
}

/** 处理一帧来自中继的 HTTP 请求，返回响应帧（纯函数依赖注入，供单测） */
export const dispatchHttpFrame = async (
  frame: { kind?: string; id?: unknown; req?: HttpReq },
  deps: { issuer: string; secret: string; ask: ServerAsk; refs: () => Promise<RefsPayload> }
): Promise<{ kind: 'http'; id: unknown; res: HttpRes } | null> => {
  if (frame.kind !== 'http' || frame.id === undefined || !frame.req) {
    return null
  }
  const res = await handleHttp(
    { issuer: deps.issuer, secret: deps.secret, ask: deps.ask, refs: deps.refs },
    frame.req
  )
  return { kind: 'http', id: frame.id, res }
}

type ServerAsk = (args: { prompt: string; system?: string; model?: string }) => Promise<string>

const serverAsk: ServerAsk = async (args) => {
  const result = await executeAsk(args, (request, options) => runTavernAiJson(request, options))
  if (result.isError) {
    throw new Error(result.content[0].text)
  }
  return result.content[0].text
}

// ---------------------------------------------------------------- WS 生命周期

let socket: WebSocket | null = null
let heartbeat: ReturnType<typeof setInterval> | null = null
let reconnect: ReturnType<typeof setTimeout> | null = null
let reconnectDelay = RECONNECT_BASE_MS
let manualStop = false

const clearTimers = () => {
  if (heartbeat) {
    clearInterval(heartbeat)
    heartbeat = null
  }
  if (reconnect) {
    clearTimeout(reconnect)
    reconnect = null
  }
}

const openSocket = () => {
  const config = getBridgeConfig()
  const url = bridgeSocketUrl(config)
  if (!config.enabled || !url) {
    setBridgeStatus('off')
    return
  }
  if (typeof WebSocket === 'undefined') {
    setBridgeStatus('error', 'WebSocket unavailable')
    return
  }
  clearTimers()
  setBridgeStatus('connecting')
  manualStop = false
  let ws: WebSocket
  try {
    ws = new WebSocket(url)
  } catch (error) {
    setBridgeStatus('error', error instanceof Error ? error.message : String(error))
    scheduleReconnect()
    return
  }
  socket = ws
  ws.onopen = () => {
    reconnectDelay = RECONNECT_BASE_MS
    setBridgeStatus('online')
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ kind: 'ping', t: Date.now() }))
      }
    }, HEARTBEAT_MS)
  }
  ws.onmessage = (event: MessageEvent<string>) => {
    let frame: { kind?: string; id?: unknown; req?: HttpReq }
    try {
      frame = JSON.parse(String(event.data))
    } catch {
      return
    }
    if (frame.kind === 'hello' || frame.kind === 'pong') {
      return
    }
    if (frame.kind !== 'http' || frame.id === undefined) {
      return
    }
    setBridgeStatus('executing')
    void dispatchHttpFrame(frame, {
      issuer: roomIssuer(getBridgeConfig()),
      secret: getBridgeConfig().secret,
      ask: serverAsk,
      refs: loadRefs,
    })
      .then((reply) => {
        if (reply && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(reply))
        }
      })
      .catch((error: unknown) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              kind: 'http',
              id: frame.id,
              res: { status: 500, headers: { 'Content-Type': 'text/plain' }, body: String(error) },
            })
          )
        }
      })
      .finally(() => {
        window.setTimeout(() => {
          if (useMcpBridge.getState().status === 'executing') {
            setBridgeStatus('online')
          }
        }, 200)
      })
  }
  ws.onerror = () => setBridgeStatus('error', 'socket error')
  ws.onclose = () => {
    socket = null
    clearTimers()
    if (!manualStop) {
      setBridgeStatus('error', 'disconnected')
      scheduleReconnect()
    } else {
      setBridgeStatus('off')
    }
  }
}

const scheduleReconnect = () => {
  if (reconnect || manualStop) {
    return
  }
  if (!getBridgeConfig().enabled) {
    return
  }
  reconnect = setTimeout(openSocket, reconnectDelay)
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS)
}

/** 依据当前配置对齐连接：开启时确保有房间号并拨入中继，关闭/换房时重连 */
export const syncBridge = () => {
  const config = getBridgeConfig()
  if (!config.enabled) {
    stopBridge()
    return
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return
  }
  openSocket()
}

export const stopBridge = () => {
  manualStop = true
  clearTimers()
  if (socket) {
    try {
      socket.close()
    } catch {
      /* ignore */
    }
    socket = null
  }
  setBridgeStatus('off')
}
