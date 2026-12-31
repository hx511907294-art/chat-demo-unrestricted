// 2.7.82 发布锁：文档、README、发布说明、三语更新日志与设置页分组
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

/** 版本条目所在行号（只看「- **x.y.z**」开头的条目行，避免被 APK 行干扰） */
const entryLine = (text, version) =>
  text.split('\n').findIndex((line) => line.startsWith(`- **${version}**`))

test('文档：§3.143 中英双语都在，且写清每轮判定与缓存前缀', () => {
  for (const [file, needles] of [
    ['docs/zh/03-changes.md', ['20', '#29', '并入', '缓存']],
    ['docs/en/03-changes.md', ['20', '#29', 'combined', 'cache']],
  ]) {
    const text = read(file)
    assert.match(text, /## 3\.143/, `${file} 缺少 §3.143`)
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${file} 的 §3.143 缺少「${needle}」`)
    }
    assert.ok(text.indexOf('## 3.142') >= 0, `${file} 缺少 ## 3.142`)
    assert.ok(text.indexOf('## 3.143') >= 0, `${file} 缺少 ## 3.143`)
    assert.ok(text.indexOf('## 3.142') < text.indexOf('## 3.143'), `${file} 章节顺序应为 3.142 → 3.143`)
  }
})

test('README 两个语言都有 2.7.82 条目，且排在新版本位置', () => {
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = read(file)
    const at = entryLine(text, '2.7.82')
    assert.ok(at >= 0, `${file} 缺少 2.7.82 条目`)
    assert.ok(text.includes('3.143'), `${file} 的 2.7.82 条目要链到 §3.143`)
    const previous = entryLine(text, '2.7.81')
    assert.ok(previous >= 0 && at < previous, `${file} 的 2.7.82 条目应排在 2.7.81 之前`)
  }
})

test('发布说明存在且含三个语言块', () => {
  assert.ok(exists('.github/release-notes/2.7.82.md'), '缺少 2.7.82 发布说明')
  const text = read('.github/release-notes/2.7.82.md')
  const blocks = text.split('v2.7.82 · 2026-12').length - 1
  assert.equal(blocks, 3, `应当有三个语言块，实际 ${blocks} 个`)
  assert.ok(text.includes('#29'), '发布说明要提到 issue #29')
})

test('三语更新日志键齐全，设置页分组置顶', () => {
  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    const text = read(`src/i18n/${file}`)
    assert.ok(text.includes('changelogV2782Title:'), `${file} 缺少 changelogV2782Title`)
    assert.ok(text.includes('changelogV2782Documents:'), `${file} 缺少 changelogV2782Documents`)
  }
  const dialog = read('src/components/settings/SettingsDialog.tsx')
  assert.ok(dialog.includes("items: ['changelogV2782Documents']"), '设置页要有 2.7.82 分组')
  assert.ok(
    dialog.indexOf('changelogV2782Title') < dialog.indexOf('changelogV2781Title'),
    '2.7.82 分组应排在 2.7.81 之前'
  )
})

test('desktop 版本号与 package.json 一致（桌面端打包脚本会校验三处）', () => {
  // 不写死具体版本号：「当前版本是 x.y.z」由当期发布锁负责，这里只锁「三处必须一致」。
  const pkg = JSON.parse(read('package.json')).version
  assert.match(pkg, /^\d+\.\d+\.\d+$/, 'package.json 版本号格式')
  assert.match(read('desktop/version.blood'), new RegExp(`APP_VERSION: str = "${pkg}"`))
  assert.match(read('desktop/package.blood'), new RegExp(`version: "${pkg}"`))
})
