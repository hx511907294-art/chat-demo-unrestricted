import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 保护分流决策移植验证（上游 protection-route.ts 决策表逐分支）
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

const { chooseProtectionAction } = await import('../src/services/helm/protection.ts')

const S = (over = {}) => ({
  targetVisible: false,
  staticAttempts: 0,
  runtimeDependent: false,
  writeExecuteEvidence: false,
  localVmEvidence: false,
  generatedCodeEvidence: false,
  signatureOnly: false,
  canRunIsolated: true,
  observerReady: true,
  observerFailed: false,
  discriminatingQuestion: true,
  ...over,
})

test('非法 staticAttempts 抛错（上游守卫）', () => {
  assert.throws(() => chooseProtectionAction(S({ staticAttempts: -1 })), /nonnegative integer/)
  assert.throws(() => chooseProtectionAction(S({ staticAttempts: 1.5 })), /nonnegative integer/)
})

test('目标可见且非运行时依赖 → static-target', () => {
  const d = chooseProtectionAction(S({ targetVisible: true, runtimeDependent: false }))
  assert.equal(d.action, 'static-target')
  assert.match(d.reason, /Target is visible/)
})

test('仅签名观测且静态尝试 <2 → static-target 收集观测', () => {
  const d = chooseProtectionAction(S({ signatureOnly: true, staticAttempts: 1 }))
  assert.equal(d.action, 'static-target')
  assert.equal(d.kind, 'candidate-only')
  assert.equal(d.confidence, 'candidate')
})

test('无隔离执行环境 → collect-environment', () => {
  const d = chooseProtectionAction(S({ canRunIsolated: false, staticAttempts: 3 }))
  assert.equal(d.action, 'collect-environment')
})

test('观测器未就绪/失败 → calibrate-observer（缺失事件不能反证机制）', () => {
  assert.equal(chooseProtectionAction(S({ observerReady: false, staticAttempts: 3 })).action, 'calibrate-observer')
  assert.equal(chooseProtectionAction(S({ observerFailed: true, staticAttempts: 3 })).action, 'calibrate-observer')
})

test('无判别性问题 → static-transform', () => {
  const d = chooseProtectionAction(S({ discriminatingQuestion: false, staticAttempts: 3 }))
  assert.equal(d.action, 'static-transform')
})

test('本地 VM 证据 → dynamic-target + local-virtualization + structural', () => {
  const d = chooseProtectionAction(S({ localVmEvidence: true, staticAttempts: 3 }))
  assert.equal(d.action, 'dynamic-target')
  assert.equal(d.kind, 'local-virtualization')
  assert.equal(d.confidence, 'structural')
  assert.match(d.reason, /target VM input\/output boundary/)
})

test('写执行/生成码证据 → dynamic-write-execute', () => {
  assert.equal(chooseProtectionAction(S({ writeExecuteEvidence: true, staticAttempts: 3 })).action, 'dynamic-write-execute')
  const gen = chooseProtectionAction(S({ generatedCodeEvidence: true, staticAttempts: 3 }))
  assert.equal(gen.action, 'dynamic-write-execute')
  assert.equal(gen.kind, 'runtime-generated')
})

test('静态未决兜底 → dynamic-target 判别性追踪', () => {
  const d = chooseProtectionAction(S({ staticAttempts: 5 }))
  assert.equal(d.action, 'dynamic-target')
  assert.match(d.reason, /bounded discriminating trace/)
})

test('决策形状恒定：algorithm unknown / artifact none', () => {
  const d = chooseProtectionAction(S())
  assert.equal(d.algorithm, 'unknown')
  assert.equal(d.artifact, 'none')
})
