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

const { executeAsk, executeSearch, dispatchToolFrame } = await import('../src/services/mcpBridge/executor.ts')
const {
  bridgeSocketUrl,
  mcpEndpointUrl,
  mcpStaticToken,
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

test('dispatchToolFrame：非 tool 帧忽略，tool 帧交 runTool 并回 result', async () => {
  assert.equal(await dispatchToolFrame({ kind: 'pong' }, { runTool: async () => ({ content: [] }), send: () => {} }), false)
  assert.equal(await dispatchToolFrame({ kind: 'tool' }, { runTool: async () => ({ content: [] }), send: () => {} }), false)
  const sent = []
  const handled = await dispatchToolFrame(
    { kind: 'tool', id: 42, name: 'sessions_list', args: {} },
    { runTool: async (name) => ({ content: [{ type: 'text', text: `ran:${name}` }] }), send: (p) => sent.push(JSON.parse(p)) }
  )
  assert.equal(handled, true)
  assert.equal(sent[0].kind, 'tool')
  assert.equal(sent[0].id, 42)
  assert.equal(sent[0].result.content[0].text, 'ran:sessions_list')
})

test('dispatchToolFrame：runTool 抛错回 error', async () => {
  const sent = []
  await dispatchToolFrame(
    { kind: 'tool', id: 7, name: 'vm_exec', args: { command: 'x' } },
    { runTool: async () => { throw new Error('VM 启动失败') }, send: (p) => sent.push(JSON.parse(p)) }
  )
  assert.equal(sent[0].error.code, -32603)
  assert.match(sent[0].error.message, /VM 启动失败/)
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

test('executeSearch：空 query 报错，正文+来源格式化', async () => {
  assert.equal((await executeSearch({ query: '  ' }, async () => ({ answer: 'x', sources: [] }))).isError, true)
  const out = await executeSearch(
    { query: 'DeepSeek 新闻' },
    async () => ({ answer: '根据搜索结果……', sources: [{ title: 'A站点', url: 'https://a.test/1' }, { title: '', url: 'https://b.test/2' }] })
  )
  assert.match(out.content[0].text, /根据搜索结果/)
  assert.match(out.content[0].text, /- A站点 — https:\/\/a\.test\/1/)
  assert.match(out.content[0].text, /- https:\/\/b\.test\/2 — https:\/\/b\.test\/2/) // 空标题回退 url
})

test('executeAsk：search 帧经 executeSearch 正常回传', async () => {
  const out = await executeSearch({ query: 'q' }, async () => ({ answer: '搜到', sources: [] }))
  assert.match(out.content[0].text, /搜到/)
})

// ---- 2.7.55：Grok 静态密钥（与 worker staticRoomToken 同公式）----

test('mcpStaticToken：host+room 确定性派生，与 worker 端公式逐字节一致', async () => {
  const relay = 'https://gemini.fur0.com'
  const room = 'Q_WOtxoeGVYFovLmiIOwkA'
  const token = await mcpStaticToken({ enabled: true, relay, room, secret: '' })
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${'gemini.fur0.com'}::${room}::chat-demo-mcp-static-v1`))
  let bin = ''
  for (const b of new Uint8Array(d)) {
    bin += String.fromCharCode(b)
  }
  const expect = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  assert.equal(token, expect)
  assert.equal(token.length, 43)
  // 房间号或 host 变化 → 密钥变化；relay 带尾斜杠不影响
  assert.notEqual(token, await mcpStaticToken({ enabled: true, relay, room: 'AAAAAAAAAAAAAAAAAAAAAAAAAAA', secret: '' }))
  assert.equal(await mcpStaticToken({ enabled: true, relay: relay + '/', room, secret: '' }), token)
  assert.equal(await mcpStaticToken({ enabled: true, relay: 'not-a-url', room, secret: '' }), '')
  assert.equal(await mcpStaticToken({ enabled: true, relay, room: '', secret: '' }), '')
})
