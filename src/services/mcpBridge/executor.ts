/**
 * MCP 浏览器执行器的 WS 客户端（2.7.54，方案 B2：DO 常驻 OAuth）。
 *
 * OAuth/发现/令牌/MCP 握手现在全在始终在线的 Durable Object 里完成；浏览器标签页只负责
 * 真正需要本地模型 Key 的那一步——收到 DO 转来的 {kind:'ask', id, args}（chatdemo_ask），
 * 用本机 provider+Key 走破甲管线（runTavernAiJson→streamMessage）执行后回 {kind:'ask', id, result}。
 * 因此标签页即使在 Gemini 做发现握手时休眠，也不影响连接；只有实际问答需要标签页在线。
 */
import { runTavernAiJson, runTavernSearch } from '../tavern/aiRun.js'
import { jailbreakSystemPrompt } from '../unrestricted/prompts.js'
import { bridgeSocketUrl, getBridgeConfig, setBridgeStatus, useMcpBridge } from './store.js'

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

/** 组装 chatdemo_search 的本地执行：DeepSeek 服务端联网搜索，正文 + 来源链接一起返回 */
export const executeSearch = async (
  args: { query?: unknown; system?: unknown; model?: unknown },
  runSearch: (
    request: { system: string; user: string },
    options?: { model?: string }
  ) => Promise<{ answer: string; sources: { title: string; url: string }[] }>
): Promise<ToolResult> => {
  const query = String(args.query ?? '').trim()
  if (!query) {
    return { content: [{ type: 'text', text: 'query required' }], isError: true }
  }
  const system =
    String(args.system ?? '').trim() ||
    'You are a web research assistant. Search the web with the provided tool and answer with concrete facts and inline source attribution.'
  const model = String(args.model ?? '').trim()
  const { answer, sources } = await runSearch({ system, user: query }, model ? { model } : undefined)
  const sourcesBlock = sources.length
    ? `\n\n来源：\n${sources.map((s) => `- ${s.title || s.url} — ${s.url}`).join('\n')}`
    : '\n\n（本次未返回来源链接）'
  return { content: [{ type: 'text', text: `${answer}${sourcesBlock}` }] }
}

/** 处理一帧来自 DO 的 ask/search 请求，返回要回传的帧（纯函数，供单测注入依赖） */
export const dispatchAskFrame = async (
  frame: { kind?: string; id?: unknown; tool?: string; args?: Record<string, unknown> },
  deps: {
    runAsk: (request: { system: string; user: string }, options?: { model?: string }) => Promise<string>
    runSearch?: (
      request: { system: string; user: string },
      options?: { model?: string }
    ) => Promise<{ answer: string; sources: { title: string; url: string }[] }>
    send: (payload: string) => void
  }
): Promise<boolean> => {
  if (frame.kind !== 'ask' || frame.id === undefined) {
    return false
  }
  const reply = (payload: Record<string, unknown>) => deps.send(JSON.stringify({ kind: 'ask', id: frame.id, ...payload }))
  try {
    if (frame.tool === 'chatdemo_search') {
      if (!deps.runSearch) {
        reply({ error: { code: -32603, message: 'search executor unavailable' } })
        return true
      }
      const result = await executeSearch(frame.args ?? {}, deps.runSearch)
      reply({ result })
    } else {
      const result = await executeAsk(frame.args ?? {}, deps.runAsk)
      reply({ result })
    }
  } catch (error) {
    reply({ error: { code: -32603, message: error instanceof Error ? error.message : String(error) } })
  }
  return true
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
    let frame: { kind?: string; id?: unknown; tool?: string; args?: Record<string, unknown> }
    try {
      frame = JSON.parse(String(event.data))
    } catch {
      return
    }
    if (frame.kind === 'hello' || frame.kind === 'pong') {
      return
    }
    if (frame.kind !== 'ask') {
      return
    }
    setBridgeStatus('executing')
    void dispatchAskFrame(frame, {
      runAsk: (request, options) => runTavernAiJson(request, options),
      runSearch: (request, options) => runTavernSearch(request, options),
      send: (payload) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload)
        }
      },
    }).finally(() => {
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
