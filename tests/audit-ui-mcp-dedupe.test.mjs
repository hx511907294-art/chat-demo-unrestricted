import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.83 回归锁 [P1-4]：MCP 工具名去重不能死循环（src/services/agent/mcp/store.ts）。
// 旧实现 `${base}__2`.slice(0, 64) 在 base 已达 64 字符时恒等于 base，while 永不退出。
const src = new URL('../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(src.href) &&
      specifier.startsWith('.') &&
      specifier.endsWith('.js')
    ) {
      const target = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
})

// ---------- localStorage stub ----------

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
  configurable: true,
})

const {
  useMcp,
  connectServer,
  disconnectServer,
  mcpAgentTools,
  mcpToolId,
  uniqueMcpToolId,
  mcpServerState,
  callMcpTool,
  MCP_TOOL_PREFIX,
} = await import('../src/services/agent/mcp/store.ts')

// ---------- 假 MCP 服务器（JSON-RPC 往返） ----------

const headersOf = (extra = {}) => {
  const map = {}
  for (const [key, value] of Object.entries(extra)) {
    map[String(key).toLowerCase()] = value
  }
  return { get: (key) => map[String(key).toLowerCase()] ?? null }
}

const jsonResponse = (payload, { headers = {} } = {}) => ({
  ok: true,
  status: 200,
  headers: headersOf({ 'content-type': 'application/json', ...headers }),
  json: async () => payload,
  text: async () => JSON.stringify(payload),
  body: null,
})

const accepted = () => ({
  ok: true,
  status: 202,
  headers: headersOf(),
  json: async () => ({}),
  text: async () => '',
  body: null,
})

const mockMcp = (tools) => {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const payload = typeof init.body === 'string' && init.body !== '' ? JSON.parse(init.body) : null
    calls.push({ url, init, payload })
    if (!payload || typeof payload.method !== 'string' || payload.id === undefined) {
      return accepted()
    }
    if (payload.method === 'initialize') {
      return jsonResponse(
        {
          jsonrpc: '2.0',
          id: payload.id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: { name: 'mock-mcp', version: '9.9.9' },
            capabilities: { tools: {} },
          },
        },
        { headers: { 'mcp-session-id': 'sess-42' } }
      )
    }
    if (payload.method === 'tools/list') {
      return jsonResponse({ jsonrpc: '2.0', id: payload.id, result: { tools } })
    }
    if (payload.method === 'tools/call') {
      return jsonResponse({
        jsonrpc: '2.0',
        id: payload.id,
        result: { content: [{ type: 'text', text: `ok:${payload.params.name}` }] },
      })
    }
    return jsonResponse({
      jsonrpc: '2.0',
      id: payload.id,
      error: { code: -32601, message: 'method not found' },
    })
  }
  return { fetchImpl, calls }
}

const tool = (name) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })

const connectWith = async (serverId, tools) => {
  useMcp.setState({
    servers: [
      {
        id: serverId,
        name: serverId,
        url: 'https://mcp.example.com/mcp',
        transport: 'http',
        enabled: true,
      },
    ],
    states: {},
  })
  const mock = mockMcp(tools)
  await connectServer(serverId, { fetchImpl: mock.fetchImpl })
  const ids = mcpAgentTools().map((item) => item.id)
  return { ids, mock }
}

// ---------- 纯函数：去重候选 ----------

test('mcpToolId 命名与 64 字符钳制不变', () => {
  assert.equal(mcpToolId('srv-1', 'fs/read'), 'mcp__srv-1__fs_read')
  assert.equal(mcpToolId('srv-1', 'a.b?c'), 'mcp__srv-1__a_b_c')
  // slug 先钳到 40 字符：5 + 40 + 2 + 40 = 87 → 再钳到 64（前缀 47 字符 + 17 个 t）
  const long = mcpToolId('s'.repeat(40), 't'.repeat(60))
  assert.equal(long.length, 64)
  assert.equal(long, `${MCP_TOOL_PREFIX}${'s'.repeat(40)}__${'t'.repeat(17)}`)
})

test('uniqueMcpToolId：未占用原样返回，占用则补后缀且总长 ≤ 64', () => {
  const base = mcpToolId('srv-1', 'echo')
  assert.equal(uniqueMcpToolId(base, new Set()), base)
  assert.equal(uniqueMcpToolId(base, new Set([base])), `${base}__2`)
  assert.equal(uniqueMcpToolId(base, new Set([base, `${base}__2`])), `${base}__3`)

  const full = 'x'.repeat(64)
  const second = uniqueMcpToolId(full, new Set([full]))
  assert.notEqual(second, full, 'base 已满 64 字符时候选不能退化回 base（旧实现死循环点）')
  assert.ok(second.length <= 64, `候选长度 ${second.length} 超过 64`)
  assert.equal(second, `${'x'.repeat(61)}__2`)
  const third = uniqueMcpToolId(full, new Set([full, second]))
  assert.notEqual(third, second)
  assert.ok(third.length <= 64)
  assert.equal(new Set([full, second, third]).size, 3)
})

test('uniqueMcpToolId：base 自身以 __2 结尾也不会退化回 base', () => {
  const base = `${'y'.repeat(61)}__2`
  assert.equal(base.length, 64)
  const next = uniqueMcpToolId(base, new Set([base]))
  assert.notEqual(next, base)
  assert.ok(next.length <= 64)
})

test('uniqueMcpToolId：候选全被占用时返回 null（有上限，不死循环）', () => {
  const base = 'z'.repeat(64)
  const taken = new Set([base])
  for (let index = 2; index <= 400; index += 1) {
    const suffix = `__${index}`
    taken.add(`${base.slice(0, Math.max(0, 64 - suffix.length))}${suffix}`)
    taken.add(`${base}${suffix}`.slice(0, 64))
    taken.add(`${base.slice(0, 59)}${suffix}`)
  }
  assert.equal(uniqueMcpToolId(base, taken), null)
})

// ---------- 端到端：slug 前 64 字符相同的两个工具 ----------

test('两个 slug 前 64 字符相同的工具：id 唯一、长度 ≤ 64、仍能路由到原始工具名', async () => {
  const serverId = 's'.repeat(40)
  const names = [`${'a'.repeat(40)}1`, `${'a'.repeat(40)}2`, `${'a'.repeat(40)}3`]
  const base = mcpToolId(serverId, names[0])
  assert.equal(base.length, 64, '前置条件：base 正好顶满 64 字符')
  assert.equal(mcpToolId(serverId, names[1]), base)
  assert.equal(mcpToolId(serverId, names[2]), base)

  const { ids, mock } = await connectWith(
    serverId,
    names.map((name) => tool(name))
  )
  assert.equal(ids.length, 3, '三个工具都要注册成功（旧实现在这里死循环）')
  assert.equal(new Set(ids).size, 3, `工具名要互不重复：${ids.join(', ')}`)
  for (const id of ids) {
    assert.ok(id.length <= 64, `id 长度 ${id.length} 超过 64：${id}`)
    assert.ok(id.startsWith(`${MCP_TOOL_PREFIX}${serverId}__`))
  }
  assert.equal(ids[0], base, '首个工具保持原 id')
  assert.equal(ids[1], `${base.slice(0, 61)}__2`)
  assert.equal(ids[2], `${base.slice(0, 61)}__3`)
  assert.equal(mcpServerState(serverId).status, 'ready')
  assert.equal(mcpServerState(serverId).truncated, undefined, '没有工具被截断')

  const routed = await Promise.all(ids.map((id) => callMcpTool(id, {})))
  for (const [index, result] of routed.entries()) {
    assert.notEqual(result.isError, true)
    assert.equal(result.content, `ok:${names[index]}`)
  }
  const sentNames = mock.calls
    .filter((call) => call.payload?.method === 'tools/call')
    .map((call) => call.payload.params.name)
  assert.deepEqual(sentNames.sort(), [...names].sort(), '下发的原始工具名要保留')
  disconnectServer(serverId)
})

test('普通同名冲突仍按 __2 递增（不回归）', async () => {
  const serverId = 'srv-dedupe'
  const { ids, mock } = await connectWith(serverId, [tool('a/b'), tool('a_b')])
  assert.equal(ids.length, 2)
  assert.equal(new Set(ids).size, 2)
  assert.ok(ids.includes('mcp__srv-dedupe__a_b'))
  assert.ok(ids.includes('mcp__srv-dedupe__a_b__2'))
  await Promise.all(ids.map((id) => callMcpTool(id, {})))
  const sentNames = mock.calls
    .filter((call) => call.payload?.method === 'tools/call')
    .map((call) => call.payload.params.name)
  assert.deepEqual(sentNames.sort(), ['a/b', 'a_b'], '下发的原始工具名要保留')
  disconnectServer(serverId)
})
