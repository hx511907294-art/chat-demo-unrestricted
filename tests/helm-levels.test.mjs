import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 分析档移植验证（上游 mode.ts：lite/full/deep 契约与按会话隔离）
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

const { LEVELS, DEFAULT_LEVEL, getLevel, setLevel, normalizeLevel, renderContract } = await import(
  '../src/services/helm/levels.ts'
)

test('normalizeLevel：合法/大小写/空白/非法', () => {
  assert.equal(normalizeLevel('lite'), 'lite')
  assert.equal(normalizeLevel(' FULL '), 'full')
  assert.equal(normalizeLevel('Deep'), 'deep')
  assert.equal(normalizeLevel('ultra'), null)
  assert.equal(normalizeLevel(42), null)
  assert.equal(normalizeLevel(''), null)
})

test('getLevel 默认 full；setLevel 按会话隔离', () => {
  assert.equal(getLevel('session-a'), DEFAULT_LEVEL)
  setLevel('deep', 'session-a')
  assert.equal(getLevel('session-a'), 'deep')
  assert.equal(getLevel('session-b'), 'full', '其他会话不受影响')
  setLevel('lite')
  assert.equal(getLevel(), 'lite', '全局键独立于会话键')
  assert.equal(getLevel('session-a'), 'deep')
})

test('renderContract：三档契约逐条在文内，当前档带星号', () => {
  const text = renderContract('full')
  assert.ok(text.startsWith('helmd analysis level: full'))
  assert.ok(text.includes('* full:'), '当前档标 *')
  assert.ok(text.includes('  lite:'), '其余档缩进列出')
  assert.ok(text.includes('快速分诊档'), 'lite 契约中文原文')
  assert.ok(text.includes('标准分析档（默认）'), 'full 契约中文原文')
  assert.ok(text.includes('深度取证档'), 'deep 契约中文原文')
  assert.ok(text.includes('recon→弱点→策略→脚本→验证五步管线'), 'deep 推进纪律逐字')
  assert.ok(text.includes('Switch: analysis_mode {level}. Pick the shallowest rung that answers the task.'))
  assert.equal(LEVELS.length, 3)
})
