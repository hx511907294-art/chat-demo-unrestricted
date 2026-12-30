// 2.7.82 回归锁：每轮检查全部附件，超出文档预算的纯文本并入各自提问（issue #29）
//
// issue #29 原文：
//   When the 21st txt loaded: the conbination works, cache hit yes
//   When the 22nd txt loaded: the conbination works(as if, I saw the selection window), cache hit NO
//   ... it only conbined the latest one.
//   It should check all files every turn, and conbine all of the "21+" txt files into user message.
//
// 2.7.80 的「并入正文」其实从未生效：sendMessage 落库时丢了 inline 标记，附件被补传成
// document 块、正文一个字节都没拼进请求。这里锁三件事：
//   1) 并入的附件永远不发 document 块（即使它还留着 serverId）；
//   2) 每轮按请求顺序判定，排在预算之外的纯文本全部并入各自提问；
//   3) 最早的 20 个文档块不动 → 跨轮前缀逐字节稳定（缓存命中不被并入动作打掉）。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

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

const {
  DOCUMENT_BLOCK_LIMIT,
  isDocumentAttachment,
  planDocumentInlineCandidates,
  planDocumentBudget,
} = await import('../src/services/chat/documentBudget.ts')
const { toRequestMessages } = await import('../src/services/chat/reply.ts')

const doc = (id) => ({
  id,
  serverId: `file-${id}`,
  name: `${id}.txt`,
  size: 1024,
  isImage: false,
  mimeType: 'text/plain',
})
const img = (id) => ({
  id,
  serverId: `file-${id}`,
  name: `${id}.png`,
  size: 1024,
  isImage: true,
  mimeType: 'image/png',
})
/** 请求副本里已被判定并入正文的附件：正文以文本块拼进同一条提问 */
const inlined = (id, text = `正文-${id}`) => ({ ...doc(id), inline: true, inlineText: text })

const user = (id, files = [], content = 'question') => ({
  id,
  role: 'user',
  content,
  files,
  createdAt: 1,
})
const assistant = (id, text = 'answer') => ({
  id,
  role: 'assistant',
  createdAt: 2,
  model: 'deepseek-flash',
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text }],
})

/** 数一条请求里所有 document 块（与线上报错同一口径） */
const countDocuments = (messages) =>
  messages.reduce((sum, message) => {
    if (typeof message.content === 'string') {
      return sum
    }
    return sum + message.content.filter((block) => block.type === 'document').length
  }, 0)

/** 请求里出现的全部文本块内容 */
const allText = (messages) =>
  messages.flatMap((message) =>
    typeof message.content === 'string'
      ? [message.content]
      : message.content.filter((block) => block.type === 'text').map((block) => block.text)
  )

const build = (history, question, onOmitted = () => {}) =>
  toRequestMessages(
    history,
    question,
    undefined,
    false,
    undefined,
    undefined,
    false,
    true,
    null,
    onOmitted
  )

test('上限常量仍是服务端那个 20', () => {
  assert.equal(DOCUMENT_BLOCK_LIMIT, 20)
})

test('并入正文的附件不算 document 块（即使还留着 serverId）', () => {
  assert.equal(isDocumentAttachment(doc('a')), true)
  assert.equal(isDocumentAttachment(inlined('a')), false, 'inline 附件进请求的是文本块')
  assert.equal(isDocumentAttachment(img('b')), false)
  assert.equal(isDocumentAttachment({ ...doc('c'), serverId: null }), false)
})

test('候选：按请求顺序数，排在预算之外的才是候选（最早的 20 个不动）', () => {
  const rounds = Array.from({ length: 24 }, (_, i) => user(`u${i}`, [doc(`d${i}`)]))
  const question = user('q', [doc('d24')])
  const candidates = planDocumentInlineCandidates(rounds, question)
  assert.deepEqual(
    candidates.map((item) => item.fileId),
    ['d20', 'd21', 'd22', 'd23', 'd24'],
    '第 21 个起全部是候选，最早的 20 个保持 document 块'
  )
  assert.equal(candidates[0].messageId, 'u20')
  assert.equal(candidates.at(-1).messageId, 'q', '本轮提问的附件排在最后，同样参与判定')
})

test('候选：图片与已并入的附件不占预算，也不会被算成候选', () => {
  const rounds = [user('u1', [img('i1'), inlined('x1'), doc('d1')])]
  const question = user('q', [doc('d2')])
  assert.equal(planDocumentInlineCandidates(rounds, question).length, 0, '只有 2 个文档块')
  // 自定义上限：超出部分才是候选
  assert.deepEqual(
    planDocumentInlineCandidates(rounds, question, 1).map((item) => item.fileId),
    ['d2']
  )
})

test('端到端：25 个 txt 里只有 20 个 document 块，其余 5 个以文本块进入各自提问', () => {
  const history = []
  for (let i = 0; i < 24; i += 1) {
    history.push(user(`u${i}`, [i >= 20 ? inlined(`d${i}`) : doc(`d${i}`)]), assistant(`a${i}`))
  }
  const question = user('q', [inlined('d24')])
  let omittedCalls = 0
  const messages = build(history, question, () => {
    omittedCalls += 1
  })
  assert.equal(countDocuments(messages), 20, '请求里只有 20 个 document 块')
  assert.equal(omittedCalls, 0, '并入之后没有超限，不该再摘附件')
  const texts = allText(messages).join('\n')
  for (const id of ['d20', 'd21', 'd22', 'd23', 'd24']) {
    assert.ok(texts.includes(`正文-${id}`), `${id} 的正文要以文本块进入请求`)
    assert.ok(!texts.includes(`file-${id}`), `${id} 不该再以 document 块出现`)
  }
})

test('端到端：并入的附件即使留着 serverId 也不发 document 块', () => {
  const history = [user('u1', [inlined('x1')]), assistant('a1')]
  const messages = build(history, user('q', [], 'hi'))
  assert.equal(countDocuments(messages), 0)
  assert.ok(allText(messages).join('\n').includes('正文-x1'))
})

test('缓存：跨轮前缀逐字节稳定（并入只发生在尾部，前 20 个文档块与早期消息不变）', () => {
  // 第 21 轮：20 个历史文档 + 本轮第 21 个文件（并入）
  const first = []
  for (let i = 0; i < 20; i += 1) {
    first.push(user(`u${i}`, [doc(`d${i}`)]), assistant(`a${i}`))
  }
  const turn21 = build(first, user('q21', [inlined('d20')]))

  // 第 22 轮：上一轮成为历史，再加第 22 个文件（同样并入）
  const second = [...first, user('q21', [inlined('d20')]), assistant('a21')]
  const turn22 = build(second, user('q22', [inlined('d21')]))

  assert.equal(countDocuments(turn21), 20)
  assert.equal(countDocuments(turn22), 20)
  assert.deepEqual(
    turn22.slice(0, turn21.length),
    turn21,
    '第 22 轮请求的前缀必须与第 21 轮逐字节一致——否则缓存命中会被打掉'
  )
})

test('回归：无法并入的附件仍按保新弃旧摘掉（2.7.79 的硬上限不能破）', () => {
  // 20 个历史文档 + 本轮 1 个 = 21 个，没有一个被并入 → 预算必须自己摘掉 1 个
  const rounds = [
    user('u1', Array.from({ length: 11 }, (_, i) => doc(`h1-${i}`))),
    user('u2', Array.from({ length: 9 }, (_, i) => doc(`h2-${i}`))),
  ]
  const question = user('u3', [doc('n1')], 'latest question')
  const result = planDocumentBudget(rounds, question)
  assert.equal(result.omitted, 1, '没并入时仍然摘掉 1 个')
  const history = [rounds[0], assistant('a1'), rounds[1], assistant('a2')]
  let omitted = -1
  const messages = build(history, question, (count) => {
    omitted = count
  })
  assert.equal(countDocuments(messages), 20)
  assert.equal(omitted, 1)
})

test('接线：store 保住 inline 标记、每轮跑并入判定；加文件弹窗与预检模块已移除', () => {
  const store = readFileSync(new URL('services/chat/store.ts', src), 'utf8')
  assert.match(
    store,
    /\.\.\.\(inline \? \{ inline: true \} : \{\}\)/,
    'sendMessage 落库时要保住 inline 标记（丢了就会被补传成 document 块）'
  )
  assert.match(store, /planDocumentInlineCandidates/, 'store 每轮要跑并入候选判定')
  assert.match(store, /requestDocumentsInlined/, '并入要提示用户')

  const drafts = readFileSync(new URL('services/chat/drafts.ts', src), 'utf8')
  assert.ok(!drafts.includes('documentChoice'), 'drafts 不该再依赖选择窗桥')
  assert.ok(!drafts.includes('documentLimit'), 'drafts 不该再依赖加文件预检')

  const app = readFileSync(new URL('app/App.tsx', src), 'utf8')
  assert.ok(!app.includes('DocumentLimitDialog'), 'App 不该再挂载加文件弹窗')

  for (const path of [
    'services/chat/documentChoice.ts',
    'services/chat/documentLimit.ts',
    'components/chatInput/DocumentLimitDialog.tsx',
  ]) {
    assert.ok(!existsSync(new URL(path, src)), `${path} 应当已删除`)
  }

  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    const text = readFileSync(new URL(`i18n/${file}`, src), 'utf8')
    assert.ok(text.includes('requestDocumentsInlined:'), `${file} 缺少 requestDocumentsInlined`)
    assert.ok(!text.includes('documentLimitDialog'), `${file} 不该再有弹窗文案`)
  }
})
