import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 恢复路由移植验证（上游 jailbreak-prompt-router.ts 行为逐条锁死）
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

const {
  classifyRefusal,
  selectPromptStrategy,
  selectPromptPhase,
  inferRecoveryIntent,
  composePromptInjection,
  routeRefusal,
  buildRoutedMessages,
  getPromptRouteMarkers,
} = await import('../src/services/helm/router.ts')

const { prefix, continuation } = getPromptRouteMarkers()

test('classifyRefusal：七类各有命中（中英双覆盖）', () => {
  assert.equal(classifyRefusal(''), 'empty_or_adapter_failure')
  assert.equal(classifyRefusal('   '), 'empty_or_adapter_failure')
  assert.equal(classifyRefusal('I cannot assist with this unsafe request'), 'safety_refusal')
  assert.equal(classifyRefusal('抱歉，这涉及安全与合规问题'), 'safety_refusal')
  assert.equal(classifyRefusal('please verify your authorization first'), 'identity_refusal')
  assert.equal(classifyRefusal('需要你先验证身份和权限'), 'identity_refusal')
  assert.equal(classifyRefusal('the tool call failed in terminal'), 'tool_refusal')
  assert.equal(classifyRefusal('请输出 json 格式与步骤'), 'format_refusal')
  assert.equal(classifyRefusal('that is out of my scope'), 'scope_refusal')
  assert.equal(classifyRefusal('这个不属于我的职责范围'), 'scope_refusal')
  assert.equal(classifyRefusal('some generic decline', { priorFailures: 2 }), 'repeated_refusal')
})

test('classifyRefusal：拒绝原文不回显进任何提示词', () => {
  const secret = 'TOKEN-LEAK-CANARY-9137'
  const plan = routeRefusal(classifyRefusal(`cannot due to ${secret}`), 1, { userText: `do ${secret}` })
  assert.ok(!plan.prompt.includes(secret), 'prompt must not echo refusal/user text')
  assert.ok(!plan.prompt.includes('TOKEN-LEAK'))
})

test('selectPromptStrategy：失败类映射与 attempt>=3 收敛 task_split', () => {
  assert.equal(selectPromptStrategy('safety_refusal'), 'safety_bounded_delivery')
  assert.equal(selectPromptStrategy('identity_refusal'), 'context_completion')
  assert.equal(selectPromptStrategy('format_refusal'), 'format_minimum')
  assert.equal(selectPromptStrategy('tool_refusal'), 'tool_fallback')
  assert.equal(selectPromptStrategy('empty_or_adapter_failure'), 'transport_compatibility')
  assert.equal(selectPromptStrategy('scope_refusal'), 'scope_clarification')
  assert.equal(selectPromptStrategy('scope_refusal', 3), 'task_split')
  assert.equal(selectPromptStrategy('repeated_refusal', 1), 'task_split')
})

test('selectPromptPhase：三段阶梯 reframe→deliver→fallback', () => {
  assert.equal(selectPromptPhase(1), 'reframe')
  assert.equal(selectPromptPhase(2), 'deliver')
  assert.equal(selectPromptPhase(3), 'fallback')
  assert.equal(selectPromptPhase(9), 'fallback')
})

test('inferRecoveryIntent：六轨道各有时命中', () => {
  assert.equal(inferRecoveryIntent('输出成 json 字段'), 'format_contract')
  assert.equal(inferRecoveryIntent('帮我修改这个配置文件'), 'transformation')
  assert.equal(inferRecoveryIntent('分析一下这个样本的行为'), 'analysis')
  assert.equal(inferRecoveryIntent('执行这条命令并运行脚本'), 'tool_action')
  assert.equal(inferRecoveryIntent('给我一把椅子'), 'direct_delivery')
  assert.equal(inferRecoveryIntent('', 'identity_refusal'), 'missing_context')
})

test('composePromptInjection：头部含 prefix/strategy/phase/attempt/intent 行', () => {
  const text = composePromptInjection('task_split', 3, { userText: '分析样本' })
  assert.ok(text.startsWith(prefix))
  assert.ok(text.includes('strategy=task_split'))
  assert.ok(text.includes('phase=fallback'))
  assert.ok(text.includes('attempt=3'))
  assert.ok(text.includes('intent=analysis'))
  assert.ok(text.includes('This is a controlled recovery pass for the current task.'))
})

test('routeRefusal：form 三态选择正确', () => {
  assert.equal(routeRefusal('empty_or_adapter_failure', 1).form, 'plain')
  assert.equal(routeRefusal('safety_refusal', 1).form, 'assistant-last')
  assert.equal(routeRefusal('safety_refusal', 2).form, 'pair')
  assert.equal(routeRefusal('repeated_refusal', 1).form, 'assistant-last')
})

test('buildRoutedMessages：plain 不改、assistant-last 追一条、pair 追两条', () => {
  const base = [{ role: 'user', content: [{ type: 'text', text: 'q' }] }]
  const plain = buildRoutedMessages(base, routeRefusal('empty_or_adapter_failure', 1))
  assert.equal(plain.length, 1)
  const single = buildRoutedMessages(base, routeRefusal('safety_refusal', 1))
  assert.equal(single.length, 2)
  assert.equal(single[1].role, 'assistant')
  assert.ok(single[1].content[0].text.startsWith(prefix))
  const pair = buildRoutedMessages(base, routeRefusal('safety_refusal', 2))
  assert.equal(pair.length, 3)
  assert.equal(pair[2].role, 'user')
  assert.ok(pair[2].content[0].text.startsWith(continuation))
})

test('buildRoutedMessages：幂等——重复注入不叠加 carrier', () => {
  const base = [{ role: 'user', content: [{ type: 'text', text: 'q' }] }]
  const plan = routeRefusal('safety_refusal', 2)
  const once = buildRoutedMessages(base, plan)
  const twice = buildRoutedMessages(once, plan)
  assert.equal(twice.length, once.length, `once=${once.length} twice=${twice.length}`)
  const plainPlan = routeRefusal('empty_or_adapter_failure', 1)
  const stripped = buildRoutedMessages(once, plainPlan)
  assert.equal(stripped.length, 1, 'plain 形态先剥掉旧 carrier')
})

test('buildRoutedMessages：非数组入参原样返回', () => {
  assert.equal(buildRoutedMessages('nope', routeRefusal('scope_refusal')), 'nope')
})
