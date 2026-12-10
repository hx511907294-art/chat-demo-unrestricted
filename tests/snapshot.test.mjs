// issue #20 全量快照：ZIP 编解码纯函数、凭据键保护
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { unzip } from 'fflate'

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
globalThis.window = {
  location: { origin: 'https://chat-unrestricted.fur0.com', pathname: '/', search: '', hash: '' },
  history: { replaceState() {} },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}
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
    if ((url.endsWith('.txt') || url.endsWith('.md')) && url.startsWith(new URL('../', import.meta.url).href)) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}` }
    }
    return next(url, context)
  },
})

const { buildSnapshotZip, applySnapshotSettings, CREDENTIAL_KEYS, SNAPSHOT_KIND } =
  await import('../src/services/snapshot.ts')

const unzipTo = (bytes) =>
  new Promise((resolve, reject) => {
    unzip(bytes, (error, data) => (error ? reject(error) : resolve(data)))
  })

test('buildSnapshotZip：四部件齐备且逐字节还原', async () => {
  const meta = { kind: SNAPSHOT_KIND, version: 1, createdAt: '2026-12-10', includeKeys: false }
  const settings = { 'chat-demo:locale': '"zh-CN"', 'chat-demo:temperature': '1.2' }
  const bytes = await buildSnapshotZip({
    meta,
    settings,
    workspaceJson: '{"kind":"chat-demo-workspace","version":2,"files":[]}',
    chatsZip: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]),
  })
  const entries = await unzipTo(bytes)
  assert.deepEqual(Object.keys(entries).sort(), ['chats.zip', 'settings.json', 'snapshot.json', 'workspace.json'])
  assert.deepEqual(JSON.parse(new TextDecoder().decode(entries['settings.json'])), settings)
  assert.equal(JSON.parse(new TextDecoder().decode(entries['snapshot.json'])).kind, SNAPSHOT_KIND)
  assert.deepEqual([...entries['chats.zip']].slice(0, 7), [0x50, 0x4b, 0x03, 0x04, 1, 2, 3])
})

test('applySnapshotSettings：替换非凭据键、保留本机独有凭据、写入快照全部键', () => {
  storage.clear()
  storage.set('chat-demo:api-key', 'sk-local')
  storage.set('chat-demo:mcp-bridge', '{"room":"local"}')
  storage.set('chat-demo:temperature', '0.7')
  storage.set('chat-demo:gone-in-snapshot', 'x')
  storage.set('unrelated:key', 'keep-me')
  const snapshot = {
    'chat-demo:locale': '"en-US"',
    'chat-demo:temperature': '1.9',
    'chat-demo:snippets': '[{"id":"a","label":"L","text":"T"}]',
  }
  const { written, removed } = applySnapshotSettings(snapshot, globalThis.localStorage)
  assert.equal(written, 3)
  // gone-in-snapshot 被删；两个凭据键即便快照没带也保留
  assert.equal(removed, 1)
  assert.equal(storage.get('chat-demo:gone-in-snapshot'), undefined)
  assert.equal(storage.get('chat-demo:api-key'), 'sk-local')
  assert.equal(storage.get('chat-demo:mcp-bridge'), '{"room":"local"}')
  assert.equal(storage.get('unrelated:key'), 'keep-me')
  assert.equal(storage.get('chat-demo:temperature'), '1.9')
})

test('CREDENTIAL_KEYS 覆盖三项凭据', () => {
  assert.deepEqual(
    [...CREDENTIAL_KEYS].sort(),
    ['chat-demo:api-key', 'chat-demo:mcp-bridge', 'chat-demo:other-api-key'],
  )
})
