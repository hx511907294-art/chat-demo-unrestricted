import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.83 回归锁 [P1-2]：世界书条目 id 全链路去重——ST 导出允许 uid 重复（数字 0 与
// 字符串 "0" 也是同一个 id），旧实现「改一条改两条、删一条删两条」，激活去重还会吞掉后一条。
// 覆盖：解析入口（stworldbook.ts）、落库入口（tavernStore.ts）、编辑页回写（TavernView.tsx 源码锚点）。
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

// ---------- localStorage stub（tavernStore 模块初始化会读） ----------

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
    clear: () => storage.clear(),
  },
  configurable: true,
})

const { parseStWorldbook, loreBookToSt, dedupeLoreEntryIds } = await import(
  '../src/services/tavern/stworldbook.ts'
)
const { matchLore } = await import('../src/services/tavern/worldbook.ts')
const { normalizeBookInput, useTavern } = await import('../src/services/tavern/tavernStore.ts')

const stEntry = (uid, content, extra = {}) => ({
  uid,
  keys: ['room'],
  comment: content,
  content,
  enabled: true,
  ...extra,
})

// ---------- 解析入口 ----------

test('两个相同 uid（数字 0 与字符串 "0"）都能导入且 id 唯一', () => {
  const book = parseStWorldbook({
    name: 'W',
    entries: [stEntry(0, '第一条'), stEntry('0', '第二条')],
  })
  assert.ok(book)
  assert.equal(book.entries.length, 2, '两条都要保留')
  assert.deepEqual(
    book.entries.map((entry) => entry.content),
    ['第一条', '第二条'],
    '顺序与内容不变'
  )
  assert.equal(book.entries[0].id, '0', '首个出现的条目保持原 id')
  assert.notEqual(book.entries[0].id, book.entries[1].id)
  assert.equal(book.entries[1].id, '0-2')
})

test('重复者补唯一后缀，仍受 40 字符上限约束', () => {
  const uid = 'u'.repeat(40)
  const book = parseStWorldbook({
    name: 'W',
    entries: [stEntry(uid, 'a'), stEntry(uid, 'b'), stEntry(uid, 'c')],
  })
  const ids = book.entries.map((entry) => entry.id)
  assert.equal(new Set(ids).size, 3)
  assert.equal(ids[0], uid)
  assert.equal(ids[1], `${'u'.repeat(38)}-2`)
  assert.equal(ids[2], `${'u'.repeat(38)}-3`)
  for (const id of ids) {
    assert.ok(id.length <= 40, `id 长度 ${id.length} 超过 40：${id}`)
  }
})

test('无 uid 的条目与不重复的 uid 行为不变', () => {
  const book = parseStWorldbook({
    name: 'W',
    entries: [
      { keys: ['a'], content: '无 uid 一' },
      { keys: ['b'], content: '无 uid 二' },
      stEntry('keep-me', '有 uid'),
    ],
  })
  const ids = book.entries.map((entry) => entry.id)
  assert.equal(new Set(ids).size, 3)
  assert.equal(ids[2], 'keep-me', '不重复的 uid 原样保留')
})

test('导出再导入：去重后的 id 往返稳定', () => {
  const book = parseStWorldbook({
    name: 'W',
    entries: [stEntry(7, '第一条'), stEntry('7', '第二条')],
  })
  const out = loreBookToSt(book)
  assert.equal(out.entries['0'].uid, '7')
  assert.equal(out.entries['1'].uid, '7-2')
  const again = parseStWorldbook(out)
  assert.deepEqual(
    again.entries.map((entry) => entry.id),
    ['7', '7-2'],
    '再导入不产生新的重复'
  )
})

test('激活：同 uid 的两条都能独立命中（旧实现被 seen.has(entry.id) 吞掉一条）', () => {
  const book = parseStWorldbook({
    name: 'W',
    entries: [stEntry(0, '第一条'), stEntry('0', '第二条')],
  })
  const hits = matchLore([book], 'room')
  assert.equal(hits.length, 2)
  assert.equal(new Set(hits.map((hit) => hit.entryId)).size, 2)
})

// ---------- 去重纯函数 ----------

test('dedupeLoreEntryIds：只改重复者，其余条目保持同一引用', () => {
  const a = { id: 'x', content: 'a' }
  const b = { id: 'x', content: 'b' }
  const c = { id: 'y', content: 'c' }
  const out = dedupeLoreEntryIds([a, b, c])
  assert.equal(out[0], a)
  assert.notEqual(out[1], b)
  assert.equal(out[1].content, 'b')
  assert.equal(out[1].id, 'x-2')
  assert.equal(out[2], c)
})

// ---------- 落库入口 ----------

test('normalizeBookInput：书内同 id 条目去重（上限 LIMITS.NAME）', () => {
  const book = normalizeBookInput({
    id: 'b1',
    name: '书',
    entries: [
      { id: 'dup', keys: ['a'], content: '一' },
      { id: 'dup', keys: ['b'], content: '二' },
      { id: 'solo', keys: ['c'], content: '三' },
    ],
  })
  const ids = book.entries.map((entry) => entry.id)
  assert.deepEqual(ids, ['dup', 'dup-2', 'solo'])

  const long = 'L'.repeat(200)
  const longBook = normalizeBookInput({
    id: 'b2',
    name: '书',
    entries: [
      { id: long, keys: [], content: '一' },
      { id: long, keys: [], content: '二' },
    ],
  })
  const longIds = longBook.entries.map((entry) => entry.id)
  assert.equal(new Set(longIds).size, 2)
  for (const id of longIds) {
    assert.ok(id.length <= 200, `id 长度 ${id.length} 超过 200`)
  }
})

test('upsertBook：写入 store 后同 id 条目可独立编辑与删除', () => {
  const store = useTavern.getState()
  assert.equal(
    store.upsertBook({
      id: 'dup-book',
      name: '重复书',
      entries: [
        { id: 'same', keys: ['a'], content: '一' },
        { id: 'same', keys: ['b'], content: '二' },
      ],
    }),
    true
  )
  const read = () => useTavern.getState().books.find((book) => book.id === 'dup-book')
  assert.deepEqual(
    read().entries.map((entry) => entry.id),
    ['same', 'same-2']
  )

  // 编辑第二条：按 id 回写只会命中唯一的那条
  const before = read()
  const edited = before.entries.map((entry, index) =>
    index === 1 ? { ...entry, content: '二（已改）' } : entry
  )
  useTavern.getState().upsertBook({ ...before, entries: edited })
  assert.deepEqual(
    read().entries.map((entry) => entry.content),
    ['一', '二（已改）'],
    '改一条只改一条'
  )

  // 删除第一条：按 id 回写只删一条
  const kept = read().entries.filter((entry) => entry.id !== 'same')
  useTavern.getState().upsertBook({ ...read(), entries: kept })
  assert.deepEqual(
    read().entries.map((entry) => entry.content),
    ['二（已改）'],
    '删一条只删一条'
  )
})

// ---------- 编辑页回写（.tsx 不能 import，用源码锚点锁） ----------

test('TavernView BookEditor：key 与回写都用「id + 原始下标」，不再按 id 串行改写', () => {
  const source = readFileSync(new URL('../src/components/tavern/TavernView.tsx', import.meta.url), 'utf8')
  assert.ok(source.includes('key={`${entry.id}#${index}`}'), 'key 要用 id + 下标复合键')
  assert.ok(
    source.includes('book.entries.map((item, i) => (i === index ? next : item))'),
    'patch 要按原始下标回写'
  )
  assert.ok(
    source.includes('book.entries.filter((_, i) => i !== index)'),
    'delete 要按原始下标回写'
  )
  assert.ok(!source.includes('item.id === next.id'), '旧的按 id patch 必须消失')
  assert.ok(!source.includes('item.id !== entry.id'), '旧的按 id delete 必须消失')
})

test('TavernView：应用内新建条目行为不变（freshEntry + newId("e")）', () => {
  const source = readFileSync(new URL('../src/components/tavern/TavernView.tsx', import.meta.url), 'utf8')
  assert.ok(source.includes("id: newId('e')"), 'freshEntry 仍用 newId("e")')
  assert.ok(
    source.includes('patch({ entries: [...book.entries, freshEntry()] })'),
    '新建仍是追加到末尾'
  )
})
