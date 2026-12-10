// 2.7.54 方案 B3：OAuth 挂 origin 根（worker），房间 DO 只做 MCP 执行 + 浏览器桥接
import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker, { McpRelay } from '../workers-mcp.js'

const ORIGIN = 'https://gemini.fur0.com'
const ROOM = 'Q_WOtxoeGVYFovLmiIOwkA'
const REDIRECT = 'https://oauth-redirect.googleusercontent.com/r/xyz'

const makeStub = (responder) => {
  const seen = []
  return {
    seen,
    idFromName: (r) => `do:${r}`,
    get: () => ({
      fetch: async (req) => {
        seen.push({ url: req.url, body: req.body })
        return responder ? await responder(req) : new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }), { status: 200 })
      },
    }),
  }
}
const call = (path, init = {}, env = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env)

// ---- 发现：三种拼法都 200，指向根 issuer ----

test('发现：根 / 路径插入 / 路径后缀 三种拼法都返回根 AS 元数据', async () => {
  for (const p of [
    '/.well-known/oauth-authorization-server',
    '/.well-known/openid-configuration',
    `/.well-known/oauth-authorization-server/r/${ROOM}`,
    `/r/${ROOM}/.well-known/oauth-authorization-server`,
    `/r/${ROOM}/.well-known/openid-configuration`,
  ]) {
    const r = await call(p)
    assert.equal(r.status, 200, p)
    const meta = JSON.parse(await r.text())
    assert.equal(meta.issuer, ORIGIN, p)
    assert.ok(meta.response_types_supported.includes('code'), p)
    assert.ok(meta.registration_endpoint, p)
    assert.equal(meta.code_challenge_methods_supported[0], 'S256', p)
  }
})

test('发现：PRM 三种拼法 authorization_servers 指向根 issuer', async () => {
  for (const p of ['/.well-known/oauth-protected-resource', `/.well-known/oauth-protected-resource/r/${ROOM}`, `/r/${ROOM}/.well-known/oauth-protected-resource`]) {
    const prm = JSON.parse(await (await call(p)).text())
    assert.deepEqual(prm.authorization_servers, [ORIGIN], p)
  }
  // 带房间的路径 PRM resource 精确等于房间 mcp
  const roomPrm = JSON.parse(await (await call(`/.well-known/oauth-protected-resource/r/${ROOM}`)).text())
  assert.equal(roomPrm.resource, `${ORIGIN}/r/${ROOM}/mcp`)
})

// ---- 根 OAuth 全流程（worker 无状态，无需 DO/浏览器）----

const s256 = async (v) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

test('根 OAuth：register→authorize 自动同意→token PKCE 全通过', async () => {
  const reg = await call('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT] }) })
  assert.equal(reg.status, 201)
  const clientId = JSON.parse(await reg.text()).client_id
  const verifier = 'v'.repeat(64)
  const challenge = await s256(verifier)
  const authz = await call(`/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}&code_challenge_method=S256&state=st`)
  assert.equal(authz.status, 302)
  const loc = new URL(authz.headers.get('Location'))
  assert.equal(loc.origin, new URL(REDIRECT).origin)
  assert.equal(loc.searchParams.get('state'), 'st')
  const code = loc.searchParams.get('code')
  const tok = await call('/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: verifier }).toString() })
  assert.equal(tok.status, 200)
  assert.ok(JSON.parse(await tok.text()).access_token)
})

test('根 OAuth：authorize 拒绝未注册 redirect_uri 与缺 PKCE', async () => {
  const reg = await call('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT] }) })
  const clientId = JSON.parse(await reg.text()).client_id
  const badRedirect = await call(`/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=https://evil.test&code_challenge=x&code_challenge_method=S256`)
  assert.equal(badRedirect.status, 400)
  const noPkce = await call(`/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${REDIRECT}`)
  assert.equal(JSON.parse(await noPkce.text()).error_description, 'PKCE S256 required')
})

// ---- /mcp token 校验（worker）+ 转发房间 DO ----

async function getRootToken() {
  const reg = await call('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT] }) })
  const clientId = JSON.parse(await reg.text()).client_id
  const verifier = 'u'.repeat(64)
  const challenge = await s256(verifier)
  const authz = await call(`/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${REDIRECT}&code_challenge=${challenge}&code_challenge_method=S256`)
  const code = new URL(authz.headers.get('Location')).searchParams.get('code')
  const tok = JSON.parse(await (await call('/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: verifier }).toString() })).text())
  return tok.access_token
}

test('/mcp 无 token → 401 + WWW-Authenticate 指向根 PRM；伪造 token → 401', async () => {
  const anon = await call(`/r/${ROOM}/mcp`, { method: 'POST', body: '{}' })
  assert.equal(anon.status, 401)
  assert.match(anon.headers.get('WWW-Authenticate'), new RegExp(`resource_metadata="${ORIGIN}/\\.well-known/oauth-protected-resource"`))
  const forged = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer AAA.BBB' }, body: '{}' })
  assert.equal(forged.status, 401)
})

test('/mcp 有效根 token → worker 校验通过后转发房间 DO', async () => {
  const token = await getRootToken()
  const stub = makeStub(() => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } })))
  const res = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) }, { ROOMS: stub })
  assert.equal(res.status, 200)
  assert.equal(stub.seen.length, 1)
  assert.equal(stub.seen[0].url, 'https://internal/mcp')
})

test('worker：OPTIONS 204、未知 404、缺 ROOMS 的 /mcp 500 rooms-missing', async () => {
  assert.equal((await call(`/r/${ROOM}/mcp`, { method: 'OPTIONS' })).status, 204)
  assert.equal((await call('/nope')).status, 404)
  const token = await getRootToken()
  const noDo = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }, {})
  assert.equal(noDo.status, 500)
  assert.equal(JSON.parse(await noDo.text()).error, 'rooms-missing')
})

// ---- 2.7.55：Grok 静态表头密钥（grok.com Connect Apps 的鉴权方式）----

const staticTokenFor = async (host, room) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${host}::${room}::chat-demo-mcp-static-v1`))
  let bin = ''
  for (const b of new Uint8Array(d)) {
    bin += String.fromCharCode(b)
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

test('/mcp 静态密钥 → 过鉴权并转发 DO；错密钥/别的房间的密钥仍 401', async () => {
  const token = await staticTokenFor('gemini.fur0.com', ROOM)
  const stub = makeStub()
  const res = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }, { ROOMS: stub })
  assert.equal(res.status, 200)
  assert.equal(stub.seen.length, 1)
  const wrong = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}x` }, body: '{}' }, { ROOMS: makeStub() })
  assert.equal(wrong.status, 401)
  const otherRoom = await staticTokenFor('gemini.fur0.com', 'AAAAAAAAAAAAAAAAAAAAAAAAAAA')
  const cross = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${otherRoom}` }, body: '{}' }, { ROOMS: makeStub() })
  assert.equal(cross.status, 401)
})

test('/mcp 表头键 grok（值为裸密钥，无 Bearer）→ 过鉴权并转发；错值/带 Bearer 前缀仍 401', async () => {
  const token = await staticTokenFor('gemini.fur0.com', ROOM)
  const stub = makeStub()
  const res = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { grok: token }, body: '{}' }, { ROOMS: stub })
  assert.equal(res.status, 200)
  assert.equal(stub.seen.length, 1)
  const wrong = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { grok: token.slice(0, 42) + 'x' }, body: '{}' }, { ROOMS: makeStub() })
  assert.equal(wrong.status, 401)
  // 用户若照抄旧教程把 "Bearer " 塞进值里 → 401（值必须是裸密钥）
  const prefixed = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { grok: `Bearer ${token}` }, body: '{}' }, { ROOMS: makeStub() })
  assert.equal(prefixed.status, 401)
  // 空键名大小写不敏感（HTTP 头本就 case-insensitive）
  const upper = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Grok: token }, body: '{}' }, { ROOMS: makeStub() })
  assert.equal(upper.status, 200)
})

test('OPTIONS 预检允许 grok 表头（CORS Access-Control-Allow-Headers）', async () => {
  const res = await call(`/r/${ROOM}/mcp`, { method: 'OPTIONS' })
  assert.equal(res.status, 204)
  assert.match(res.headers.get('Access-Control-Allow-Headers'), /\bgrok\b/)
})

test('/mcp 静态密钥无需 DO 绑定也先过 401 检查（rooms-missing 仅对合法凭据返回 500）', async () => {
  const token = await staticTokenFor('gemini.fur0.com', ROOM)
  const res = await call(`/r/${ROOM}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }, {})
  assert.equal(res.status, 500)
  assert.equal(JSON.parse(await res.text()).error, 'rooms-missing')
})

// ---- 房间 DO：MCP 执行 ----

const makeDo = () => new McpRelay({ storage: { get: async () => undefined, put: async () => {} }, setWebSocketAlarm() {} })

test('DO：initialize 版本协商 + tools/list 三件套', async () => {
  const d = makeDo()
  const init = await d.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
  assert.equal(init.result.protocolVersion, '2025-03-26')
  const list = await d.handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.deepEqual(list.result.tools.map((t) => t.name), [
    'chatdemo_ask',
    'chatdemo_search',
    'sessions_list',
    'sessions_read',
    'sessions_send',
    'tavern_list_characters',
    'tavern_read_character',
    'tavern_chat',
    'vm_exec',
    'helm_refs_search',
    'helm_refs_read',
  ])
})

test('DO：helm_refs_search 读公开 JSON（浏览器离线也可）', async () => {
  const d = makeDo()
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ total: 1, docs: [{ path: 'references/native/frida.md', domain: 'native', title: 'Frida', bytes: 100, text: 'frida hook 内容' }] }), { status: 200 })
  try {
    const out = await d.callSearch({ query: 'frida' })
    assert.equal(JSON.parse(out.content[0].text).hits[0].path, 'references/native/frida.md')
  } finally {
    globalThis.fetch = original
  }
})

test('DO：chatdemo_ask 无浏览器执行器返回业务错误（不崩）', async () => {
  const d = makeDo()
  const out = await d.forwardTool('chatdemo_ask', { prompt: 'x' }, 1)
  assert.equal(out.isError, true)
  assert.match(out.content[0].text, /浏览器执行器未在线/)
})

test('DO：bridge 匹配原始请求 pathname /r/<room>/bridge（B3 回归：曾因只判 ===/bridge 致 404、执行器永远连不上）', async () => {
  const d = new McpRelay({ storage: { get: async () => undefined, put: async () => {} }, setWebSocketAlarm() {} })
  // worker 对 /bridge 转发原始请求，pathname 含房间前缀；无 Upgrade 头应命中 bridge 分支返回 426，而非 404
  const res = await d.fetch(new Request('https://gemini.fur0.com/r/Q_WOtxoeGVYFovLmiIOwkA/bridge', { method: 'GET' }))
  assert.equal(res.status, 426, `期望 426（bridge 分支命中），实得 ${res.status}`)
})
