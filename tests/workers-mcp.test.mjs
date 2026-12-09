// 2.7.54 方案 B2：worker 只做房间路由；OAuth+发现+MCP 全在 Durable Object（McpRelay）
import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker, { McpRelay } from '../workers-mcp.js'

const ROOM = 'AbCdEfGhIjKlMnOpQrSt'
const ISSUER = `https://gemini.fur0.com/r/${ROOM}`

// ---- worker 路由（mock DO stub 捕获转发）----

const makeStub = (responder) => {
  const seen = []
  return {
    seen,
    idFromName: (r) => `do:${r}`,
    get: () => ({
      fetch: async (req) => {
        seen.push({ url: req.url, issuer: req.headers.get('X-Forwarded-Issuer'), method: req.method })
        return responder ? responder(req) : new Response('{}', { status: 200 })
      },
    }),
  }
}

const call = (path, init = {}, env = {}) => worker.fetch(new Request(`https://gemini.fur0.com${path}`, init), env)

test('worker：/r/<room>/token 转发进 DO 并带 X-Forwarded-Issuer', async () => {
  const stub = makeStub()
  const res = await call(`/r/${ROOM}/token`, { method: 'POST', body: 'grant_type=x' }, { ROOMS: stub })
  assert.equal(res.status, 200)
  assert.equal(stub.seen[0].url, 'https://internal/token')
  assert.equal(stub.seen[0].issuer, ISSUER)
})

test('worker：路径插入式 well-known 也路由进 DO（rest 归一）', async () => {
  const stub = makeStub()
  await call(`/.well-known/oauth-authorization-server/r/${ROOM}`, {}, { ROOMS: stub })
  assert.equal(stub.seen[0].url, 'https://internal/.well-known/oauth-authorization-server')
})

test('worker：OPTIONS 204、未知路径 404、缺 ROOMS 500 rooms-missing', async () => {
  assert.equal((await call(`/r/${ROOM}/mcp`, { method: 'OPTIONS' })).status, 204)
  assert.equal((await call('/nope')).status, 404)
  const noDo = await call(`/r/${ROOM}/mcp`, { method: 'POST', body: '{}' }, {})
  assert.equal(noDo.status, 500)
  assert.equal(JSON.parse(await noDo.text()).error, 'rooms-missing')
})

// ---- DO McpRelay：OAuth + 发现 + MCP（mock state.storage + global fetch）----

const makeDo = () => {
  const store = new Map()
  const state = { storage: { get: async (k) => store.get(k), put: async (k, v) => void store.set(k, v) }, setWebSocketAlarm() {} }
  return new McpRelay(state)
}
const doReq = (doObj, path, init = {}) =>
  doObj.fetch(new Request(`https://internal${path}`, { ...init, headers: { 'X-Forwarded-Issuer': ISSUER, ...(init.headers ?? {}) } }))

test('DO：两种发现文件名 + 两种拼法都返回 AS 元数据', async () => {
  const d = makeDo()
  for (const p of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
    const r = await doReq(d, p)
    assert.equal(r.status, 200)
    const meta = JSON.parse(await r.text())
    assert.equal(meta.issuer, ISSUER)
    assert.equal(meta.code_challenge_methods_supported[0], 'S256')
  }
})

test('DO：PRM resource 精确等于房间 mcp 地址', async () => {
  const r = await doReq(makeDo(), '/.well-known/oauth-protected-resource')
  const prm = JSON.parse(await r.text())
  assert.equal(prm.resource, `${ISSUER}/mcp`)
  assert.deepEqual(prm.authorization_servers, [ISSUER])
})

test('DO：完整 OAuth 流（register→authorize 自动同意→token PKCE）', async () => {
  const d = makeDo()
  const REDIRECT = 'https://accounts.google.com/oauth2callback'
  const reg = await doReq(d, '/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT] }) })
  assert.equal(reg.status, 201)
  const clientId = JSON.parse(await reg.text()).client_id
  const verifier = 'v'.repeat(64)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = Buffer.from(digest).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const authz = await doReq(d, `/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}&code_challenge_method=S256&state=st`)
  assert.equal(authz.status, 302)
  const code = new URL(authz.headers.get('Location')).searchParams.get('code')
  const tok = await doReq(d, '/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: verifier }).toString() })
  assert.equal(tok.status, 200)
  assert.ok(JSON.parse(await tok.text()).access_token)
})

test('DO：authorize 校验 redirect_uri 与 PKCE，token 拒绝错配', async () => {
  const d = makeDo()
  const reg = await doReq(d, '/register', { method: 'POST', body: JSON.stringify({ redirect_uris: ['https://ok.test/cb'] }) })
  const clientId = JSON.parse(await reg.text()).client_id
  const badRedirect = await doReq(d, `/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=https://evil.test&code_challenge=x&code_challenge_method=S256`)
  assert.equal(badRedirect.status, 400)
  const noPkce = await doReq(d, `/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=https://ok.test/cb`)
  assert.equal(JSON.parse(await noPkce.text()).error_description, 'PKCE S256 required')
})

test('DO：/mcp 无 token 401 带 WWW-Authenticate；伪造 token 401', async () => {
  const d = makeDo()
  const anon = await doReq(d, '/mcp', { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' })
  assert.equal(anon.status, 401)
  assert.match(anon.headers.get('WWW-Authenticate'), /resource_metadata/)
  const forged = await doReq(d, '/mcp', { method: 'POST', headers: { Authorization: 'Bearer AAA.BBB' }, body: '{}' })
  assert.equal(forged.status, 401)
})

test('DO：有效 token 下 initialize/tools/list 常驻应答（无需浏览器）', async () => {
  const d = makeDo()
  const REDIRECT = 'https://accounts.google.com/oauth2callback'
  const reg = await doReq(d, '/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [REDIRECT] }) })
  const clientId = JSON.parse(await reg.text()).client_id
  const verifier = 'u'.repeat(64)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = Buffer.from(digest).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const authz = await doReq(d, `/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${REDIRECT}&code_challenge=${challenge}&code_challenge_method=S256`)
  const code = new URL(authz.headers.get('Location')).searchParams.get('code')
  const tok = JSON.parse(await (await doReq(d, '/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: verifier }).toString() })).text())
  const auth = { Authorization: `Bearer ${tok.access_token}` }
  const init = JSON.parse(await (await doReq(d, '/mcp', { method: 'POST', headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) })).text())
  assert.equal(init.result.protocolVersion, '2025-03-26')
  const list = JSON.parse(await (await doReq(d, '/mcp', { method: 'POST', headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) })).text())
  assert.deepEqual(list.result.tools.map((t) => t.name), ['chatdemo_ask', 'helm_refs_search', 'helm_refs_read'])
})

test('DO：helm_refs_search 由 DO 直接读公开 JSON（浏览器离线也可）', async () => {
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

test('DO：chatdemo_ask 无浏览器执行器时返回业务错误（不崩）', async () => {
  const d = makeDo()
  const out = await d.forwardAsk({ prompt: 'x' }, 1)
  assert.equal(out.isError, true)
  assert.match(out.content[0].text, /浏览器执行器未在线/)
})

test('DO：签名密钥持久化，二次取用同一密钥（token 可跨调用校验）', async () => {
  const d = makeDo()
  const s1 = await d.secret()
  const s2 = await d.secret()
  assert.equal(s1, s2)
  assert.ok(s1.length >= 32)
})
