// 2.7.83 回归锁（缺陷 5）：酒馆开场白必须进请求。
//
// 开场白是 parentId: null 的前导 assistant（prefix: true），getContextRounds 只收
// 「提问 + 可用回答」的成对轮次，服务端又拒绝前导 assistant，于是它一直进不了请求。
// 修法：仅当 history 首条是「无前驱 user 的 assistant 且 prefix」时，把它的正文并入第一条
// 真正发出的 user 消息的 content 开头——不新增消息、不写回会话，也**不改变消息形状**
// （无附件时仍是字符串，酒馆 prompt 正则的字符串视图与截断都不受影响）。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const src = new URL('../src/', import.meta.url)
// settings（i18n 的 translate 依赖它）读语言设置；给一个内存版，避免 Node 的实验性 localStorage 警告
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

const { toRequestMessages } = await import('../src/services/chat/reply.ts')
const { getRequestHistory } = await import('../src/services/chat/branches.ts')

const user = (id, content, extra = {}) => ({
  id,
  role: 'user',
  content,
  files: [],
  createdAt: 1,
  ...extra,
})

const assistant = (id, text, extra = {}) => ({
  id,
  role: 'assistant',
  createdAt: 1,
  model: 'deepseek-flash',
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text }],
  ...extra,
})

/** 酒馆种子：parentId: null 的前导 assistant，prefix: true */
const greeting = (text, extra = {}) =>
  assistant('g', text, { prefix: true, parentId: null, ...extra })

const GREETING = '夜色里，壁炉噼啪作响。她把一封没有署名的信推到你面前。'
const textOf = (message) =>
  typeof message.content === 'string'
    ? message.content
    : message.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('')

test('带开场白：第一条 user 消息的 content 以开场白开头，且没有前导 assistant', () => {
  const history = [
    greeting(GREETING),
    user('u1', '第一轮提问'),
    assistant('a1', '第一轮回答'),
  ]
  const question = user('u2', '第二轮提问')
  const before = JSON.stringify(history)

  const messages = toRequestMessages(history, question)

  assert.equal(messages[0].role, 'user', '请求以 user 消息开头')
  assert.equal(
    messages.some((message) => message.role === 'assistant' && message.content === GREETING),
    false
  )
  assert.equal(typeof messages[0].content, 'string', '无附件时保持字符串形状（正则视图不受影响）')
  assert.equal(messages[0].content, `${GREETING}\n\n第一轮提问`)
  // 不写回会话
  assert.equal(JSON.stringify(history), before)
  // 轮次结构不变：user / assistant 交替，末尾是本轮提问
  assert.deepEqual(
    messages.map((message) => message.role),
    ['user', 'assistant', 'user']
  )
  assert.equal(textOf(messages[2]), '第二轮提问')
})

test('无开场白：请求逐字节不变', () => {
  const history = [user('u1', '第一轮提问'), assistant('a1', '第一轮回答')]
  const question = user('u2', '第二轮提问')

  assert.deepEqual(toRequestMessages(history, question), [
    { role: 'user', content: '第一轮提问' },
    { role: 'assistant', content: [{ type: 'text', text: '第一轮回答' }] },
    { role: 'user', content: '第二轮提问' },
  ])
})

test('首条 assistant 不是开场白（prefix 为 false）时不并入', () => {
  const history = [
    assistant('g', GREETING, { prefix: false, parentId: null }),
    user('u1', '第一轮提问'),
    assistant('a1', '第一轮回答'),
  ]
  const messages = toRequestMessages(history, user('u2', '第二轮提问'))

  assert.deepEqual(messages[0], { role: 'user', content: '第一轮提问' })
  assert.equal(JSON.stringify(messages).includes(GREETING), false)
})

test('首条 assistant 尚未完成或没有正文时不并入', () => {
  for (const extra of [{ status: 'error' }, { status: 'streaming' }, { blocks: [] }]) {
    const history = [
      greeting(GREETING, extra),
      user('u1', '第一轮提问'),
      assistant('a1', '第一轮回答'),
    ]
    const messages = toRequestMessages(history, user('u2', '第二轮提问'))
    assert.deepEqual(messages[0], { role: 'user', content: '第一轮提问' })
  }
})

test('被裁剪的开场白不并入（pruned 的契约是不进模型请求）', () => {
  const history = [
    greeting(GREETING, { pruned: true }),
    user('u1', '第一轮提问'),
    assistant('a1', '第一轮回答'),
  ]
  const messages = toRequestMessages(getRequestHistory(history), user('u2', '第二轮提问'))

  assert.deepEqual(messages[0], { role: 'user', content: '第一轮提问' })
  assert.equal(JSON.stringify(messages).includes(GREETING), false)
})

test('开场白 + 附件：开场白并进本轮文字，文件块仍排在最前', () => {
  const history = [
    greeting(GREETING),
    user('u1', '第一轮提问', {
      files: [
        {
          id: 'f1',
          serverId: 'file-1',
          name: 'a.pdf',
          size: 1,
          isImage: false,
          mimeType: 'application/pdf',
        },
      ],
    }),
    assistant('a1', '第一轮回答'),
  ]
  const messages = toRequestMessages(history, user('u2', '第二轮提问'))

  assert.deepEqual(messages[0].content, [
    { type: 'document', source: { type: 'file', file_id: 'file-1' } },
    { type: 'text', text: `${GREETING}\n\n第一轮提问` },
  ])
})

test('第一条 user 消息没有正文被省略时，开场白并入下一条真正发出的 user 消息', () => {
  const history = [
    greeting(GREETING),
    user('u1', ''),
    assistant('a1', '第一轮回答'),
    user('u2', '第二轮提问'),
    assistant('a2', '第二轮回答'),
  ]
  const messages = toRequestMessages(history, user('u3', '第三轮提问'))

  // 空提问连同回答一起省略：请求是 u2 / a2 / u3
  assert.deepEqual(
    messages.map((message) => message.role),
    ['user', 'assistant', 'user']
  )
  assert.equal(messages[0].content, `${GREETING}\n\n第二轮提问`)
  assert.equal(textOf(messages[2]), '第三轮提问')
})

test('只有开场白、还没有任何提问：开场白并入本轮提问', () => {
  const messages = toRequestMessages([greeting(GREETING)], user('u1', '第一轮提问'))

  assert.equal(messages.length, 1)
  assert.equal(messages[0].content, `${GREETING}\n\n第一轮提问`)
})

test('开场白 + 压缩：开场白已被摘要覆盖，不重复注入', () => {
  const history = [
    greeting(GREETING),
    user('u1', '第一轮提问'),
    assistant('a1', '第一轮回答'),
    user('u2', '第二轮提问'),
    assistant('a2', '第二轮回答'),
    user('u3', '第三轮提问'),
    assistant('a3', '第三轮回答'),
  ]
  const compression = { summary: '前两轮摘要', upToMessageId: 'a2', rounds: 2, at: 1 }
  const messages = toRequestMessages(
    history,
    user('u4', '第四轮提问'),
    undefined,
    false,
    undefined,
    compression
  )

  assert.equal(messages[0].role, 'user')
  assert.equal(JSON.stringify(messages).includes(GREETING), false, '摘要已覆盖开场白，不重复注入')
  const body = typeof messages[0].content === 'string' ? messages[0].content : ''
  assert.ok(body.startsWith('<conversation_summary>\n'))
  assert.ok(body.includes('前两轮摘要'))
  assert.ok(body.endsWith('第三轮提问'))
  assert.equal(JSON.stringify(messages).includes('第一轮提问'), false, '被摘要覆盖的轮次不重发')
})

test('开场白 + 失效压缩（找不到截止消息）：仍并入开场白', () => {
  const history = [
    greeting(GREETING),
    user('u1', '第一轮提问'),
    assistant('a1', '第一轮回答'),
  ]
  const messages = toRequestMessages(
    history,
    user('u2', '第二轮提问'),
    undefined,
    false,
    undefined,
    { summary: '过期摘要', upToMessageId: 'missing', rounds: 1, at: 1 }
  )

  assert.equal(messages[0].content, `${GREETING}\n\n第一轮提问`)
  assert.equal(JSON.stringify(messages).includes('过期摘要'), false, '失效压缩不注入摘要')
})
