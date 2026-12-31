// 2.7.83 回归锁（缺陷 6）：services → components 分层倒置。
//
// 实现下沉到 src/services/toast.ts，components/base/toastState.ts 只做 re-export，
// 既有 55 处导入全部不变；services 层不允许再出现任何指向 components 的导入。
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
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
    if (url.startsWith(src.href) && /\.(txt|md)$/.test(url)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`,
      }
    }
    return next(url, context)
  },
})

// 轻提示只用到 window 的定时器；转接全局定时器，测试里才能用 mock.timers 推进时间
globalThis.window = {
  setTimeout: (...args) => globalThis.setTimeout(...args),
  clearTimeout: (...args) => globalThis.clearTimeout(...args),
}

const toast = await import('../src/services/toast.ts')
const toastState = await import('../src/components/base/toastState.ts')

const listFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(new URL(`${entry.name}/`, dir))
      : entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')
        ? [new URL(entry.name, dir)]
        : []
  )

test('services 层没有任何指向 components 的导入', () => {
  const offenders = []
  for (const file of listFiles(new URL('services/', src))) {
    const text = readFileSync(file, 'utf8')
    // 只看相对路径（指向本仓库 src/components）；prismjs/components/… 这类依赖包路径不算
    if (/(?:from|import)\s*\(?\s*['"]\.\.?\/[^'"]*components\//.test(text)) {
      offenders.push(file.pathname.slice(src.pathname.length))
    }
  }
  assert.deepEqual(offenders, [])
})

test('components/base/toastState 只是 re-export：同一个 showToast 与 useToast', () => {
  assert.equal(toastState.showToast, toast.showToast)
  assert.equal(toastState.useToast, toast.useToast)
})

test('showToast：新的替换旧的，到时自动消失（带链接多留 2 秒）', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const before = toast.useToast.getState().id

  toast.showToast('第一条')
  assert.equal(toast.useToast.getState().message, '第一条')
  assert.equal(toast.useToast.getState().id, before + 1)

  toast.showToast('第二条')
  assert.equal(toast.useToast.getState().message, '第二条', '新的替换旧的')
  assert.equal(toast.useToast.getState().id, before + 2)

  t.mock.timers.tick(2999)
  assert.equal(toast.useToast.getState().message, '第二条')
  t.mock.timers.tick(1)
  assert.equal(toast.useToast.getState().message, null, '3 秒后消失')

  const linked = { key: 'labImportedToChat', link: { key: 'labImportedToChat', href: 'https://example.com' } }
  toast.showToast(linked)
  t.mock.timers.tick(3000)
  assert.deepEqual(toast.useToast.getState().message, linked, '带链接的提示 3 秒时还在')
  t.mock.timers.tick(2000)
  assert.equal(toast.useToast.getState().message, null, '带链接的提示 5 秒后消失')
})
