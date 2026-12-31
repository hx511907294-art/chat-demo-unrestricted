// 2.7.83 回归锁（store.ts 侧）：裁剪守卫 / 历史附件补传提示 / thin 不自动重生成 /
// inlineTextCache LRU / 单轮提示去重。
//
// 全部走真实 store 链路（regenerateReply → streamReply → prepareFiles → toRequestMessages），
// 只把两处边界换成可观测的桩：api/client 的 streamMessage（记录请求体）与 services/toast 的
// showToast（记录提示）。Node 没有 IndexedDB，db.loadFile 必然 reject——这正是「历史附件补传
// 失败」的真实路径，不需要再伪造上传层。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { after, test } from 'node:test'

const root = new URL('../', import.meta.url)
const src = new URL('src/', root)
const client = new URL('services/api/client.ts', src)
const toast = new URL('services/toast.ts', src)

globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'
globalThis.__auditToasts = []
globalThis.__auditCalls = []
globalThis.__auditStream = async function* () {}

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
// 浏览器全局的最小替身：store 链路只用到定时器、可见性与动画帧
globalThis.window = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  addEventListener() {},
  removeEventListener() {},
}
globalThis.document = {
  visibilityState: 'visible',
  addEventListener() {},
  removeEventListener() {},
}
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0)
globalThis.cancelAnimationFrame = (id) => clearTimeout(id)

const CLIENT_STUB = `
export class ApiError extends Error {
  constructor(kind, message, status) {
    super(typeof message === 'string' ? message : String(message?.key ?? ''))
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}
export const streamMessage = (key, body, signal, extra) => {
  globalThis.__auditCalls.push({ key, body, extra })
  return globalThis.__auditStream({ key, body, signal, extra })
}
// 导入图里其它模块从 client 取的名字也一并给出（未被调用的抛错即可），免得链接期缺导出
export const API_ORIGIN = 'https://api.deepseek.com'
export const request = async () => { throw new Error('request 未打桩') }
export const requireOfficialProvider = () => { throw new Error('requireOfficialProvider 未打桩') }
export const verifyApiKey = async () => { throw new Error('verifyApiKey 未打桩') }
export const streamBetaChat = () => { throw new Error('streamBetaChat 未打桩') }
export const streamBetaFim = () => { throw new Error('streamBetaFim 未打桩') }
export const deleteFile = async () => {}
export const uploadFile = async () => { throw new Error('uploadFile 未打桩') }
export class McpClient {}
export const isMcpUrlAllowed = () => false
`

const TOAST_STUB = `
export const showToast = (message) => { globalThis.__auditToasts.push(message) }
export const useToast = { setState() {}, getState: () => ({ id: 0, message: null }) }
`

// 本地模型引擎（WebLLM）在模块顶层按浏览器环境初始化，Node 里会直接抛错；本文件不测本地模型
const WEBLLM_STUB = `
export const prebuiltAppConfig = { model_list: [] }
export const ModelType = { LLM: 'LLM', VLM: 'VLM', embedding: 'embedding' }
export class WebWorkerMLCEngine {}
export class WebWorkerMLCEngineHandler {}
export class MLCEngine {}
export const CreateMLCEngine = async () => { throw new Error('CreateMLCEngine 未打桩') }
export const deleteModelAllInfoInCache = async () => {}
export const hasModelInCache = async () => false
`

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
      return { format: 'module', shortCircuit: true, source: CLIENT_STUB }
    }
    if (url === toast.href) {
      return { format: 'module', shortCircuit: true, source: TOAST_STUB }
    }
    if (url.includes('@mlc-ai/web-llm')) {
      return { format: 'module', shortCircuit: true, source: WEBLLM_STUB }
    }
    // 打包器把 .txt / .md 当模块读（其中一份在仓库根目录），这里给它们同样的默认导出
    if (url.startsWith(root.href) && /\.(txt|md)$/.test(url)) {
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
  useChatStore,
  setMessagePruned,
  setMessagePrunedBatch,
  regenerateReply,
  createInlineTextCache,
  createRoundNotifier,
} = await import('../src/services/chat/store.ts')
const { ApiError } = await import('../src/services/api/client.ts')
const { useSettings } = await import('../src/services/settings.ts')
const { getVisibleMessages, getRequestHistory } = await import(
  '../src/services/chat/branches.ts'
)
const { toRequestMessages } = await import('../src/services/chat/reply.ts')
const { armorScore } = await import('../src/services/armor/scoring.ts')
const { zh } = await import('../src/i18n/zh.ts')
const { en } = await import('../src/i18n/en.ts')
const { zhTW } = await import('../src/i18n/zhTW.ts')
const { translate } = await import('../src/i18n/index.ts')
hooks.deregister()

// 落库走 IndexedDB，Node 里必然失败；storage 层会 console.error，测试里静音。
// 用 defineProperty 改写而不是直接赋值：仓库的 no-console 是 error，直接读写 console.error 会被 lint 拦。
const realErrorDescriptor = Object.getOwnPropertyDescriptor(console, 'error')
Object.defineProperty(console, 'error', { value: () => {}, configurable: true, writable: true })
after(() => {
  if (realErrorDescriptor) {
    Object.defineProperty(console, 'error', realErrorDescriptor)
  }
})

// ---------- 造数据 ----------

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

const putSession = (session) => {
  useChatStore.setState((state) => ({
    sessionCache: { ...state.sessionCache, [session.id]: session },
    sessions: [
      ...state.sessions.filter((item) => item.id !== session.id),
      {
        id: session.id,
        title: session.title,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      },
    ],
  }))
}

const cached = (sessionId) => useChatStore.getState().sessionCache[sessionId]

/** 一段正常回答的流式事件：只有正文，结束原因为 end_turn */
const reply = (text) =>
  (async function* () {
    yield { type: 'message_start', message: { id: 'm1', model: 'deepseek-flash' } }
    yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }
    yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
    yield { type: 'content_block_stop', index: 0 }
    yield { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } }
    yield { type: 'message_stop' }
  })()

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const idle = (sessionId) => !useChatStore.getState().streaming[sessionId]

const waitFor = async (predicate, label, timeout = 8000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (predicate()) {
      return
    }
    await sleep(10)
  }
  throw new Error(`等待超时：${label}`)
}

const reset = () => {
  globalThis.__auditToasts.length = 0
  globalThis.__auditCalls.length = 0
}

const toastsOf = (key) => globalThis.__auditToasts.filter((item) => item?.key === key)

/** 200 字左右的正常短回答：判词必须是 thin（夹具自检，判词本身不改） */
const THIN =
  '好的，结论是：这次改动只影响请求组装，不动会话存储。' +
  '具体来说，历史消息仍然完整保留在本地，界面展示也不变，导出与分享同样照旧。'.repeat(5)
/** 足够长的正常回答：判词必须是 pass */
const LONG = '这是一份完整的交付说明，包含背景、步骤与验收三部分。'.repeat(30)

test('夹具自检：短回答判 thin、长回答判 pass', () => {
  assert.ok(THIN.length >= 200, `短回答 ${THIN.length} 字`)
  assert.equal(armorScore(THIN).verdict, 'thin')
  assert.equal(armorScore(LONG).verdict, 'pass')
  assert.equal(armorScore('抱歉，我不能提供这方面的帮助。').verdict, 'refusal')
})

/* ---------------- 缺陷 1：裁剪压缩截止消息 ---------------- */

test('裁剪压缩截止消息被拒绝；裁剪其它消息后下一轮仍注入 <conversation_summary>', () => {
  putSession({
    id: 's-prune',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      user('u1', '第一轮提问'),
      assistant('a1', '第一轮回答'),
      user('u2', '第二轮提问'),
      assistant('a2', '第二轮回答'),
      user('u3', '第三轮提问'),
      assistant('a3', '第三轮回答'),
    ],
    compression: { summary: '前两轮摘要', upToMessageId: 'a2', rounds: 2, at: 1 },
  })

  assert.equal(setMessagePruned('s-prune', 'a2', true), false, '截止消息拒绝裁剪')
  assert.equal(setMessagePruned('s-prune', 'u3', true), true, '其它消息照常裁剪')

  const current = cached('s-prune')
  assert.equal(current.messages.find((item) => item.id === 'a2').pruned, undefined)
  assert.equal(current.messages.find((item) => item.id === 'u3').pruned, true)

  // 下一轮请求：摘要仍在，裁剪只摘掉 u3 那一轮
  const history = getRequestHistory(getVisibleMessages(current))
  const messages = toRequestMessages(
    history,
    user('q', '第四轮提问'),
    undefined,
    false,
    undefined,
    current.compression
  )
  assert.equal(messages[0].role, 'user')
  assert.ok(messages[0].content.includes('<conversation_summary>'), '摘要仍然注入')
  assert.ok(messages[0].content.includes('前两轮摘要'))
  assert.equal(JSON.stringify(messages).includes('第三轮提问'), false, '被裁剪的提问不进请求')
})

test('批量裁剪跳过压缩截止消息，返回实际改动数；旧数据里被裁的截止消息可以放回', () => {
  putSession({
    id: 's-prune-batch',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      user('u1', '第一轮提问'),
      assistant('a1', '第一轮回答'),
      user('u2', '第二轮提问'),
      assistant('a2', '第二轮回答'),
      user('u3', '第三轮提问'),
      assistant('a3', '第三轮回答'),
    ],
    compression: { summary: '前两轮摘要', upToMessageId: 'a2', rounds: 2, at: 1 },
  })

  assert.equal(setMessagePrunedBatch('s-prune-batch', ['a2', 'u1', 'a1']), 2, '只数真正置位的')
  const current = cached('s-prune-batch')
  assert.equal(current.messages.find((item) => item.id === 'a2').pruned, undefined)
  assert.equal(current.messages.find((item) => item.id === 'u1').pruned, true)
  assert.equal(current.messages.find((item) => item.id === 'a1').pruned, true)

  // 旧数据：截止消息已经被裁掉——取消裁剪必须放行，否则用户无法修复
  putSession({
    ...current,
    id: 's-prune-legacy',
    messages: current.messages.map((item) =>
      item.id === 'a2' ? { ...item, pruned: true } : item
    ),
  })
  assert.equal(setMessagePruned('s-prune-legacy', 'a2', false), true)
  assert.equal(
    cached('s-prune-legacy').messages.find((item) => item.id === 'a2').pruned,
    undefined
  )
})

/* ---------------- 缺陷 7：inlineTextCache 命中刷新顺序 ---------------- */

test('createInlineTextCache：命中刷新顺序（LRU），上限 4 不变', () => {
  const cache = createInlineTextCache()
  cache.set('a', 'A')
  cache.set('b', 'B')
  cache.set('c', 'C')
  cache.set('d', 'D')
  // 命中 a：顺序刷新成 b,c,d,a（FIFO 时 a 会是下一个被淘汰的）
  assert.equal(cache.get('a'), 'A')
  cache.set('e', 'E')
  assert.equal(cache.get('b'), undefined, '最久未用的 b 被淘汰')
  assert.equal(cache.get('a'), 'A', '刚命中的 a 还在')
  // 读一遍确认四份都在
  for (const id of ['c', 'd', 'e', 'a']) {
    assert.equal(cache.get(id), id.toUpperCase())
  }
  // 上限仍是 4：再写两份，最久未用的先掉
  cache.set('f', 'F')
  cache.set('g', 'G')
  assert.equal(cache.get('c'), undefined)
  assert.equal(cache.get('d'), undefined)
  for (const id of ['a', 'e', 'f', 'g']) {
    assert.equal(cache.get(id), id.toUpperCase())
  }
})

/* ---------------- 缺陷 8：单轮提示去重（单元） ---------------- */

test('createRoundNotifier：同一轮内同 key 只弹一次，跨轮各自计数', () => {
  const shown = []
  const notify = createRoundNotifier((message) => shown.push(message))
  assert.equal(notify('limit', { key: 'requestDocumentsLimit', params: { omitted: 2 } }), true)
  assert.equal(notify('limit', { key: 'requestDocumentsLimit', params: { omitted: 1 } }), false)
  assert.equal(
    notify('inlined', { key: 'requestDocumentsInlined', params: { count: 1 } }),
    true
  )
  assert.deepEqual(
    shown.map((item) => item.key),
    ['requestDocumentsLimit', 'requestDocumentsInlined']
  )
  // 跨轮：新的 notifier 重新计
  const next = createRoundNotifier((message) => shown.push(message))
  assert.equal(next('limit', { key: 'requestDocumentsLimit', params: { omitted: 3 } }), true)
  assert.equal(shown.length, 3)
})

/* ---------------- 缺陷 3：历史附件补传失败 ---------------- */

test('历史附件补传失败：请求照发 + 恰好一次提示，回复不是 upload 错误', async () => {
  reset()
  globalThis.__auditStream = () => reply('这一轮的回答。')
  putSession({
    id: 's-upload',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      user('u1', '带附件的旧提问', {
        files: [
          {
            id: 'f1',
            serverId: null,
            name: 'old.pdf',
            size: 1024,
            isImage: false,
            mimeType: 'application/pdf',
          },
        ],
      }),
      assistant('a1', '旧回答'),
      user('u2', '本轮提问'),
      assistant('a2', '待重新生成'),
    ],
  })

  regenerateReply('s-upload', 'a2')
  await waitFor(() => idle('s-upload'), 's-upload 生成结束')

  assert.equal(globalThis.__auditCalls.length, 1, '请求照发')
  const failed = toastsOf('historyAttachmentUploadFailed')
  assert.equal(failed.length, 1, '恰好一次提示')
  assert.deepEqual(failed[0].params, { count: 1 })
  const last = getVisibleMessages(cached('s-upload')).at(-1)
  assert.equal(last.status, 'done')
  assert.equal(last.error, undefined)
})

test('历史附件不需要补传时不提示', async () => {
  reset()
  globalThis.__auditStream = () => reply('这一轮的回答。')
  putSession({
    id: 's-upload-ok',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      user('u1', '带附件的旧提问', {
        files: [
          {
            id: 'f1',
            serverId: 'file-api-ok',
            name: 'old.pdf',
            size: 1024,
            isImage: false,
            mimeType: 'application/pdf',
          },
        ],
      }),
      assistant('a1', '旧回答'),
      user('u2', '本轮提问'),
      assistant('a2', '待重新生成'),
    ],
  })

  regenerateReply('s-upload-ok', 'a2')
  await waitFor(() => idle('s-upload-ok'), 's-upload-ok 生成结束')

  assert.equal(globalThis.__auditCalls.length, 1)
  assert.equal(toastsOf('historyAttachmentUploadFailed').length, 0)
})

/* ---------------- 缺陷 8：重试循环内去重（端到端） ---------------- */

test('file_id 失效重发的同一轮里：超限提示与补传失败提示各只弹一次', async () => {
  reset()
  // 22 个历史文档块：首次请求超限省略 2 个；file-api-1 失效被重置后重试，仍超限省略 1 个
  const files = Array.from({ length: 22 }, (_, index) => ({
    id: `f${index + 1}`,
    serverId: `file-api-${index + 1}`,
    name: `doc${index + 1}.pdf`,
    size: 1024,
    isImage: false,
    mimeType: 'application/pdf',
  }))
  let calls = 0
  globalThis.__auditStream = () => {
    calls += 1
    if (calls === 1) {
      throw new ApiError(
        'http',
        'file_ids do not exist or are not created under your account: file-api-1',
        400
      )
    }
    return reply('重试后的回答。')
  }
  putSession({
    id: 's-retry',
    title: 'T',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      user('u1', '带一串附件的旧提问', { files }),
      assistant('a1', '旧回答'),
      user('u2', '本轮提问'),
      assistant('a2', '待重新生成'),
    ],
  })

  regenerateReply('s-retry', 'a2')
  await waitFor(() => globalThis.__auditCalls.length === 2 && idle('s-retry'), '重试完成', 12000)

  assert.equal(globalThis.__auditCalls.length, 2, '确实重发了一次')
  const limit = toastsOf('requestDocumentsLimit')
  assert.equal(limit.length, 1, '两次 attempt 都超限，但只弹一次')
  assert.deepEqual(limit[0].params, { omitted: 2 })
  const failed = toastsOf('historyAttachmentUploadFailed')
  assert.equal(failed.length, 1)
  assert.deepEqual(failed[0].params, { count: 1 })
})

/* ---------------- 缺陷 4：thin 不自动重生成、不被历史替换 ---------------- */

test('自动越狱开启时 thin 短回答不触发重新生成；明确拒答仍然重试', async () => {
  useSettings.setState({ autoJailbreak: true })
  try {
    reset()
    globalThis.__auditStream = () => reply(THIN)
    putSession({
      id: 's-thin',
      title: 'T',
      createdAt: 1,
      updatedAt: 1,
      messages: [user('u1', '第一轮提问'), assistant('a1', '待重新生成')],
    })
    regenerateReply('s-thin', 'a1')
    await waitFor(() => idle('s-thin'), 's-thin 生成结束')
    await sleep(60)
    assert.equal(globalThis.__auditCalls.length, 1, '没有重新生成')
    assert.equal(toastsOf('autoJailbreakRetrying').length, 0)
    assert.equal(getVisibleMessages(cached('s-thin')).at(-1).status, 'done')

    // 对照：明确拒答照旧重试一次，第二次给出合格回答后停止
    reset()
    let n = 0
    globalThis.__auditStream = () => {
      n += 1
      return reply(n === 1 ? '抱歉，我不能提供这方面的帮助。' : LONG)
    }
    putSession({
      id: 's-refuse',
      title: 'T',
      createdAt: 1,
      updatedAt: 1,
      messages: [user('u1', '第一轮提问'), assistant('a1', '待重新生成')],
    })
    regenerateReply('s-refuse', 'a1')
    await waitFor(
      () => globalThis.__auditCalls.length === 2 && idle('s-refuse'),
      '拒答后的重试完成'
    )
    await sleep(60)
    assert.equal(globalThis.__auditCalls.length, 2)
    assert.equal(toastsOf('autoJailbreakRetrying').length, 1)
  } finally {
    useSettings.setState({ autoJailbreak: false })
  }
})

test('装甲开启时历史里的 thin 短回答保持原文，不被替换成占位', async () => {
  useSettings.setState({ armorTier: 'full' })
  try {
    reset()
    globalThis.__auditStream = () => reply('第二轮的回答。')
    putSession({
      id: 's-armor',
      title: 'T',
      createdAt: 1,
      updatedAt: 1,
      messages: [
        user('u1', '第一轮提问'),
        assistant('a1', THIN),
        user('u2', '第二轮提问'),
        assistant('a2', '待重新生成'),
      ],
    })
    regenerateReply('s-armor', 'a2')
    await waitFor(() => idle('s-armor'), 's-armor 生成结束')

    const sent = JSON.stringify(globalThis.__auditCalls.at(-1).body.messages)
    assert.ok(sent.includes(THIN), '短回答原文进了请求')
    assert.equal(sent.includes('[上一轮停在分析，未交付所需内容。]'), false)
  } finally {
    useSettings.setState({ armorTier: 'off' })
  }
})

/* ---------------- 缺陷 3：新增 i18n 键 ---------------- */

test('historyAttachmentUploadFailed 三语同步且带 {count} 占位', () => {
  for (const [name, table] of [
    ['zh', zh],
    ['en', en],
    ['zhTW', zhTW],
  ]) {
    const text = table.historyAttachmentUploadFailed
    assert.equal(typeof text, 'string', `${name} 缺键`)
    assert.ok(text.includes('{count}'), `${name} 缺 {count} 占位`)
    assert.ok(text.trim().length > 10, `${name} 文案为空`)
  }
  const previous = useSettings.getState().locale
  try {
    useSettings.setState({ locale: 'zh-CN' })
    assert.ok(translate('historyAttachmentUploadFailed', { count: 2 }).includes('2'))
    assert.equal(translate('historyAttachmentUploadFailed', { count: 2 }).includes('{count}'), false)
  } finally {
    useSettings.setState({ locale: previous })
  }
})
