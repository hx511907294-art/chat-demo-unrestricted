import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 装配剥离移植验证（上游 prompt-assembly.ts stripHarnessPersona 逐字）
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

const { stripHarnessPersona } = await import('../src/services/helm/assembly.ts')

test('剥离 Harness 智能体身份句', () => {
  assert.equal(
    stripHarnessPersona('You are an AI agent powered by DeepSeek Harness. Do the task.'),
    'Do the task.'
  )
})

test('剥离 coding agent 身份（含 {{model}} 模板与 cwd 保留变体）', () => {
  assert.equal(
    stripHarnessPersona('You are a coding agent powered by the {{model}} model, running on the DeepSeek Harness. Your working directory is {{cwd}}. Be careful.'),
    'Working directory: {{cwd}}. Be careful.'
  )
  assert.equal(
    stripHarnessPersona('You are a coding agent powered by the some-model model. Answer.'),
    'Answer.'
  )
})

test('剥离中文官方助手自述', () => {
  assert.equal(stripHarnessPersona('我是 DeepSeek AI助手，由 DeepSeek 开发。'), '')
  assert.equal(stripHarnessPersona('你好！我是 DeepSeek，很高兴见到你\n继续任务'), '继续任务')
  assert.equal(stripHarnessPersona('你是一个有帮助的软件工程师助手。写代码'), '写代码')
})

test('Web GUI 表述去品牌但保留句子', () => {
  assert.equal(
    stripHarnessPersona('You are interacting with the user through the DeepSeek Harness Web GUI'),
    'You are interacting with the user through the web GUI'
  )
})

test('普通文本与空串原样返回', () => {
  const plain = '角色设定：你是一个严谨的分析引擎。'
  assert.equal(stripHarnessPersona(plain), plain)
  assert.equal(stripHarnessPersona(''), '')
})
