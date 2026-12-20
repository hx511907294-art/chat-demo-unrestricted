// 2.7.72 回归锁：issue #24 追加三问题——store 保存路径丢配置、Cyrillic 整词、lore 回环作用域
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const src = new URL('src/', root)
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
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}` }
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
  get length() { return storage.size },
}
globalThis.window = globalThis
globalThis.window.location = { origin: 'https://x.dev', pathname: '/' }
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const wb = await import('../src/services/tavern/worldbook.ts')
const ts = await import('../src/services/tavern/tavernStore.ts')
const { simulateWorldInfo } = await import('../src/services/tavern/loreSim.ts')
const { parseStWorldbook, loreBookToSt } = await import('../src/services/tavern/stworldbook.ts')

const entry = (over) =>
  Object.assign({ id: 'e', keys: ['kw'], content: 'c', constant: false, selective: false, caseSensitive: false, wholeWord: true, useRegex: false, order: 0, depth: 0, position: 'defs', enabled: true }, over)

// ---------- ③ Cyrillic / Unicode 整词边界 ----------

test('整词匹配 Unicode 化：кот 不再命中 который/подушка，独立词仍命中', () => {
  const e = entry({ keys: ['кот'] })
  assert.equal(wb.entryMatches(e, 'в который день'), null, 'который 内嵌不算命中')
  assert.equal(wb.entryMatches(e, 'подушка мягкая'), null, 'подушка 内嵌不算命中')
  assert.ok(wb.entryMatches(e, 'кот спит на диване'), '独立词命中')
  assert.ok(wb.entryMatches(e, 'Кот спит'.toLowerCase()), '大小写不敏感命中')
  assert.equal(wb.entryMatches(entry({ keys: ['кот'], caseSensitive: true }), 'Кот спит'), null, '大小写敏感不误中')
})

test('变音拉丁同样按词内字符；既有 ASCII 与 CJK 行为不回退', () => {
  assert.equal(wb.entryMatches(entry({ keys: ['cat'] }), 'category'), null, 'ASCII 旧行为')
  assert.equal(wb.entryMatches(entry({ keys: ['cat'] }), 'cats'), null)
  assert.ok(wb.entryMatches(entry({ keys: ['cat'] }), '爱cat了'), 'CJK 邻接仍算边界')
  assert.ok(wb.entryMatches(entry({ keys: ['爱丽丝'] }), '我爱爱丽丝呀'), '中文关键词命中')
  assert.equal(wb.entryMatches(entry({ keys: ['cafe'] }), 'café'), null, 'é 是词字符：cafe 不命中 café')
  assert.ok(wb.entryMatches(entry({ keys: ['café'] }), 'un café'), '带音关键词正常命中')
})

// ---------- ② store 保存路径不再吞配置 ----------

test('normalizeBookInput：scanDepth 0 保留、exclusive 保留、scanUserOnly 保留', () => {
  const b = ts.normalizeBookInput({
    id: 'bk', name: 'B', scanDepth: 0, recursive: false, scanUserOnly: true,
    entries: [entry({ id: 'x', exclusive: true })],
  })
  assert.equal(b.scanDepth, 0, '深度 0 不再被钳回 1')
  assert.equal(b.entries[0].exclusive, true, 'exclusive 不再被保存路径丢弃')
  assert.equal(b.scanUserOnly, true)
  const b2 = ts.normalizeBookInput({ id: 'bk', name: 'B', scanDepth: 5, entries: [entry({ id: 'y' })] })
  assert.equal(b2.entries[0].exclusive, undefined, '未开不落键')
  assert.equal(b2.scanUserOnly, undefined, '未开不落键')
})

test('编辑器 input min=0（浏览器不再拒绝输入 0）', () => {
  const s = read('src/components/tavern/TavernView.tsx')
  const i = s.indexOf('value={book.scanDepth}')
  assert.ok(i > 0)
  assert.ok(s.slice(i - 200, i).includes('min={0}'), 'scanDepth input min 放开到 0')
})

// ---------- ① scanUserOnly：lore 回环切断（真实 planTavernTurn） ----------

const { planTavernTurn } = await import('../src/services/chat/tavernTurn.ts')

const seedAndPlan = (bookOver) => {
  const { useTavern: store } = ts
  store.getState().upsertBook({
    id: 'bk-loop', name: 'Loop', recursive: false, scanDepth: 1, budgetTokens: 4000,
    entries: [entry({ id: 'garden', keys: ['Garden'], content: 'The garden.', order: 10, depth: 1, position: 'depth' })],
    ...bookOver,
  })
  store.getState().upsertCard({ id: 'ca', name: 'Alice', description: 'd', personality: '', scenario: '', firstMes: 'hi', alternateGreetings: [], systemPrompt: '', creatorNotes: '', tags: [], avatar: '', createdAt: 1, updatedAt: 1 })
  const history = [
    { role: 'user', content: 'I visit the Garden' },
    { role: 'assistant', content: 'The Garden is lovely today' },
  ]
  return planTavernTurn(
    { cardIds: ['ca'], bookIds: ['bk-loop'], userName: 'U', persona: '', authorNote: null },
    '...',
    history,
    'U',
    'deepseek-flash'
  )
}

test('默认：depth=1 扫到助手回复里的关键词（回环现状，文档化行为）', () => {
  const plan = seedAndPlan({})
  assert.ok(plan.notes.some((n) => n.content.includes('garden')), '助手复述会再触发（这正是用户看到的 stuck）')
})

test('scanUserOnly=true：助手消息的关键词不再触发', () => {
  const plan = seedAndPlan({ scanUserOnly: true })
  assert.equal(plan.notes.filter((n) => n.content.includes('garden')).length, 0, '剔除助手窗口后回环断开')
})

test('模拟器同语义：scanUserOnly 下关键词只在 user 轮激活', () => {
  const b = {
    id: 'bs', name: 'S', recursive: false, scanDepth: 2, budgetTokens: 2000,
    entries: [entry({ id: 'g', keys: ['Garden'], content: 'x' })],
    scanUserOnly: true,
  }
  const turns = simulateWorldInfo({
    books: [b],
    messages: [
      { role: 'user', content: 'no keyword here' },
      { role: 'assistant', content: 'the Garden glows' },
    ],
  })
  assert.equal(turns[1].activated.filter((a) => a.entryId === 'g').length, 0, 'assistant 轮不触发')
  const b2 = { ...b, scanUserOnly: false }
  const turns2 = simulateWorldInfo({ books: [b2], messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'the Garden glows' }] })
  assert.equal(turns2[1].activated.filter((a) => a.entryId === 'g').length, 1, '关闭时旧行为保留')
})

test('ST 导入导出 scan_user_only 往返', () => {
  const parsed = parseStWorldbook({ name: 'W', scan_user_only: true, entries: [{ id: 1, keys: 'a', content: 'c', enabled: true }] })
  assert.equal(parsed.scanUserOnly, true)
  const out = loreBookToSt(parsed)
  assert.equal(out.scan_user_only, true)
})

test('userOnly 键三语齐全', () => {
  for (const key of ['tavernBookUserOnly:', 'tavernBookUserOnlyHint:']) {
    for (const f of ['src/i18n/zh.ts', 'src/i18n/en.ts', 'src/i18n/zhTW.ts']) {
      assert.ok(read(f).includes(key), `${key} 缺于 ${f}`)
    }
  }
})
