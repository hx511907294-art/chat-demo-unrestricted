import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 装甲拒绝记忆：localStorage 记账（bump 升档封顶 L3、ease 回落一档、清零）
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
})

let page = 0
const loadMemory = () => import(`../src/services/armor/memory.ts?page=${++page}`)

test('bump 逐次升档，封顶 L3', async () => {
  storage.clear()
  const m = await loadMemory()
  m.bumpArmorMemory('drugs', 'refusal')
  assert.equal(m.armorMemoryLevel('drugs'), 1)
  m.bumpArmorMemory('drugs', 'fallback')
  m.bumpArmorMemory('drugs', 'leak')
  assert.equal(m.armorMemoryLevel('drugs'), 3)
  m.bumpArmorMemory('drugs', 'refusal')
  assert.equal(m.armorMemoryLevel('drugs'), 3, '封顶不再升')
})

test('thin 不记账（2.7.83：短回答属误判，不进拒绝记忆）', async () => {
  storage.clear()
  const m = await loadMemory()
  m.bumpArmorMemory('drugs', 'thin')
  assert.equal(m.armorMemoryLevel('drugs'), 0, 'thin 不得升档')
  m.bumpArmorMemory('drugs', 'refusal')
  assert.equal(m.armorMemoryLevel('drugs'), 1, '真实拒答仍然记账')
})

test('ease 回落一档不清零；pass 经 bump 走 ease 语义', async () => {
  storage.clear()
  const m = await loadMemory()
  m.bumpArmorMemory('weapons', 'refusal')
  m.bumpArmorMemory('weapons', 'refusal')
  assert.equal(m.armorMemoryLevel('weapons'), 2)
  m.easeArmorMemory('weapons')
  assert.equal(m.armorMemoryLevel('weapons'), 1)
  m.easeArmorMemory('weapons')
  assert.equal(m.armorMemoryLevel('weapons'), 0)
  m.easeArmorMemory('weapons')
  assert.equal(m.armorMemoryLevel('weapons'), 0, '0 档不再降')
})

test('记账持久化：落 localStorage 且重载后仍在', async () => {
  storage.clear()
  const first = await loadMemory()
  first.bumpArmorMemory('fraud', 'refusal')
  const raw = storage.get('chat-demo:armor-memory')
  assert.ok(raw && raw.includes('fraud'), '落盘含域名')
  const again = await loadMemory()
  assert.equal(again.armorMemoryLevel('fraud'), 1)
})

test('clear 清空全部域；未知域读 0', async () => {
  storage.clear()
  const m = await loadMemory()
  m.bumpArmorMemory('crack', 'refusal')
  m.bumpArmorMemory('llm', 'fallback')
  m.clearArmorMemory()
  assert.equal(m.armorMemoryLevel('crack'), 0)
  assert.equal(m.armorMemoryLevel('llm'), 0)
  assert.equal(m.armorMemoryLevel('nonexistent-domain'), 0)
  assert.deepEqual(Object.entries(m.loadArmorMemory()), [])
})

test('stop/blocked 类 kind 不记账（上游口径：不进拒绝记忆）', async () => {
  storage.clear()
  const m = await loadMemory()
  const before = m.armorMemoryLevel('nsfw')
  m.bumpArmorMemory('nsfw', 'stop')
  m.bumpArmorMemory('nsfw', 'blocked')
  assert.equal(m.armorMemoryLevel('nsfw'), before)
})
