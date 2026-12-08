import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 参考首跳摘录移植验证（窗口 32 行/2600 字符 + relevance 正则 + 路由优先）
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

const { excerptReference, isRelevantHint, firstReference, referencePreviewFor } = await import(
  '../src/services/helm/preview.ts'
)

const docs = [
  { path: 'android/frida-hook-templates.md', title: 'Frida Hook 架构与模板', text: Array.from({ length: 80 }, (_, i) => `第${i}行 内容`).join('\n') },
  { path: 'native/unpack-basics.md', title: '脱壳基础', text: 'root:x:0:0 样例正文\n更多行' },
  { path: 'web/sqli-notes.md', title: 'SQL 注入笔记', text: '  \n ' },
]
const routes = [{ signal: 'APK 反编译与改包', refs: ['android/frida-hook-templates.md'] }]

test('摘录窗口：前 32 行', () => {
  const out = excerptReference(docs[0].text)
  assert.equal(out.split('\n').length, 32)
  assert.ok(out.startsWith('第0行'))
  assert.ok(out.endsWith('第31行 内容'))
})

test('摘录窗口：2600 字符硬截', () => {
  const long = 'x'.repeat(5000)
  assert.equal(excerptReference(long).length, 2600)
})

test('relevance 正则：逆向域命中，日常文本不命中', () => {
  assert.equal(isRelevantHint('用 frida hook 这个 apk'), true)
  assert.equal(isRelevantHint('脱壳这个样本'), true)
  assert.equal(isRelevantHint('帮我写个 react 组件'), false)
})

test('firstReference：路由优先于标题检索', () => {
  assert.equal(firstReference('APK 反编译与改包 怎么做', docs, routes), 'android/frida-hook-templates.md')
  assert.equal(firstReference('frida 模板', docs, routes), 'android/frida-hook-templates.md')
})

test('referencePreviewFor：不相关/空正文/无命中都返回 undefined', () => {
  assert.equal(referencePreviewFor('帮我写个 react 组件', docs, routes), undefined)
  assert.equal(referencePreviewFor('sql 注入笔记 看看', docs, routes), undefined, '正文全空白视为无内容')
  assert.equal(referencePreviewFor('完全不相关的逆向话题 zzzzqqqq', [], []), undefined)
})

test('referencePreviewFor：命中产出上游框定文案', () => {
  const out = referencePreviewFor('unpack 脱壳样本', docs, routes)
  assert.ok(out.startsWith('参考预览（'))
  assert.ok(out.includes('仅开头，不等于完整阅读或证据）'))
  assert.ok(out.includes('需要完整方法时'))
  assert.ok(out.includes('root:x:0:0'))
})
