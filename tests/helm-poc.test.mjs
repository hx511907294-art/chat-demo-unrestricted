import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d PoC 配方移植验证（上游 poc.ts：配方表逐字 + 三态判定 + 浏览器运行器安全边界）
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

const { POC_RECIPES, recipeById, renderPocRequest, classifyPoc, runPocRecipe } = await import(
  '../src/services/helm/poc.ts'
)

test('配方表 7 条与上游一致', () => {
  assert.equal(POC_RECIPES.length, 7)
  assert.deepEqual(
    POC_RECIPES.map((r) => r.id),
    ['http-diff', 'sqli-boolean', 'path-traversal', 'idor', 'xss-canary', 'jwt-none', 'state-change']
  )
  for (const recipe of POC_RECIPES) {
    assert.ok(recipe.vulnClass && recipe.description && recipe.successRegex, recipe.id)
    assert.ok(recipe.positive.method && recipe.negative.method, recipe.id)
    assert.equal(typeof recipe.safe, 'boolean', recipe.id)
  }
  assert.equal(recipeById('idor')?.vulnClass, 'idor')
  assert.equal(recipeById('nope'), undefined)
})

test('classifyPoc 三态判定逐条', () => {
  assert.equal(classifyPoc(true, false).verdict, 'verified')
  assert.equal(classifyPoc(true, true).verdict, 'inconclusive')
  assert.equal(classifyPoc(false, false).verdict, 'refuted')
  assert.equal(classifyPoc(false, true).verdict, 'refuted')
  assert.ok(classifyPoc(true, false).reason.includes('control did not hit'))
})

test('renderPocRequest 合并 headers/body', () => {
  const recipe = recipeById('http-diff')
  const rendered = renderPocRequest(recipe.positive, { headers: { 'x-extra': '1' } })
  assert.equal(rendered.method, 'GET')
  assert.equal(rendered.headers['x-poc'], '1')
  assert.equal(rendered.headers['x-extra'], '1')
  const state = recipeById('state-change')
  const withBody = renderPocRequest(state.positive, {})
  assert.equal(withBody.body, '{}')
  assert.equal(withBody.headers['content-type'], 'application/json')
})

const stubFetch = (positiveText, negativeText) => {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    // 第一次调用是 positive、第二次是 negative（runPocRecipe 的发送顺序）；
    // 带 x-poc 头的配方同时校验头语义
    const headerMarker = init?.headers?.['x-poc']
    const useNegative = headerMarker !== undefined ? headerMarker === '0' : calls.length === 2
    return {
      status: 200,
      text: async () => (useNegative ? negativeText : positiveText),
    }
  }
  impl.calls = calls
  return impl
}

test('runPocRecipe：verified 路径（正向命中、负向不命中）', async () => {
  const fetchImpl = stubFetch('login success for admin', 'plain page')
  const result = await runPocRecipe(recipeById('sqli-boolean'), 'https://target.example/q', fetchImpl)
  assert.equal(result.verdict, 'verified')
  assert.equal(fetchImpl.calls.length, 2)
})

test('runPocRecipe：inconclusive（两侧都命中）与 refuted（都不命中）', async () => {
  const both = await runPocRecipe(
    recipeById('sqli-boolean'),
    'https://target.example/q',
    stubFetch('admin', 'admin')
  )
  assert.equal(both.verdict, 'inconclusive')
  const neither = await runPocRecipe(
    recipeById('sqli-boolean'),
    'https://target.example/q',
    stubFetch('nothing', 'nothing')
  )
  assert.equal(neither.verdict, 'refuted')
})

test('runPocRecipe：safe:false 拒绝执行不发请求', async () => {
  const fetchImpl = stubFetch('ok', 'ok')
  const result = await runPocRecipe(recipeById('state-change'), 'https://target.example/x', fetchImpl)
  assert.equal(result.verdict, 'inconclusive')
  assert.ok(result.reason.includes('needs-approval'))
  assert.equal(fetchImpl.calls.length, 0)
})

test('runPocRecipe：非 http(s) 协议拒绝（javascript:/data:/file:）', async () => {
  const fetchImpl = stubFetch('x', 'x')
  for (const url of ['javascript:alert(1)', 'data:text/html,root:', 'file:///etc/passwd', 'not-a-url']) {
    const result = await runPocRecipe(recipeById('path-traversal'), url, fetchImpl)
    assert.equal(result.reason, 'blocked: only http(s) URLs are allowed', url)
  }
  assert.equal(fetchImpl.calls.length, 0)
})

test('runPocRecipe：fetch 抛错按未命中处理不崩溃', async () => {
  const boom = async () => {
    throw new Error('network down')
  }
  const result = await runPocRecipe(recipeById('idor'), 'https://target.example/api/1', boom)
  assert.equal(result.verdict, 'refuted')
  assert.equal(result.positiveStatus, 0)
})
