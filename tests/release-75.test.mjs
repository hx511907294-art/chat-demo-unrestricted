// 2.7.75 回归锁：issue #26——Comment 草稿态、新条目默认 depth、书内条目排序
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
const { sortLoreEntries } = wb

const e = (over) => ({ comment: '', keys: [], order: 100, enabled: true, ...over })
const names = (list) => list.map((x) => x.comment || x.keys.join(','))

test('name 排序：西里尔按字母表序，数字感知，大小写不敏感', () => {
  const list = [e({ comment: 'якорь' }), e({ comment: 'кот' }), e({ comment: 'арбуз' })]
  assert.deepEqual(names(sortLoreEntries(list, 'name')), ['арбуз', 'кот', 'якорь'])
  const nums = [e({ comment: '条目10' }), e({ comment: '条目2' })]
  assert.deepEqual(names(sortLoreEntries(nums, 'name')), ['条目2', '条目10'], 'numeric 比较')
  const cased = [e({ comment: 'Zelda' }), e({ comment: 'apple' })]
  assert.deepEqual(names(sortLoreEntries(cased, 'name')), ['apple', 'Zelda'])
})

test('name 排序：comment 空时用主关键词顶上（与列表标题同取法）', () => {
  const list = [e({ keys: ['beta'] }), e({ comment: 'alpha' })]
  assert.deepEqual(sortLoreEntries(list, 'name').map((x) => x.comment || x.keys[0]), ['alpha', 'beta'])
})

test('priority 按 order 升序；enabled 启用在前且组内保持原序（稳定）', () => {
  const list = [e({ comment: 'c', order: 30 }), e({ comment: 'a', order: 1 }), e({ comment: 'b', order: 15 })]
  assert.deepEqual(names(sortLoreEntries(list, 'priority')), ['a', 'b', 'c'])
  const mixed = [e({ comment: 'off1', enabled: false }), e({ comment: 'on1' }), e({ comment: 'off2', enabled: false }), e({ comment: 'on2' })]
  assert.deepEqual(names(sortLoreEntries(mixed, 'enabled')), ['on1', 'on2', 'off1', 'off2'])
})

test('none 返回副本且不改动源数组（存储序=创建顺序是回写基准）', () => {
  const list = [e({ comment: 'x' }), e({ comment: 'y' })]
  const out = sortLoreEntries(list, 'none')
  assert.notEqual(out, list)
  assert.deepEqual(names(out), ['x', 'y'])
  out.reverse()
  assert.deepEqual(names(list), ['x', 'y'], '源数组不受影响')
})

test('新条目默认按深度注入（issue #26 QoL：into defs 会砸前缀缓存）', () => {
  const view = read('src/components/tavern/TavernView.tsx')
  const factory = view.slice(view.indexOf('const freshEntry'), view.indexOf('const freshPreset'))
  assert.match(factory, /position:\s*'depth'/)
  assert.doesNotMatch(factory, /position:\s*'defs'/)
})

test('Comment 走草稿态：value=commentDraft、onBlur 提交、entry.id 切换重同步', () => {
  const view = read('src/components/tavern/TavernView.tsx')
  assert.match(view, /const \[commentDraft, setCommentDraft\] = useState\(entry\.comment\)/)
  const at = view.indexOf('value={commentDraft}')
  const onBlur = view.indexOf('patch({ comment: committed })')
  assert.ok(at > 0 && onBlur > at, '输入框用草稿值，失焦才提交')
  assert.ok(view.indexOf('setCommentDraft(entry.comment)') < view.indexOf('}, [entry.id])'), '切换条目时重新同步草稿')
})

test('排序只动显示：列表渲染 sortedEntries，回写按原始下标定位（2.7.83 同 id 条目可独立编辑/删除）', () => {
  const view = read('src/components/tavern/TavernView.tsx')
  assert.ok(view.includes('sortedEntries.map(({ entry, index }) => ('), '列表按 {entry, index} 渲染')
  assert.ok(view.includes('key={`${entry.id}#${index}`}'), 'key 用 id + 下标保证唯一')
  assert.ok(
    view.includes('book.entries.map((item, i) => (i === index ? next : item))'),
    '回写按原始下标，不再按 id（同 id 条目不会串行改写）'
  )
  assert.ok(view.includes('book.entries.filter((_, i) => i !== index)'), '删除按原始下标')
  assert.ok(view.includes('const order = sortLoreEntries(source, entrySort)'), '排序只作用于显示层')
})

test('三语排序键齐全', () => {
  for (const key of ['tavernBookSort', 'tavernBookSortHint', 'tavernBookSortNone', 'tavernBookSortName', 'tavernBookSortPriority', 'tavernBookSortEnabled']) {
    for (const file of ['src/i18n/zh.ts', 'src/i18n/en.ts', 'src/i18n/zhTW.ts']) {
      assert.ok(read(file).includes(`${key}:`), `${file} 缺少 ${key}`)
    }
  }
})

test('ST 导入 position 映射不受影响（0/1/3→defs，2→depth）', async () => {
  const st = await import('../src/services/tavern/stworldbook.ts')
  const doc = {
    name: 'b',
    entries: {
      e0: { keys: ['k'], comment: 'c', content: 'lore one', position: 0 },
      e2: { keys: ['k'], comment: 'c', content: 'lore two', position: 2 },
    },
  }
  const book = st.parseStWorldbook(doc)
  const byId = Object.fromEntries(book.entries.map((x) => [x.id, x]))
  const pos = book.entries.map((x) => x.position)
  assert.ok(pos.includes('defs') && pos.includes('depth'), '导入语义保持：显式 position 不被默认排序吞掉')
  assert.equal(byId[book.entries.find((x) => x.position === 'depth').id].position, 'depth')
})
