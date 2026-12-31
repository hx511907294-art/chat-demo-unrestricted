// 2.7.83 回归锁：Search API 不得把「别家签发的 Key」发到 DeepSeek 官方端点
//
// 缺陷（审计 P0）：runSearch 用裸 globalThis.fetch 直连 `${API_ORIGIN}/v1/tools/search`，
// 绕过了 transport.request 的官方端点守卫；调用方传的是「生效 Key」，而自定义提供商下
// 生效 Key 就是 otherApiKey —— 凭据外泄 + 必然 401。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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
  load(url, context, next) {
    if (url.startsWith(src.href) && url.endsWith('.txt')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`,
      }
    }
    return next(url, context)
  },
})

const storage = new Map()
globalThis.localStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size
  },
}
globalThis.window = globalThis
globalThis.window.location = { origin: 'https://x.dev', pathname: '/' }
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const api = await import('../src/services/api/searchApi.ts')
const { useSettings } = await import('../src/services/settings.ts')

let calls = 0
globalThis.fetch = async () => {
  calls += 1
  return { ok: true, status: 200, json: async () => ({}) }
}

const setProvider = (apiProvider, officialApiKey) =>
  useSettings.setState({ apiProvider, officialApiKey, otherApiKey: 'sk-other-provider' })

test('自定义提供商下不发请求：别家 Key 不得进官方端点', async () => {
  setProvider('other', 'sk-official')
  calls = 0
  await assert.rejects(
    () => api.runSearch('sk-other-provider', { query: 'q' }),
    (error) => error instanceof api.SearchApiError && error.status === 403
  )
  assert.equal(calls, 0, '真实网络路径必须被守卫拦住，一次 fetch 都不能发')
})

test('官方提供商但用的不是官方 Key：同样不发请求', async () => {
  setProvider('deepseek', 'sk-official')
  calls = 0
  await assert.rejects(
    () => api.runSearch('sk-someone-else', { query: 'q' }),
    (error) => error instanceof api.SearchApiError && error.status === 403
  )
  assert.equal(calls, 0)
})

test('官方提供商 + 官方 Key：正常放行', async () => {
  setProvider('deepseek', 'sk-official')
  calls = 0
  // 响应体形状不是本测试关心的事：只断言守卫放行、请求真的发出去了。
  let failure
  await api.runSearch('sk-official', { query: 'q' }).catch((error) => {
    failure = error
  })
  const state = useSettings.getState()
  assert.equal(
    calls,
    1,
    `守卫放行后应当发出一次请求；实际拒绝=${failure?.name}/${failure?.status}/${failure?.message}；` +
      `当时 state.apiProvider=${state.apiProvider} officialApiKey=${JSON.stringify(state.officialApiKey)}`
  )
})

test('注入 fetchImpl 的调用不受守卫影响（既有单测与离线调用口径不变）', async () => {
  setProvider('other', 'sk-official')
  let injected = 0
  await api
    .runSearch('sk-anything', { query: 'q' }, {
      fetchImpl: async () => {
        injected += 1
        return { ok: true, status: 200, json: async () => ({}) }
      },
    })
    .catch(() => undefined)
  assert.equal(injected, 1)
})

test('缺 Key 仍是 401，不被守卫改写状态码', async () => {
  setProvider('deepseek', 'sk-official')
  await assert.rejects(
    () => api.runSearch('   ', { query: 'q' }),
    (error) => error instanceof api.SearchApiError && error.status === 401
  )
})

test('接线：两个调用方都改用官方 Key / 官方提供商', () => {
  const panel = readFileSync(new URL('components/beta/SearchEnginePanel.tsx', src), 'utf8')
  assert.match(panel, /state\.officialApiKey/, '面板必须用官方 Key')
  assert.match(panel, /apiProvider === 'deepseek'/, '面板必须校验提供商')
  assert.ok(!/state\.apiKey \?\? ''/.test(panel), '面板不该再用「生效 Key」')

  const tools = readFileSync(new URL('services/mcpBridge/appTools.ts', src), 'utf8')
  assert.match(tools, /state\.apiProvider !== 'deepseek'/, 'MCP 图搜工具必须校验提供商')
  assert.match(tools, /state\.officialApiKey/, 'MCP 图搜工具必须用官方 Key')

  const search = readFileSync(new URL('services/api/searchApi.ts', src), 'utf8')
  assert.match(search, /requireOfficialProvider/, 'runSearch 必须复用官方端点守卫')
})
