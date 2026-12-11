// issue #21：压缩摘要随历史归档 / 全量快照往返，跨设备恢复后长对话仍走摘要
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
globalThis.window = {
  location: { origin: 'https://chat-unrestricted.fur0.com', pathname: '/', search: '', hash: '' },
  history: { replaceState() {} },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}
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
    if (
      (url.endsWith('.txt') || url.endsWith('.md')) &&
      url.startsWith(new URL('../', import.meta.url).href)
    ) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`,
      }
    }
    return next(url, context)
  },
})

const { toSessionFile } = await import('../src/services/chat/history/toArchive.ts')
const { readSessionFile } = await import('../src/services/chat/history/schema.ts')
const { toLocalSession } = await import('../src/services/chat/history/toLocal.ts')

const user = (id, parentId, content) => ({
  id,
  role: 'user',
  createdAt: 1700000000000,
  content,
  files: [],
  parentId,
})
const assistant = (id, parentId, text) => ({
  id,
  role: 'assistant',
  createdAt: 1700000001000,
  model: null,
  status: 'done',
  thinking: false,
  search: false,
  prefix: false,
  blocks: [{ type: 'text', text }],
  parentId,
})

const baseSession = (extra = {}) => ({
  id: 'session-1',
  title: '长对话',
  createdAt: 1700000000000,
  updatedAt: 1700000002000,
  messages: [
    user('m1', null, '第一问'),
    assistant('m2', 'm1', '第一答'),
    user('m3', 'm2', '第二问'),
  ],
  rootMessageId: 'm1',
  ...extra,
})

const noImage = () => null

test('导出：compression 随会话 JSON 写出，截止消息映射为归档数字 id', () => {
  const session = baseSession({
    compression: {
      summary: '前两轮摘要内容',
      upToMessageId: 'm2',
      rounds: 1,
      savedTokens: 120,
      transcriptTokens: 400,
      at: 1700000005000,
    },
  })
  const file = toSessionFile(session, noImage)
  assert.deepEqual(file.compression, {
    summary: '前两轮摘要内容',
    up_to_message_id: 2,
    rounds: 1,
    saved_tokens: 120,
    transcript_tokens: 400,
    at: 1700000005000,
  })
})

test('导出：无压缩或截止消息不在树里时不写 compression 字段', () => {
  assert.equal(toSessionFile(baseSession(), noImage).compression, undefined)
  const ghost = baseSession({
    compression: { summary: 'x', upToMessageId: 'ghost', rounds: 1, at: 1 },
  })
  assert.equal(toSessionFile(ghost, noImage).compression, undefined)
})

test('往返：JSON → readSessionFile → toLocalSession 完整还原压缩摘要', () => {
  const session = baseSession({
    compression: {
      summary: '摘要正文',
      upToMessageId: 'm2',
      rounds: 2,
      savedTokens: 88,
      transcriptTokens: 300,
      at: 1700000009000,
    },
  })
  const parsed = readSessionFile(JSON.parse(JSON.stringify(toSessionFile(session, noImage))))
  const restored = toLocalSession(parsed).session
  assert.deepEqual(restored.compression, {
    summary: '摘要正文',
    upToMessageId: '2',
    rounds: 2,
    savedTokens: 88,
    transcriptTokens: 300,
    at: 1700000009000,
  })
  assert.equal(restored.messages.length, 3)
})

test('兼容：官方导出无 compression 字段照常导入；非法结构只丢摘要不拒会话', () => {
  const legacy = {
    id: 'session-2',
    title: null,
    pinned: false,
    current_message_id: 1,
    inserted_at: '2026-11-11T02:33:23.270Z',
    updated_at: '2026-11-11T02:33:23.270Z',
    messages: [
      {
        id: 1,
        parent_id: null,
        role: 'USER',
        status: 'FINISHED',
        thinking_enabled: false,
        search_enabled: false,
        accumulated_token_usage: 0,
        inserted_at: '2026-11-11T02:33:23.270Z',
        fragments: [{ type: 'REQUEST', content: 'hi' }],
      },
    ],
  }
  const clean = readSessionFile(legacy)
  assert.equal(clean.compression, undefined)
  assert.equal(toLocalSession(clean).session.compression, undefined)

  const broken = {
    ...legacy,
    compression: { summary: 'x', up_to_message_id: 'not-a-number', rounds: 1, at: 1 },
  }
  const recovered = readSessionFile(broken)
  assert.equal(recovered.compression, undefined)
  assert.equal(recovered.messages.length, 1)

  const dangling = { ...legacy, compression: { summary: 'x', up_to_message_id: 99, rounds: 1, at: 1 } }
  assert.equal(toLocalSession(readSessionFile(dangling)).session.compression, undefined)

  const emptySummary = {
    ...legacy,
    compression: { summary: '', up_to_message_id: 1, rounds: 1, at: 1 },
  }
  assert.equal(toLocalSession(readSessionFile(emptySummary)).session.compression, undefined)
})

// issue #21 跟进：置顶/归档随归档往返
test('置顶与归档标记随导出/导入完整还原', () => {
  const session = baseSession({ pinned: true, archived: true })
  const file = toSessionFile(session, noImage)
  assert.equal(file.pinned, true)
  assert.equal(file.archived, true)
  const restored = toLocalSession(readSessionFile(JSON.parse(JSON.stringify(file)))).session
  assert.equal(restored.pinned, true)
  assert.equal(restored.archived, true)
})

test('官方导出无 archived 字段/pinned 为假时按未置顶未归档兜底', () => {
  const legacy = {
    id: 'session-3',
    title: null,
    pinned: false,
    current_message_id: 1,
    inserted_at: '2026-11-11T02:33:23.270Z',
    updated_at: '2026-11-11T02:33:23.270Z',
    messages: [
      {
        id: 1,
        parent_id: null,
        role: 'USER',
        status: 'FINISHED',
        thinking_enabled: false,
        search_enabled: false,
        accumulated_token_usage: 0,
        inserted_at: '2026-11-11T02:33:23.270Z',
        fragments: [{ type: 'REQUEST', content: 'hi' }],
      },
    ],
  }
  const session = toLocalSession(readSessionFile({ ...legacy, pinned: 'yes', archived: 1 })).session
  assert.equal(session.pinned, undefined)
  assert.equal(session.archived, undefined)
  const clean = toLocalSession(readSessionFile(legacy)).session
  assert.equal(clean.pinned, undefined)
})
