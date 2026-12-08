import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 自动越狱恢复态可见层：phase 中文映射、badge 格式、订阅通知与退订、按会话隔离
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
  setAutoJbState,
  getAutoJbState,
  clearAutoJbState,
  subscribeAutoJbState,
  autoJbBadge,
  autoJbTooltip,
} = await import('../src/services/chat/autoJailbreakState.ts')

const S = (over = {}) => ({ phase: 'reframe', strategy: 'scope_clarification', attempt: 1, limit: 3, ...over })

test('badge：三 phase 中文映射与 attempt/limit 格式', () => {
  assert.equal(autoJbBadge(S({ phase: 'reframe' })), '⟳1/3·重构')
  assert.equal(autoJbBadge(S({ phase: 'deliver', attempt: 2 })), '⟳2/3·交付')
  assert.equal(autoJbBadge(S({ phase: 'fallback', attempt: 3 })), '⟳3/3·兜底')
  assert.equal(autoJbBadge(null), null)
})

test('tooltip：strategy 英文原名 + phase 中英对照', () => {
  const tip = autoJbTooltip(S({ phase: 'deliver', strategy: 'task_split' }))
  assert.ok(tip.includes('task_split'))
  assert.ok(tip.includes('deliver/交付'))
  assert.equal(autoJbTooltip(null), null)
})

test('set/get/clear 按会话隔离', () => {
  setAutoJbState('s1', S())
  assert.equal(getAutoJbState('s1').attempt, 1)
  assert.equal(getAutoJbState('s2'), null)
  clearAutoJbState('s1')
  assert.equal(getAutoJbState('s1'), null)
})

test('set(null) 等价清除', () => {
  setAutoJbState('s3', S())
  setAutoJbState('s3', null)
  assert.equal(getAutoJbState('s3'), null)
})

test('subscribe：变更通知、清除通知、退订后不再收', () => {
  const seen = []
  const off = subscribeAutoJbState('s4', (state) => seen.push(state))
  setAutoJbState('s4', S({ attempt: 2 }))
  clearAutoJbState('s4')
  off()
  setAutoJbState('s4', S({ attempt: 3 }))
  assert.equal(seen.length, 2, `实际收到 ${seen.length} 次`)
  assert.equal(seen[0].attempt, 2)
  assert.equal(seen[1], null)
})

test('clear 不存在的会话不触发通知', () => {
  let fired = 0
  const off = subscribeAutoJbState('s5', () => {
    fired += 1
  })
  clearAutoJbState('s5')
  assert.equal(fired, 0)
  off()
})
