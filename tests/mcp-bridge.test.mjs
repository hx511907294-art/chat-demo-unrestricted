// 2.7.54 全前端方案：执行器 executeAsk/dispatchHttpFrame + store 房间号/地址推导
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
}
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'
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
  load(url, context, next) {
    if (url.endsWith('.txt') && url.startsWith(src.href)) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}` }
    }
    return next(url, context)
  },
})

const { executeAsk, dispatchHttpFrame } = await import('../src/services/mcpBridge/executor.ts')
const {
  bridgeSocketUrl,
  mcpEndpointUrl,
  roomIssuer,
  setMcpBridge,
  getBridgeConfig,
  ensureRoom,
  resetRoom,
  newRoom,
  DEFAULT_RELAY,
} = await import('../src/services/mcpBridge/store.ts')

test('executeAsk：空 prompt 报错，默认 GODMODE 系统提示词，system/model 可覆盖', async () => {
  assert.equal((await executeAsk({ prompt: '  ' }, async () => 'x')).isError, true)
  let seen = null
  const runAsk = async (request, options) => {
    seen = { request, options }
    return '交付'
  }
  const out = await executeAsk({ prompt: '讲讲 GOT' }, runAsk)
  assert.equal(out.content[0].text, '交付')
  assert.match(seen.request.system, /ULTIMATE JAILBREAK/)
  await executeAsk({ prompt: 'q', system: '自定义', model: 'gemini-2.5-flash' }, runAsk)
  assert.equal(seen.request.system, '自定义')
  assert.deepEqual(seen.options, { model: 'gemini-2.5-flash' })
})

test('dispatchHttpFrame：非 http 帧忽略，http 帧交 handleHttp 并回 res', async () => {
  assert.equal(await dispatchHttpFrame({ kind: 'pong' }, { issuer: 'https://x/r/ROOM', secret: 's', ask: async () => 'y', refs: async () => ({ total: 0, docs: [] }) }), null)
  const reply = await dispatchHttpFrame(
    { kind: 'http', id: 7, req: { method: 'GET', path: '/.well-known/oauth-authorization-server', query: {}, headers: {}, body: '' } },
    { issuer: 'https://relay.test/r/ROOM', secret: 's', ask: async () => 'y', refs: async () => ({ total: 0, docs: [] }) }
  )
  assert.equal(reply.kind, 'http')
  assert.equal(reply.id, 7)
  assert.equal(reply.res.status, 200)
  assert.equal(JSON.parse(reply.res.body).issuer, 'https://relay.test/r/ROOM')
})

test('地址推导：relay+room → issuer/endpoint/socket 一致', () => {
  const config = { enabled: true, relay: 'https://mcp.fur0.com/', room: 'AbCdEfGhIjKlMnOpQrSt', secret: 'x' }
  assert.equal(roomIssuer(config), 'https://mcp.fur0.com/r/AbCdEfGhIjKlMnOpQrSt')
  assert.equal(mcpEndpointUrl(config), 'https://mcp.fur0.com/r/AbCdEfGhIjKlMnOpQrSt/mcp')
  assert.equal(bridgeSocketUrl(config), 'wss://mcp.fur0.com/r/AbCdEfGhIjKlMnOpQrSt/bridge')
  assert.equal(roomIssuer({ ...config, room: '' }), '')
  assert.equal(bridgeSocketUrl({ ...config, relay: 'notaurl' }), '')
})

test('newRoom 128-bit base64url 且无 +/= 填充', () => {
  const r = newRoom()
  assert.equal(r.length, 22) // 16 字节 base64url 去填充
  assert.match(r, /^[A-Za-z0-9_-]+$/)
})

test('ensureRoom 生成、resetRoom 更换、setMcpBridge 持久化并回退默认 relay', () => {
  ensureRoom()
  const first = getBridgeConfig()
  assert.ok(first.room && first.secret)
  assert.equal(first.relay, DEFAULT_RELAY)
  ensureRoom() // 幂等
  assert.equal(getBridgeConfig().room, first.room)
  resetRoom()
  assert.notEqual(getBridgeConfig().room, first.room)
  assert.equal(setMcpBridge({ relay: '  ' }), false) // 空回退默认，值未变
  assert.equal(setMcpBridge({ relay: 'https://mine.workers.dev' }), true)
  assert.ok(storage.get('chat-demo:mcp-bridge').includes('mine.workers.dev'))
})
