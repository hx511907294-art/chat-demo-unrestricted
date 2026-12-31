// 2.7.83 回归锁（缺陷 2）：被裁剪（pruned）的消息正文不得经压缩摘要回流。
//
// types.ts 的契约是「pruned: true 表示这条消息不进入模型请求」，摘要 transcript 同样适用。
// 走真实 compressSession：只把 api/client 的 streamMessage 换成记录请求体的桩，
// 断言发给模型的 transcript 里没有被裁剪消息的正文，且 cutoff / upToMessageId 语义不变。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
  configurable: true,
})

const src = new URL('../src/', import.meta.url)
const client = new URL('services/api/client.ts', src)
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
  load(url, context, next) {
    if (url === client.href) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const streamMessage = (...args) => globalThis.summaryTestStream(...args)',
      }
    }
    if (url.startsWith(src.href) && /\.(txt|md)$/.test(url)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`,
      }
    }
    return next(url, context)
  },
})

const { compressSession, cancelAllCompressions } = await import(
  '../src/services/chat/compression.ts'
)
const { clearLedger } = await import('../src/services/chat/usageLedger.ts')
const { resetDailyUsage } = await import('../src/services/chat/dailyUsage.ts')
hooks.deregister()

/** 五轮对话：u1 a1 … u5 a5；可压缩区是前三轮（u1..a3），最近两轮保留原文 */
const sessionOf = (id, prunedIds = []) => ({
  id,
  title: 'T',
  createdAt: 1,
  updatedAt: 1,
  messages: [
    { id: 'u1', role: 'user', content: '第一轮提问', files: [] },
    { id: 'a1', role: 'assistant', blocks: [{ type: 'text', text: '第一轮回答' }] },
    { id: 'u2', role: 'user', content: '第二轮提问', files: [] },
    { id: 'a2', role: 'assistant', blocks: [{ type: 'text', text: '第二轮回答' }] },
    { id: 'u3', role: 'user', content: '第三轮提问', files: [] },
    { id: 'a3', role: 'assistant', blocks: [{ type: 'text', text: '第三轮回答' }] },
    { id: 'u4', role: 'user', content: '第四轮提问', files: [] },
    { id: 'a4', role: 'assistant', blocks: [{ type: 'text', text: '第四轮回答' }] },
    { id: 'u5', role: 'user', content: '第五轮提问', files: [] },
    { id: 'a5', role: 'assistant', blocks: [{ type: 'text', text: '第五轮回答' }] },
  ].map((message) => (prunedIds.includes(message.id) ? { ...message, pruned: true } : message)),
})

/** 每次请求只回一段结构化摘要（不会被判成对话续写），并记录请求体 */
const answerWith = (text) => {
  const bodies = []
  globalThis.summaryTestStream = async function* (_key, body) {
    bodies.push(body)
    yield { type: 'content_block_start', content_block: { type: 'text', text: '' } }
    yield { type: 'content_block_delta', delta: { type: 'text_delta', text } }
  }
  return bodies
}

beforeEach(() => {
  clearLedger()
  resetDailyUsage()
  cancelAllCompressions()
})

test('未裁剪时 transcript 含全部可压缩轮次的正文（对照）', async () => {
  const bodies = answerWith('1. 目标：整理对话\n2. 已确认：保留旧接口')
  const outcome = await compressSession(sessionOf('plain'), 'test-key', 'zh-CN')

  assert.equal(outcome.ok, true)
  const transcript = bodies[0].messages[0].content
  for (const text of ['第一轮提问', '第一轮回答', '第二轮提问', '第二轮回答', '第三轮提问', '第三轮回答']) {
    assert.ok(transcript.includes(text), `transcript 应含「${text}」`)
  }
})

test('裁剪某条后触发压缩：摘要 transcript 不含该条正文，其余照常', async () => {
  const bodies = answerWith('1. 目标：整理对话\n2. 已确认：保留旧接口')
  const outcome = await compressSession(sessionOf('pruned', ['u2', 'a1']), 'test-key', 'zh-CN')

  assert.equal(outcome.ok, true)
  const transcript = bodies[0].messages[0].content
  assert.equal(transcript.includes('第二轮提问'), false, '被裁剪的提问不进 transcript')
  assert.equal(transcript.includes('第一轮回答'), false, '被裁剪的回答不进 transcript')
  for (const text of ['第一轮提问', '第二轮回答', '第三轮提问', '第三轮回答']) {
    assert.ok(transcript.includes(text), `未裁剪的「${text}」照常进 transcript`)
  }
})

test('cutoff 与 upToMessageId 语义不变：裁剪不改变压缩覆盖点与轮数', async () => {
  answerWith('1. 目标：整理对话\n2. 已确认：保留旧接口')
  const plain = await compressSession(sessionOf('cutoff-plain'), 'test-key', 'zh-CN')
  const pruned = await compressSession(sessionOf('cutoff-pruned', ['u2', 'a1']), 'test-key', 'zh-CN')

  assert.equal(plain.ok, true)
  assert.equal(pruned.ok, true)
  assert.equal(pruned.compression.upToMessageId, 'a3')
  assert.equal(pruned.compression.upToMessageId, plain.compression.upToMessageId)
  assert.equal(pruned.compression.rounds, 3)
  assert.equal(pruned.compression.rounds, plain.compression.rounds)
})

test('可压缩区全部被裁剪：transcript 为空，按 tooShort 收场且不发请求', async () => {
  const bodies = answerWith('1. 目标：整理对话')
  const outcome = await compressSession(
    sessionOf('all-pruned', ['u1', 'a1', 'u2', 'a2', 'u3', 'a3']),
    'test-key',
    'zh-CN'
  )

  assert.deepEqual(outcome, { ok: false, reason: 'tooShort' })
  assert.equal(bodies.length, 0)
})
