import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'

// 2.7.83 回归锁 [P1-1]：「允许附件后缀」输入框不再吞分隔符 / 大写 / 前导点。
// 根因：setAttachmentExts 每次提交都返回新数组身份，effect 无条件把草稿覆盖回
// join(', ')；修法：外部值与草稿的归一化结果一致时保留草稿原文（实时提交行为不变）。
// 纯逻辑在 settings.ts 里可 import；组件 effect 用源码锚点 + 逐键模拟锁。
const memory = new Map()
const session = new Map()

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  },
})
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key) => session.get(key) ?? null,
    setItem: (key, value) => session.set(key, String(value)),
    removeItem: (key) => session.delete(key),
  },
})

const src = new URL('../src/', import.meta.url)
const hooks = registerHooks({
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
  // settings.ts 经由 defaultCot.ts 引到 assets/default-cot.txt，Node 不认这个扩展名
  load(url, context, next) {
    if (url.endsWith('.txt')) {
      return { format: 'module', shortCircuit: true, source: 'export default ""' }
    }
    return next(url, context)
  },
})

const {
  useSettings,
  setAttachmentExts,
  normalizeAttachmentExts,
  parseAttachmentExtsDraft,
  attachmentExtsDraftSynced,
} = await import('../src/services/settings.ts')
hooks.deregister()

const currentExts = () => useSettings.getState().attachmentExts

/** 修复后的 effect：外部值与草稿归一化结果一致就保留草稿原文 */
const fixedEffect = (draft, exts) =>
  attachmentExtsDraftSynced(draft, exts) ? draft : exts ? exts.join(', ') : ''

/** 修复前的 effect：无条件覆盖草稿（用来证明这条回归锁真的抓得住旧 bug） */
const buggyEffect = (draft, exts) => (exts ? exts.join(', ') : '')

/** 逐键模拟受控 textarea：敲一个字符 → commitExts（setDraft + 实时提交）→ effect */
const simulateTyping = (typed, effect) => {
  let draft = ''
  const traces = []
  for (const char of typed) {
    const value = draft + char
    draft = value
    setAttachmentExts(parseAttachmentExtsDraft(value))
    const exts = currentExts()
    draft = effect(draft, exts)
    traces.push({ draft, exts: [...(exts ?? [])] })
  }
  return traces
}

beforeEach(() => {
  memory.clear()
  session.clear()
  setAttachmentExts(null)
})

// ---------- 纯逻辑 ----------

test('草稿解析与归一化口径', () => {
  assert.deepEqual(parseAttachmentExtsDraft('png, jpg'), ['png', 'jpg'])
  assert.deepEqual(parseAttachmentExtsDraft('png\njpg\t gif'), ['png', 'jpg', 'gif'])
  assert.deepEqual(parseAttachmentExtsDraft('  ,  '), [])
  assert.deepEqual(normalizeAttachmentExts(['.PNG', ' Jpg ', '.gif']), ['png', 'jpg', 'gif'])
  assert.equal(normalizeAttachmentExts(null), null)
  assert.equal(normalizeAttachmentExts([]), null)
})

test('attachmentExtsDraftSynced：逐项比较，顺序与数量都算', () => {
  assert.equal(attachmentExtsDraftSynced('png, jpg', ['png', 'jpg']), true)
  assert.equal(attachmentExtsDraftSynced('PNG, .JPG', ['png', 'jpg']), true)
  assert.equal(attachmentExtsDraftSynced('png, jpg, ', ['png', 'jpg']), true)
  assert.equal(attachmentExtsDraftSynced('', null), true)
  assert.equal(attachmentExtsDraftSynced('png', null), false)
  assert.equal(attachmentExtsDraftSynced('', ['png']), false)
  assert.equal(attachmentExtsDraftSynced('png, jpg', ['jpg', 'png']), false)
  assert.equal(attachmentExtsDraftSynced('png', ['png', 'jpg']), false)
})

// ---------- 键入过程 ----------

test('键入 `png, jpg`：草稿全程保持原文，store 最终为 ["png","jpg"]', () => {
  const typed = 'png, jpg'
  const traces = simulateTyping(typed, fixedEffect)
  traces.forEach((trace, index) => {
    assert.equal(trace.draft, typed.slice(0, index + 1), `第 ${index + 1} 键后草稿被改写`)
  })
  assert.deepEqual(currentExts(), ['png', 'jpg'])
  assert.equal(memory.get('chat-demo:attachment-exts'), 'png,jpg', '落盘格式不变')
})

test('大写与前导点不被吞：`PNG, .JPG` 草稿保持原文，store 归一为 ["png","jpg"]', () => {
  const typed = 'PNG, .JPG'
  const traces = simulateTyping(typed, fixedEffect)
  traces.forEach((trace, index) => {
    assert.equal(trace.draft, typed.slice(0, index + 1), `第 ${index + 1} 键后草稿被改写`)
  })
  assert.deepEqual(currentExts(), ['png', 'jpg'])
})

test('旧 effect 确实会把 `png, jpg` 吞成 `pngjpg`（回归锁抓得住）', () => {
  const traces = simulateTyping('png, jpg', buggyEffect)
  assert.equal(traces.at(-1).draft, 'pngjpg')
  assert.deepEqual(currentExts(), ['pngjpg'])
})

test('每次提交都返回新数组身份（effect 一定会再跑，所以必须比对而不是无条件覆盖）', () => {
  setAttachmentExts(['png'])
  const first = currentExts()
  setAttachmentExts(parseAttachmentExtsDraft('png'))
  const second = currentExts()
  assert.deepEqual(first, second)
  assert.notEqual(first, second, 'store 每次提交都换新数组')
})

// ---------- 外部重置 / 导入设置 ----------

test('外部重置仍能同步草稿', () => {
  simulateTyping('png, jpg', fixedEffect)
  assert.deepEqual(currentExts(), ['png', 'jpg'])
  setAttachmentExts(null)
  assert.equal(fixedEffect('png, jpg', currentExts()), '', '重置后草稿清空')
})

test('导入设置仍能同步草稿', () => {
  simulateTyping('png', fixedEffect)
  setAttachmentExts(['md', 'txt'])
  assert.equal(fixedEffect('png', currentExts()), 'md, txt', '外部值变了就覆盖草稿')
})

test('外部值与草稿归一化一致时保留草稿原文（含大写 / 前导点 / 尾随分隔符）', () => {
  setAttachmentExts(['png', 'jpg'])
  assert.equal(fixedEffect('PNG, .JPG', currentExts()), 'PNG, .JPG')
  assert.equal(fixedEffect('png, jpg, ', currentExts()), 'png, jpg, ')
})

// ---------- 组件源码锚点（.tsx 不能 import） ----------

test('SettingsDialog：effect 用函数式 setDraft + 同步判定，不再无条件覆盖草稿', () => {
  const source = readFileSync(
    new URL('../src/components/settings/SettingsDialog.tsx', import.meta.url),
    'utf8'
  )
  const start = source.indexOf('const AttachmentsSetting = () => {')
  assert.ok(start > 0, 'AttachmentsSetting 组件还在')
  const block = source.slice(start, start + 2_000)
  assert.ok(
    block.includes('setDraft((current) => (attachmentExtsDraftSynced(current, exts) ? current : next))'),
    'effect 必须在草稿归一化一致时保留原文'
  )
  assert.ok(
    block.includes('setAttachmentExts(parseAttachmentExtsDraft(value))'),
    'commitExts 必须与同步判定共用同一个解析口径'
  )
  assert.ok(block.includes('}, [exts])'), 'effect 依赖仍是 exts')
  assert.ok(
    !source.includes("setDraft(exts ? exts.join(', ') : '')"),
    '无条件的草稿覆盖必须消失'
  )
})
