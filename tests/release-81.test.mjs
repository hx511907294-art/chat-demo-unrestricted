// 2.7.81 发布锁：文档、README、发布说明、三语更新日志与设置页分组
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

/** 版本条目所在行号（只看「- **x.y.z**」开头的条目行，避免被 APK 行干扰） */
const entryLine = (text, version) =>
  text.split('\n').findIndex((line) => line.startsWith(`- **${version}**`))

test('文档：§3.142 中英双语都在，且写清两类拒答与两个选项', () => {
  for (const [file, needles] of [
    ['docs/zh/03-changes.md', ['400', 'Content Exists Risk', 'refusal', '开启输入扰动']],
    ['docs/en/03-changes.md', ['400', 'Content Exists Risk', 'refusal', 'Enable input perturbation']],
  ]) {
    const text = read(file)
    assert.match(text, /## 3\.142/, `${file} 缺少 §3.142`)
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${file} 的 §3.142 缺少「${needle}」`)
    }
    assert.ok(text.indexOf('## 3.141') >= 0, `${file} 缺少 ## 3.141`)
    assert.ok(text.indexOf('## 3.142') >= 0, `${file} 缺少 ## 3.142`)
    assert.ok(text.indexOf('## 3.141') < text.indexOf('## 3.142'), `${file} 章节顺序应为 3.141 → 3.142`)
  }
})

test('README 两个语言都有 2.7.81 条目，且排在新版本位置', () => {
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = read(file)
    const at = entryLine(text, '2.7.81')
    assert.ok(at >= 0, `${file} 缺少 2.7.81 条目`)
    assert.ok(text.includes('3.142'), `${file} 的 2.7.81 条目要链到 §3.142`)
    const previous = entryLine(text, '2.7.80')
    assert.ok(previous >= 0 && at < previous, `${file} 的 2.7.81 条目应排在 2.7.80 之前`)
  }
})

test('发布说明存在且含三个语言块', () => {
  assert.ok(exists('.github/release-notes/2.7.81.md'), '缺少 2.7.81 发布说明')
  const text = read('.github/release-notes/2.7.81.md')
  const blocks = text.split('v2.7.81 · 2026-12').length - 1
  assert.equal(blocks, 3, `应当有三个语言块，实际 ${blocks} 个`)
  assert.ok(text.includes('Content Exists Risk'), '发布说明要提到 400 Content Exists Risk')
})

test('三语更新日志键齐全，设置页分组置顶', () => {
  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    const text = read(`src/i18n/${file}`)
    assert.ok(text.includes('changelogV2781Title:'), `${file} 缺少 changelogV2781Title`)
    assert.ok(text.includes('changelogV2781ContentRisk:'), `${file} 缺少 changelogV2781ContentRisk`)
  }
  const dialog = read('src/components/settings/SettingsDialog.tsx')
  assert.ok(dialog.includes("items: ['changelogV2781ContentRisk']"), '设置页要有 2.7.81 分组')
  assert.ok(
    dialog.indexOf('changelogV2781Title') < dialog.indexOf('changelogV2780Title'),
    '2.7.81 分组应排在 2.7.80 之前'
  )
})

test('desktop 版本号与 package.json 一致（桌面端打包脚本会校验三处）', () => {
  // 不写死具体版本号：「当前版本是 x.y.z」由当期发布锁负责（release-82），
  // 这里只锁「三处必须一致」这条不变量——否则每次升版本都要回来改（2.7.82 升版时踩到过）。
  const pkg = JSON.parse(read('package.json')).version
  assert.match(pkg, /^\d+\.\d+\.\d+$/, 'package.json 版本号格式')
  assert.match(read('desktop/version.blood'), new RegExp(`APP_VERSION: str = "${pkg}"`))
  assert.match(read('desktop/package.blood'), new RegExp(`version: "${pkg}"`))
})
