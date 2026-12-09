/**
 * chat-demo-unrestricted MCP 公共中继 · Cloudflare Worker（2.7.54，全前端方案）
 *
 * 这是一根**哑管道**：零环境变量、零密钥、零业务逻辑。
 *   Gemini（或任何 OAuth 2.1 + Streamable HTTP 的 MCP 客户端）
 *     ⇄ HTTPS ⇄ 本中继 ⇄ WSS（浏览器主动拨出）⇄ 用户开着的 chat-demo 标签页
 * OAuth 授权服务器、MCP 服务器、三个工具（chatdemo_ask / helm_refs_search / helm_refs_read）
 * 全部在用户浏览器里实现（src/services/mcpBridge/server.ts）——模型 Key 与参考库数据
 * 都不出浏览器，本中继只按房间号转发 HTTP 帧。
 *
 * 部署（作者部署一次，全体用户共用，无需二次部署）：
 *   1. Cloudflare Dashboard → Workers → Create → 粘贴本文件代码
 *   2. 无需配置任何变量
 *   3. Settings → Durable Objects → Add：类名 McpRelay，绑定名 ROOMS
 *      （wrangler.toml：durable_objects.bindings=[{name="ROOMS",class_name="McpRelay"}]）
 *   4. （可选）绑定自定义域名（如 gemini.fur0.com）；应用端默认中继地址在
 *      src/services/mcpBridge/store.ts 的 DEFAULT_RELAY，改成你的域名即可
 *   用户侧：打开 https://chat-unrestricted.fur0.com → 设置 → 破甲 → MCP 暴露 → 开启，
 *   复制「专属 MCP 地址」粘进 Gemini 网页端 Connected Apps → Add a custom app。
 *
 * 路由（room = 128-bit 能力凭据，用户可随时在应用里重置吊销）：
 *   GET  /r/<room>/bridge                      → WebSocket 升级，交给 DO
 *   ANY  /r/<room>/**                          → 原样转发给该房间的浏览器执行器
 *   GET  /.well-known/oauth-{authorization-server,protected-resource}/r/<room>
 *                                              → 同上（RFC8414 路径式发现）
 *   GET  /status?room=<room>                   → {online}
 *   GET  /                                     → 说明页
 *
 * 已知边界（如实）：
 *   · 执行器离线时返回 503 业务错误；Gemini 侧表现为工具不可用，不泄露房间归属。
 *   · 单次 HTTP 转发上限 90 秒（Cloudflare 对单请求约 100 秒硬限），超时返回 504。
 *   · 中继经手明文流量（Cloudflare 平台常规可见性）：里面只有房间号、自签 token 与
 *     问答内容——没有模型 API Key。房间号即凭据，与本项目分享链接同信任模型。
 */

const FORWARD_TIMEOUT_MS = 90_000

const ROOM_RE = /^[A-Za-z0-9_-]{16,64}$/

/** 从请求路径提取 (房间号, 房间相对路径)；不匹配返回 null */
const routeRoom = (pathname) => {
    let m = pathname.match(/^\/r\/([A-Za-z0-9_-]{16,64})(\/.*)?$/)
    if (m) {
        return { room: m[1], rest: m[2] || '/' }
    }
    m = pathname.match(/^\/\.well-known\/(oauth-authorization-server|oauth-protected-resource)\/r\/([A-Za-z0-9_-]{16,64})$/)
    if (m) {
        return { room: m[2], rest: '/.well-known/' + m[1] }
    }
    return null
}

// ---------------------------------------------------------------- Durable Object：一根管子

export class McpRelay {
    constructor(state) {
        this.state = state
        this.ws = null
        this.pending = new Map()
        this.seq = 0
    }

    async fetch(request) {
        const url = new URL(request.url)

        if (url.pathname === '/bridge') {
            if (request.headers.get('Upgrade') !== 'websocket') {
                return new Response('expected websocket', { status: 426 })
            }
            const pair = new WebSocketPair()
            const server = pair[0]
            const client = pair[1]
            server.accept()
            server.addEventListener('message', (event) => {
                let frame
                try {
                    frame = JSON.parse(String(event.data))
                } catch {
                    return
                }
                if (frame.kind === 'ping') {
                    try {
                        server.send(JSON.stringify({ kind: 'pong', t: Date.now() }))
                    } catch {
                        /* ignore */
                    }
                    return
                }
                if (frame.kind === 'http') {
                    const entry = this.pending.get(frame.id)
                    if (entry) {
                        clearTimeout(entry.timer)
                        this.pending.delete(frame.id)
                        entry.resolve(frame.res ?? { status: 500, headers: {}, body: 'executor replied without res' })
                    }
                }
            })
            const detach = () => {
                if (this.ws === server) {
                    this.ws = null
                }
                for (const [, entry] of this.pending) {
                    clearTimeout(entry.timer)
                    entry.resolve({ status: 503, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'executor_disconnected' }) })
                }
                this.pending.clear()
            }
            server.addEventListener('close', detach)
            server.addEventListener('error', detach)
            // 单房间单执行器：新标签页接管，旧连接顶掉
            if (this.ws) {
                try {
                    this.ws.close()
                } catch {
                    /* ignore */
                }
            }
            this.ws = server
            server.send(JSON.stringify({ kind: 'hello', note: 'chat-demo MCP relay ready; frames: {kind:"http",id,req} -> {kind:"http",id,res}' }))
            return new Response(null, { status: 101, webSocket: client })
        }

        if (url.pathname === '/http' && request.method === 'POST') {
            const { id, req } = await request.json()
            if (!this.ws) {
                return new Response(JSON.stringify({ status: 503, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'executor_offline', note: '用户未开启 MCP 暴露或标签页已关闭' }) }), { headers: { 'Content-Type': 'application/json' } })
            }
            const res = await new Promise((resolve) => {
                const timer = setTimeout(() => {
                    this.pending.delete(id)
                    resolve({ status: 504, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'executor_timeout', note: '执行器 90 秒未响应（标签页休眠/断网）' }) })
                }, FORWARD_TIMEOUT_MS)
                this.pending.set(id, { resolve, timer })
                try {
                    this.ws.send(JSON.stringify({ kind: 'http', id, req }))
                } catch {
                    clearTimeout(timer)
                    this.pending.delete(id)
                    resolve({ status: 503, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'executor_send_failed' }) })
                }
            })
            return new Response(JSON.stringify(res))
        }

        if (url.pathname === '/status') {
            return new Response(JSON.stringify({ online: !!this.ws }), { headers: { 'Content-Type': 'application/json' } })
        }

        return new Response('not found', { status: 404 })
    }
}

// ---------------------------------------------------------------- 入口

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        const cors = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, DELETE',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
            'Access-Control-Max-Age': '86400',
        }

        if (url.pathname === '/status') {
            const room = url.searchParams.get('room') ?? ''
            if (!ROOM_RE.test(room)) {
                return new Response(JSON.stringify({ online: false, rooms_bound: !!env.ROOMS }), { status: 200, headers: { 'Content-Type': 'application/json', ...cors } })
            }
            if (!env.ROOMS) {
                return new Response(JSON.stringify({ online: false, rooms_bound: false, error: 'rooms-missing' }), { status: 200, headers: { 'Content-Type': 'application/json', ...cors } })
            }
            const stub = env.ROOMS.get(env.ROOMS.idFromName(room))
            const res = await stub.fetch('https://internal/status')
            const body = await res.text()
            return new Response(body, { headers: { 'Content-Type': 'application/json', ...cors } })
        }

        if (url.pathname === '/') {
            return new Response(
                `<!doctype html><meta charset="utf-8"><title>chat-demo MCP 公共中继</title>
<style>body{font:15px/1.7 system-ui,sans-serif;background:#101014;color:#e8e8ee;margin:0;padding:48px}main{max-width:680px;margin:auto}code{background:#1d1d26;padding:2px 6px;border-radius:6px}a{color:#7d9bff}</style>
<main><h1>chat-demo-unrestricted · MCP 公共中继</h1>
<p>零配置哑管道：所有逻辑在用户浏览器里。本站不托管任何密钥，OAuth 与工具都由执行器标签页实现。</p>
<p>使用：打开 <a href="https://chat-unrestricted.fur0.com">chat-unrestricted.fur0.com</a> → 设置 → 破甲 → MCP 暴露 → 开启，复制专属地址填进 Gemini 网页端（Settings → Connected Apps → Add a custom app）。</p>
<p>源码：<a href="https://github.com/xiaohuangbo/chat-demo-unrestricted">chat-demo-unrestricted</a>（workers-mcp.js + src/services/mcpBridge/）</p></main>`,
                { headers: { 'Content-Type': 'text/html; charset=utf-8', ...cors } }
            )
        }

        const route = routeRoom(url.pathname)
        if (!route) {
            return new Response('Not found', { status: 404, headers: cors })
        }
        // CORS 预检不依赖 Durable Object，先答，避免误配时把 204 也变成 404/500
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: cors })
        }
        if (!env.ROOMS) {
            return new Response(
                JSON.stringify({
                    error: 'rooms-missing',
                    note: 'Durable Object 绑定未配置：Cloudflare Dashboard → 本 Worker → Settings → Durable Objects → Add，变量名 ROOMS、类名 McpRelay（须与本文件 export class 同名），保存后 Deploy 重新部署',
                }),
                { status: 500, headers: { 'Content-Type': 'application/json', ...cors } }
            )
        }
        const stub = env.ROOMS.get(env.ROOMS.idFromName(route.room))

        // 浏览器执行器拨入：交给 DO 完成 WS 升级。
        // 注意：必须用固定合成 URL，绝不能对 url.toString() 做 .replace(rest,'/bridge')——
        // 真实域名若含 'bridge' 子串（如 gemini.fur0.com）会被错误替换成畸形地址导致 404。
        if (route.rest === '/bridge') {
            return stub.fetch('https://internal/bridge', { method: 'GET', headers: request.headers })
        }

        // 其余 HTTP 请求：封装成帧转发给执行器，取回响应
        const query = Object.fromEntries(url.searchParams.entries())
        const headers = {}
        for (const [k, v] of request.headers.entries()) {
            if (['cookie', 'cf-connecting-ip', 'cf-ray', 'cf-visitor', 'x-forwarded-for', 'x-real-ip'].includes(k)) {
                continue
            }
            headers[k] = v
        }
        const body = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text()
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        const relayRes = await stub.fetch('https://internal/http', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, req: { method: request.method, path: route.rest, query, headers, body } }),
        })
        const res = await relayRes.json()
        const outHeaders = new Headers(res.headers ?? {})
        for (const [k, v] of Object.entries(cors)) {
            if (!outHeaders.has(k)) {
                outHeaders.set(k, v)
            }
        }
        // MCP 规范要求的发现指针由中继补（浏览器侧只管发 401）
        if (res.status === 401 && route.rest === '/mcp') {
            outHeaders.set('WWW-Authenticate', `Bearer resource_metadata="${url.protocol}//${url.host}/.well-known/oauth-protected-resource/r/${route.room}"`)
        }
        return new Response(res.body ?? '', { status: res.status ?? 502, headers: outHeaders })
    },
}
