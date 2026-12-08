import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.50 回归：加密分享算法选择必须刷新后保留。
// 曾因 settings.ts 里硬编码的旧白名单缺 ml-kem-1024/xchacha20/sm4-gcm/hqc-128，
// 用户选了新算法刷新一次就被静默回退成 'none'。
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
})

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

let page = 0
const loadSettings = () => import(`../src/services/settings.ts?page=${++page}`)

const ALGORITHMS = [
  'aes-gcm',
  'rsa-oaep',
  'ecdh-p256',
  'ml-kem-768',
  'ml-kem-1024',
  'xchacha20-poly1305',
  'sm4-gcm',
  'hqc-128',
]

test('every encryption algorithm survives a reload (no stale whitelist)', async () => {
  for (const algorithm of ALGORITHMS) {
    storage.clear()
    storage.set('chat-demo:share-encryption', algorithm)
    const settings = await loadSettings()
    assert.equal(settings.useSettings.getState().shareEncryption, algorithm, algorithm)
  }
})

test('unknown or absent stored value falls back to none', async () => {
  storage.clear()
  storage.set('chat-demo:share-encryption', 'rot13-stream')
  const bad = await loadSettings()
  assert.equal(bad.useSettings.getState().shareEncryption, 'none')
  storage.clear()
  const fresh = await loadSettings()
  assert.equal(fresh.useSettings.getState().shareEncryption, 'none')
})

test('setter round-trip: pick sm4-gcm, reload, still sm4-gcm', async () => {
  storage.clear()
  const first = await loadSettings()
  first.setShareEncryption('sm4-gcm')
  assert.equal(storage.get('chat-demo:share-encryption'), 'sm4-gcm')
  const afterReload = await loadSettings()
  assert.equal(afterReload.useSettings.getState().shareEncryption, 'sm4-gcm')
})

test('shortlink endpoint normalizes and persists across reload', async () => {
  storage.clear()
  const first = await loadSettings()
  first.setShareShortlinkEndpoint('https://short.example.workers.dev///')
  assert.equal(storage.get('chat-demo:share-shortlink-endpoint'), 'https://short.example.workers.dev')
  const afterReload = await loadSettings()
  assert.equal(
    afterReload.useSettings.getState().shareShortlinkEndpoint,
    'https://short.example.workers.dev'
  )
})

test('shortlink endpoint defaults to the deployed service when never set', async () => {
  storage.clear()
  const fresh = await loadSettings()
  assert.equal(fresh.useSettings.getState().shareShortlinkEndpoint, 'https://short.fur0.com')
})

test('2.7.50 upgrade users with stored empty value get the default backfilled', async () => {
  // 升级路径：2.7.50 的 setter 把未填/非法值存成 ''，这类用户必须看到默认服务
  storage.clear()
  storage.set('chat-demo:share-shortlink-endpoint', '')
  const upgraded = await loadSettings()
  assert.equal(upgraded.useSettings.getState().shareShortlinkEndpoint, 'https://short.fur0.com')
  storage.set('chat-demo:share-shortlink-endpoint', 'garbage-not-a-url')
  const invalid = await loadSettings()
  assert.equal(invalid.useSettings.getState().shareShortlinkEndpoint, 'https://short.fur0.com')
})

test('explicitly cleared shortlink endpoint stays cleared across reload', async () => {
  storage.clear()
  const first = await loadSettings()
  first.setShareShortlinkEndpoint('')
  assert.equal(first.useSettings.getState().shareShortlinkEndpoint, '')
  // 哨兵存储：与 2.7.50 遗留的 '' 区分开，不会被回填
  assert.equal(storage.get('chat-demo:share-shortlink-endpoint'), 'off')
  const afterReload = await loadSettings()
  assert.equal(afterReload.useSettings.getState().shareShortlinkEndpoint, '')
})

test('shortlink endpoint rejects non-http(s) origins', async () => {
  storage.clear()
  const first = await loadSettings()
  first.setShareShortlinkEndpoint('javascript:alert(1)')
  assert.equal(first.useSettings.getState().shareShortlinkEndpoint, '')
  first.setShareShortlinkEndpoint('https://evil.example.com/path')
  assert.equal(first.useSettings.getState().shareShortlinkEndpoint, '')
  first.setShareShortlinkEndpoint('http://127.0.0.1:8787')
  assert.equal(first.useSettings.getState().shareShortlinkEndpoint, 'http://127.0.0.1:8787')
})
