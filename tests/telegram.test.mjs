// 2.7.56 Telegram Mini App 适配：云同步编解码、扫码解析、?open= 深链、返回栈联动、能力位
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size
  },
}
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'
// 深链测试需要一个可编排的 window；先给最小壳，具体用例覆写字段
globalThis.window = {
  location: { origin: 'https://chat-unrestricted.fur0.com', pathname: '/', search: '', hash: '', href: 'https://chat-unrestricted.fur0.com/' },
  history: { replaceState(_s, _t, url) {
    const u = new URL(url, 'https://chat-unrestricted.fur0.com/')
    globalThis.window.location.search = u.search
    globalThis.window.location.pathname = u.pathname
  } },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}
const src = new URL('../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src.href) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const target = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      const tsx = new URL(specifier.replace(/\.js$/, '.tsx'), context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
      if (existsSync(tsx)) {
        return next(tsx.href, context)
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

const { encodeSettingsBlob, decodeSettingsBlob, collectLocalSettings, CLOUD_EXCLUDED, CHUNK_SIZE } =
  await import('../src/services/telegram/cloudSync.ts')
const { parseKeyFromQr } = await import('../src/services/telegram/actions.ts')
const { vmDeepLink, consumeOpenParam, __resetOpenParamForTest } = await import('../src/services/telegram/vmJump.ts')
const { tgCaps, isTelegramApp } = await import('../src/services/telegram/sdk.ts')
const { registerBackHandler, backStackDepth, subscribeBackStack, fireNativeBack } =
  await import('../src/services/nativeBack.ts')

// ---- 云同步编解码 ----

test('encode/decode 往返一致（含中文与转义字符）', () => {
  const map = {
    'chat-demo:locale': '"zh-CN"',
    'chat-demo:system-prompt': JSON.stringify({ text: '他说："\\\\"引号\\\\\\" 换行\\n' }),
    'chat-demo:snippets': JSON.stringify([{ id: 'a', label: '标签', text: '内容,含逗号"与引号' }]),
  }
  const items = encodeSettingsBlob(map, 1234567890)
  const decoded = decodeSettingsBlob(items)
  assert.ok(decoded)
  assert.deepEqual(decoded.map, map)
  assert.equal(decoded.stamp, 1234567890)
})

test('超长 JSON 分块：每块 ≤ CHUNK_SIZE，count 正确', () => {
  const big = 'x'.repeat(CHUNK_SIZE * 3 + 17)
  const items = encodeSettingsBlob({ 'chat-demo:big': big }, 1)
  const decoded = decodeSettingsBlob(items)
  assert.ok(decoded)
  assert.equal(decoded.map['chat-demo:big'], big)
  assert.equal(Number(items['cd:count']), Math.ceil(JSON.stringify({ 'chat-demo:big': big }).length / CHUNK_SIZE))
  for (const [key, value] of Object.entries(items)) {
    if (key.startsWith('cd:') && key !== 'cd:count' && key !== 'cd:stamp') {
      assert.ok(value.length <= CHUNK_SIZE, key)
    }
  }
})

test('decode 拒绝畸形：缺块 / 非对象 / 无 stamp', () => {
  assert.equal(decodeSettingsBlob({ 'cd:count': '2', 'cd:stamp': '1', 'cd:0': '{}' }), null)
  assert.equal(decodeSettingsBlob({ 'cd:count': '1', 'cd:stamp': '1', 'cd:0': '[1,2]' }), null)
  assert.equal(decodeSettingsBlob({ 'cd:count': '1', 'cd:0': '"a"' }), null)
})

test('collectLocalSettings 排除密钥类键', () => {
  storage.clear()
  storage.set('chat-demo:api-key', 'sk-secret')
  storage.set('chat-demo:other-api-key', 'sk-other')
  storage.set('chat-demo:mcp-bridge', '{"room":"secret"}')
  storage.set('chat-demo:tg-cloud-stamp', '42')
  storage.set('chat-demo:locale', '"zh-CN"')
  storage.set('unrelated:key', 'x')
  const map = collectLocalSettings(globalThis.localStorage)
  assert.deepEqual(Object.keys(map), ['chat-demo:locale'])
  assert.ok(CLOUD_EXCLUDED.includes('chat-demo:api-key'))
})

// ---- 扫码解析 ----

test('parseKeyFromQr：裸密钥 / URL 参数 / 垃圾输入', () => {
  assert.equal(parseKeyFromQr('sk-abcdefghijklmnopqrstuvwxyz'), 'sk-abcdefghijklmnopqrstuvwxyz')
  assert.equal(parseKeyFromQr('  https://example.com/setup?key=sk-1234567890abcdef  '), 'sk-1234567890abcdef')
  assert.equal(parseKeyFromQr('https://example.com/setup?token=sk-tokenvalue123456'), 'sk-tokenvalue123456')
  assert.equal(parseKeyFromQr('https://example.com/nokey'), null)
  assert.equal(parseKeyFromQr('short'), null)
  assert.equal(parseKeyFromQr('has space in it 1234567890'), null)
  assert.equal(parseKeyFromQr(null), null)
})

// ---- ?open= 深链 ----

test('vmDeepLink 指向站点根 + open 参数', () => {
  assert.match(vmDeepLink('webvm'), /^https:.*\?open=webvm$/)
  assert.match(vmDeepLink('unkernel'), /\?open=unkernel$/)
})

test('consumeOpenParam：识别合法值、清地址栏、只消费一次', () => {
  __resetOpenParamForTest()
  globalThis.window.location.search = '?open=webvm&keep=1'
  assert.equal(consumeOpenParam(), 'webvm')
  assert.equal(globalThis.window.location.search, '?keep=1')
  // 第二次不再消费
  globalThis.window.location.search = '?open=unkernel'
  assert.equal(consumeOpenParam(), null)
  __resetOpenParamForTest()
  globalThis.window.location.search = '?open=bogus'
  assert.equal(consumeOpenParam(), null)
  __resetOpenParamForTest()
  globalThis.window.location.search = ''
  assert.equal(consumeOpenParam(), null)
})

// ---- SDK 缺失时的能力位（node 无 Telegram 注入）----

test('tgCaps：无 SDK 时云同步/托管/下载等全 false，容器判定为 false', () => {
  const caps = tgCaps()
  assert.equal(caps.cloudSync, false)
  assert.equal(caps.secureKey, false)
  assert.equal(caps.nativeDownload, false)
  assert.equal(caps.qrScan, false)
  assert.equal(caps.haptic, false)
  assert.equal(caps.backButton, false)
  assert.equal(isTelegramApp(), false)
})

// ---- 返回栈：深度与订阅（Telegram BackButton 依赖）----

test('backStackDepth/subscribeBackStack 随注册注销联动', () => {
  const events = []
  const offSub = subscribeBackStack(() => events.push(backStackDepth()))
  assert.equal(backStackDepth(), 0)
  const off1 = registerBackHandler(() => true)
  assert.deepEqual(events, [1])
  const off2 = registerBackHandler(() => true)
  assert.equal(backStackDepth(), 2)
  // 倒序消费：后注册者先弹
  assert.equal(fireNativeBack(), true)
  off2()
  off1()
  assert.equal(backStackDepth(), 0)
  offSub()
})

// 2.7.57：Telegram 容器持久化判定（WebView 恒拒绝 persist()，须与临时失败区分）
const { interpretPersistOutcome } = await import('../src/services/workspace/opfs.ts')

test('interpretPersistOutcome：真实状态优先，容器失败单列一支', () => {
  assert.equal(interpretPersistOutcome(true, false, true), 'granted')
  assert.equal(interpretPersistOutcome(false, true, false), 'granted')
  assert.equal(interpretPersistOutcome(false, false, true), 'container-unsupported')
  assert.equal(interpretPersistOutcome(false, false, false), 'denied')
})
