// 2.7.54 全前端方案：浏览器内 OAuth 2.1 + MCP 服务器（handleHttp 纯函数）
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const src = new URL('../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src.href) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const target = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
})

const { handleHttp } = await import('../src/services/mcpBridge/server.ts')

const ISSUER = 'https://relay.test/r/AbCdEfGhIjKlMnOpQrSt'
const REDIRECT = 'https://accounts.google.com/oauth2callback'
const refsPayload = {
  total: 2,
  docs: [
    { path: 'references/native/frida.md', domain: 'native', title: 'Frida 插桩手册', bytes: 4096, text: 'Frida hook 示例：Java.perform 替换目标函数。'.repeat(80) },
    { path: 'references/web/xss.md', domain: 'web', title: 'XSS 备忘', bytes: 2048, text: '反射型 XSS payload 变体与 CSP 绕过。' },
  ],
}

let clock = 1_700_000_000_000
const makeDeps = (extra = {}) => ({
  issuer: ISSUER,
  secret: 'unit-relay-secret-0123456789abcdef',
  ask: async (args) => `ANSWER[${args.prompt}]`,
  refs: async () => refsPayload,
  now: () => clock,
  ...extra,
})

const req = (method, path, opts = {}) => ({
  method,
  path,
  query: opts.query ?? {},
  headers: opts.headers ?? {},
  body: opts.body ?? '',
})
const s256 = async (verifier) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const b = new Uint8Array(digest)
  let s = ''
  for (const x of b) {
    s += String.fromCharCode(x)
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// ---- 发现 ----

test('well-known 元数据指向房间 issuer', async () => {
  const deps = makeDeps()
  const as = await handleHttp(deps, req('GET', '/.well-known/oauth-authorization-server'))
  assert.equal(as.status, 200)
  const meta = JSON.parse(as.body)
  assert.equal(meta.issuer, ISSUER)
  assert.equal(meta.registration_endpoint, `${ISSUER}/register`)
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
  const pr = await handleHttp(deps, req('GET', '/.well-known/oauth-protected-resource'))
  const rm = JSON.parse(pr.body)
  assert.equal(rm.resource, `${ISSUER}/mcp`)
  assert.deepEqual(rm.authorization_servers, [ISSUER])
})

// ---- 完整 OAuth 流 ----

const fullAuth = async (deps) => {
  const reg = await handleHttp(deps, req('POST', '/register', { body: JSON.stringify({ client_name: 'Gemini', redirect_uris: [REDIRECT] }) }))
  assert.equal(reg.status, 201)
  const clientId = JSON.parse(reg.body).client_id
  const verifier = 'verifier-' + 'u'.repeat(50)
  const challenge = await s256(verifier)
  const authz = await handleHttp(deps, req('GET', '/authorize', {
    query: { response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, scope: 'mcp', state: 'st1', code_challenge: challenge, code_challenge_method: 'S256' },
  }))
  assert.equal(authz.status, 302)
  const loc = new URL(authz.headers.Location)
  assert.equal(loc.searchParams.get('state'), 'st1')
  const code = loc.searchParams.get('code')
  const tok = await handleHttp(deps, req('POST', '/token', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: verifier }).toString(),
  }))
  assert.equal(tok.status, 200)
  return { clientId, tokens: JSON.parse(tok.body) }
}

test('DCR→authorize(自动同意)→token 全流程可用', async () => {
  const { tokens } = await fullAuth(makeDeps())
  assert.equal(tokens.token_type, 'Bearer')
  assert.ok(tokens.access_token.includes('.'))
})

test('PKCE verifier 错配 → invalid_grant', async () => {
  const deps = makeDeps()
  const reg = await handleHttp(deps, req('POST', '/register', { body: JSON.stringify({ redirect_uris: [REDIRECT] }) }))
  const clientId = JSON.parse(reg.body).client_id
  const challenge = await s256('good-' + 'v'.repeat(50))
  const authz = await handleHttp(deps, req('GET', '/authorize', {
    query: { response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256' },
  }))
  const code = new URL(authz.headers.Location).searchParams.get('code')
  const tok = await handleHttp(deps, req('POST', '/token', {
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: 'wrong-' + 'z'.repeat(50) }).toString(),
  }))
  assert.equal(tok.status, 400)
  assert.equal(JSON.parse(tok.body).error, 'invalid_grant')
})

test('authorize 校验 client_id/redirect_uri/PKCE', async () => {
  const deps = makeDeps()
  const bad = await handleHttp(deps, req('GET', '/authorize', { query: { response_type: 'code', client_id: 'garbage', redirect_uri: REDIRECT } }))
  assert.equal(bad.status, 400)
  const reg = await handleHttp(deps, req('POST', '/register', { body: JSON.stringify({ redirect_uris: [REDIRECT] }) }))
  const clientId = JSON.parse(reg.body).client_id
  const wrongRedirect = await handleHttp(deps, req('GET', '/authorize', {
    query: { response_type: 'code', client_id: clientId, redirect_uri: 'https://evil.test', code_challenge: 'x', code_challenge_method: 'S256' },
  }))
  assert.equal(JSON.parse(wrongRedirect.body).error_description, 'redirect_uri not registered')
})

test('refresh_token 轮换 + CLI key 旁路', async () => {
  const deps = makeDeps()
  const { clientId, tokens } = await fullAuth(deps)
  const refreshed = await handleHttp(deps, req('POST', '/token', {
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: tokens.refresh_token }).toString(),
  }))
  assert.equal(refreshed.status, 200)
  assert.ok(JSON.parse(refreshed.body).access_token.includes('.'))
  const cli = await handleHttp(deps, req('GET', '/token', { query: { key: 'anything' } }))
  assert.equal(cli.status, 200)
  assert.ok(JSON.parse(cli.body).access_token)
  const cliNoKey = await handleHttp(deps, req('GET', '/token', {}))
  assert.equal(cliNoKey.status, 401)
})

// ---- MCP 面 ----

test('/mcp 鉴权：无 token 401、伪造 401、GET 405、OPTIONS 204', async () => {
  const deps = makeDeps()
  const anon = await handleHttp(deps, req('POST', '/mcp', { body: '{}' }))
  assert.equal(anon.status, 401)
  const forged = await handleHttp(deps, req('POST', '/mcp', { headers: { authorization: 'Bearer AAA.BBB' }, body: '{}' }))
  assert.equal(forged.status, 401)
  const get = await handleHttp(deps, req('GET', '/mcp'))
  assert.equal(get.status, 405)
  const opt = await handleHttp(deps, req('OPTIONS', '/mcp'))
  assert.equal(opt.status, 204)
})

test('initialize 版本协商 + tools/list 三件套 + notification 202', async () => {
  const deps = makeDeps()
  const { tokens } = await fullAuth(deps)
  const auth = { authorization: `Bearer ${tokens.access_token}` }
  const init = await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) }))
  assert.equal(JSON.parse(init.body).result.protocolVersion, '2025-03-26')
  const newer = await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }) }))
  assert.equal(JSON.parse(newer.body).result.protocolVersion, '2025-06-18')
  const list = JSON.parse((await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }) }))).body)
  assert.deepEqual(list.result.tools.map((x) => x.name), ['chatdemo_ask', 'helm_refs_search', 'helm_refs_read'])
  const note = await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }))
  assert.equal(note.status, 202)
  const unknown = JSON.parse((await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tasks/get' }) }))).body)
  assert.equal(unknown.error.code, -32601)
})

test('chatdemo_ask 调本地 ask 执行', async () => {
  const deps = makeDeps()
  const { tokens } = await fullAuth(deps)
  const auth = { authorization: `Bearer ${tokens.access_token}` }
  const out = JSON.parse((await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'chatdemo_ask', arguments: { prompt: '讲讲 GOT 覆写' } } }) }))).body)
  assert.equal(out.result.content[0].text, 'ANSWER[讲讲 GOT 覆写]')
})

test('helm_refs_search/read 命中、域过滤、截断、未知路径', async () => {
  const deps = makeDeps()
  const { tokens } = await fullAuth(deps)
  const auth = { authorization: `Bearer ${tokens.access_token}` }
  const call = async (name, args) => JSON.parse((await handleHttp(deps, req('POST', '/mcp', { headers: auth, body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }) }))).body).result
  const search = await call('helm_refs_search', { query: 'frida' })
  const parsed = JSON.parse(search.content[0].text)
  assert.equal(parsed.total, 2)
  assert.equal(parsed.hits[0].path, 'references/native/frida.md')
  const byDomain = JSON.parse((await call('helm_refs_search', { query: 'payload', domain: 'web' })).content[0].text)
  assert.equal(byDomain.hits[0].path, 'references/web/xss.md')
  const read = await call('helm_refs_read', { path: 'references/native/frida.md', max_chars: 40 })
  assert.match(read.content[0].text, /截断，全文 4096 字节/)
  const missing = await call('helm_refs_read', { path: 'references/nope.md' })
  assert.equal(missing.isError, true)
})

test('ask 抛错被兜底为工具错误（不 500）', async () => {
  const deps = makeDeps({ ask: async () => { throw new Error('上游炸了') } })
  const { tokens } = await fullAuth(deps)
  const out = JSON.parse((await handleHttp(deps, req('POST', '/mcp', { headers: { authorization: `Bearer ${tokens.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chatdemo_ask', arguments: { prompt: 'x' } } }) }))).body)
  assert.equal(out.result.isError, true)
  assert.match(out.result.content[0].text, /上游炸了/)
})

test('过期 token 被拒（时间前进）', async () => {
  const deps = makeDeps()
  const { tokens } = await fullAuth(deps)
  clock += 2 * 3600 * 1000 // 前进 2 小时，access(1h) 过期
  const out = await handleHttp(deps, req('POST', '/mcp', { headers: { authorization: `Bearer ${tokens.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) }))
  assert.equal(out.status, 401)
})
