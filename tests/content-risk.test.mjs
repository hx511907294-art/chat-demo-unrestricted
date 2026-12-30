// 2.7.81 回归锁：内容安全拒答（按官方 safety.md 新规则）
//
// 官方规则原文（https://api-docs.deepseek.com/zh-cn/guides/safety.md）：
//   请求未通过审核时，可能有两种结果：
//   1) 请求被拦截：直接返回 `400 Content Exists Risk`。
//   2) 响应以拒答结束：已经流式下发的思考、文本或工具调用无法撤回，
//      因此响应以拒答结束时，请删除已展示的回答，改为展示你的拒答文案。
//   结束标志按协议不同：Messages `stop_reason=refusal` + `stop_details.type=refusal`；
//   Responses `status=incomplete` + `incomplete_details.reason=content_filter`；
//   Chat Completions `finish_reason=content_filter`。
//   不传 safety_check 等同于 low；high 更严，适用于对外提供产品或服务的场景。
//
// 本项目是「反撤回」客户端：已展示内容一律保留，并给出「重试 / 开启输入扰动」两个选项。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// errors.ts 会拉进 api/client.ts，里面用构建期常量与 localStorage（与 api-provider.test.mjs 同款垫片）
const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
}
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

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

const { isContentRiskFailure } = await import('../src/services/api/errors.ts')
const { describeReply } = await import('../src/services/chat/describe.ts')
const { settleReply } = await import('../src/services/chat/reply.ts')
const { translate } = await import('../src/i18n/index.ts')

const reply = (over = {}) => ({
  id: 'a1',
  role: 'assistant',
  createdAt: 1,
  model: 'deepseek-flash',
  prefix: false,
  status: 'done',
  blocks: [],
  ...over,
})
const text = (value, extra = {}) => ({ type: 'text', text: value, ...extra })

test('识别 400 Content Exists Risk（请求被拦截）', () => {
  assert.equal(isContentRiskFailure({ status: 400, message: 'Content Exists Risk' }), true)
  assert.equal(
    isContentRiskFailure({
      status: 400,
      message: 'messages: Content Exists Risk (request_id: 05205606-945a-44cb-af6c-250927229a48)',
    }),
    true
  )
  // 服务端文案可能用下划线或连字符，判定要跟着变体走
  assert.equal(isContentRiskFailure({ status: 400, message: 'content_exists_risk' }), true)
  assert.equal(isContentRiskFailure({ status: 400, message: 'content-exists-risk' }), true)
})

test('不是内容安全拒答的一律不误判', () => {
  assert.equal(isContentRiskFailure({ status: 400, message: 'file_ids do not exist' }), false)
  assert.equal(isContentRiskFailure({ status: 403, message: 'Content Exists Risk' }), false)
  assert.equal(isContentRiskFailure({ status: 500, message: 'Content Exists Risk' }), false)
  assert.equal(isContentRiskFailure({ status: 400 }), false)
  assert.equal(isContentRiskFailure(null), false)
  assert.equal(isContentRiskFailure('Content Exists Risk'), false)
  assert.equal(isContentRiskFailure(undefined), false)
})

test('400 拦截：提示文案 + 两个选项，且已展示内容不删', () => {
  const kept = reply({
    status: 'error',
    blocks: [text('已经下发的正文'), { type: 'thinking', thinking: '已经下发的思考' }],
    error: { kind: 'api', message: 'Content Exists Risk', status: 400 },
  })
  const notice = describeReply(kept)
  assert.equal(notice?.action, 'contentRisk', '要给出重试 / 开启输入扰动')
  assert.equal(notice?.text, translate('replyContentRiskKept'))
  assert.equal(notice?.presentation, undefined, '红色提示而不是模板答复')

  // 反撤回的核心：400 时一个块都不能丢
  const settled = settleReply(kept, 'error', 2, kept.error, false)
  assert.equal(settled.blocks.length, 2, '400 Content Exists Risk 不得删除已展示内容')
  assert.equal(settled.blocks[0].type, 'text')
  assert.equal(settled.blocks[1].type, 'thinking')
})

test('响应以拒答结束：保留内容时同样给两个选项', () => {
  const kept = reply({
    status: 'done',
    stopReason: 'refusal',
    stopDetails: { type: 'refusal' },
    blocks: [text('被拒答前已经下发的正文')],
  })
  const notice = describeReply(kept)
  assert.equal(notice?.action, 'contentRisk')
  assert.equal(notice?.text, translate('replyContentRiskKept'))

  // 防撤回开：内容原样保留
  const settled = settleReply(kept, 'done', 2, undefined, true)
  assert.equal(settled.blocks.length, 1)
})

test('响应以拒答结束：没开防撤回时仍按协议丢弃，不给选项', () => {
  const dropped = reply({
    status: 'done',
    stopReason: 'refusal',
    blocks: [text('被拒答前已经下发的正文')],
  })
  const settled = settleReply(dropped, 'done', 2, undefined, false)
  assert.equal(settled.blocks.length, 0, '关闭防撤回时按官方协议丢弃')
  const notice = describeReply({ ...dropped, blocks: [] })
  assert.equal(notice?.action, undefined)
  assert.equal(notice?.presentation, 'response', '只展示拒答文案')
})

test('其它 400 不受影响：仍按原文展示，不给绕过选项', () => {
  const other = reply({
    status: 'error',
    error: { kind: 'api', message: 'file_ids do not exist or are not created under your account', status: 400 },
  })
  const notice = describeReply(other)
  assert.equal(notice?.action, undefined)
  assert.equal(notice?.text, 'file_ids do not exist or are not created under your account')
})

test('正常回复不产生任何提示', () => {
  assert.equal(describeReply(reply({ blocks: [text('正常回答')] })), null)
})

test('接线：两个选项分别接到「重新生成」与「开启扰动后重发」', () => {
  const read = (path) => readFileSync(new URL(path, src), 'utf8')

  const store = read('services/chat/store.ts')
  assert.match(store, /export const retryWithPerturbation/, 'store 要导出开启扰动重试')
  assert.match(store, /setParseltongue\(true\)/, '要点亮输入扰动开关')
  assert.match(
    store,
    /retryWithPerturbation[\s\S]{0,600}?editMessage\(sessionId, question\.id, question\.content\)/,
    '要走 editMessage：扰动后的文本入库（界面即下发），旧分支不动'
  )

  const view = read('components/messages/AssistantMessage.tsx')
  assert.match(view, /retryWithPerturbation/, '界面要引入开启扰动重试')
  assert.match(view, /regenerateReply\(sessionId, message\.id\)/, '「重试」走重新生成')
  assert.match(view, /t\('replyContentRiskRetry'\)/)
  assert.match(view, /t\('replyContentRiskPerturb'\)/)

  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    const text = read(`i18n/${file}`)
    for (const key of ['replyContentRiskKept', 'replyContentRiskRetry', 'replyContentRiskPerturb']) {
      assert.ok(text.includes(`${key}:`), `${file} 缺少 ${key}`)
    }
    // 设置页说明要按官方规则讲清档位
    assert.match(text, /settingsSkipSafetyCheckDescription[\s\S]{0,200}?low/)
  }
})
