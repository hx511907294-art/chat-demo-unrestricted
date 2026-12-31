// 2.7.79 发布锁：文档、README、发布说明、三语更新日志与设置页分组
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

test('文档：§3.140 中英双语都在，且提到 20 与 issue #27', () => {
  for (const [file, heading, needles] of [
    ['docs/zh/03-changes.md', '## 3.140', ['20', '#27', '保新弃旧']],
    ['docs/en/03-changes.md', '## 3.140', ['20', '#27', 'newest']],
  ]) {
    const text = read(file)
    assert.match(text, new RegExp(heading.replace('.', '\\.')), `${file} 缺少 §3.140`)
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${file} 的 §3.140 缺少「${needle}」`)
    }
    // 章节顺序：3.139 在 3.140 之前
    assert.ok(text.indexOf('## 3.139') >= 0, `${file} 缺少 ## 3.139`)
    assert.ok(text.indexOf('## 3.140') >= 0, `${file} 缺少 ## 3.140`)
    assert.ok(text.indexOf('## 3.139') < text.indexOf('## 3.140'), `${file} 章节顺序应为 3.139 → 3.140`)
  }
})

test('README 两个语言都有 2.7.79 条目', () => {
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = read(file)
    assert.ok(text.includes('2.7.79'), `${file} 缺少 2.7.79`)
    assert.ok(text.includes('3.140'), `${file} 的 2.7.79 条目要链到 §3.140`)
    // 2.7.79 条目应排在 2.7.78 之前（新版本在前）。
    // 只看「- **x.y.z**」条目行：整篇 indexOf 会被 APK 行和正文里顺带提到的版本号干扰
    // （2.7.80 升版时踩到过——APK 行改成 2.7.80 后，这条断言就误判了）。
    const entryLine = (version) =>
      text.split('\n').findIndex((line) => line.startsWith(`- **${version}**`))
    assert.ok(entryLine('2.7.79') >= 0, `${file} 缺少 2.7.79 条目行`)
    assert.ok(entryLine('2.7.79') < entryLine('2.7.78'), `${file} 版本顺序应为新版本在前`)
  }
})

test('发布说明存在且含三个语言块', () => {
  assert.ok(exists('.github/release-notes/2.7.79.md'), '缺少 2.7.79 发布说明')
  const text = read('.github/release-notes/2.7.79.md')
  assert.equal((text.match(/^v2\.7\.79 · 2026-12$/gm) ?? []).length, 3, '要有 简中 / 繁中 / 英 三个块')
  assert.match(text, /#27/)
})

test('三语更新日志键齐全，设置页分组顺序正确', () => {
  for (const file of ['src/i18n/zh.ts', 'src/i18n/en.ts', 'src/i18n/zhTW.ts']) {
    const text = read(file)
    assert.ok(text.includes('changelogV2779Title:'), `${file} 缺少 changelogV2779Title`)
    assert.ok(text.includes('changelogV2779Documents:'), `${file} 缺少 changelogV2779Documents`)
    // 2.7.79 必须排在 2.7.78 之前
    assert.ok(
      text.indexOf('changelogV2779Title:') < text.indexOf('changelogV2778Title:'),
      `${file} 更新日志顺序应为新版本在前`
    )
  }
  const dialog = read('src/components/settings/SettingsDialog.tsx')
  const groups = [...dialog.matchAll(/title: '(changelogV27\d+Title)'/g)].map((m) => m[1])
  // 只锁相对顺序：「首项是当前最新版本」由当期发布锁负责（release-80 断言 2.7.80 置顶），
  // 否则每次升版本都要回来改这条（2.7.80 升版时踩到过）。
  assert.ok(groups.includes('changelogV2779Title'), '设置页要有 2.7.79 分组')
  assert.ok(
    groups.indexOf('changelogV2779Title') < groups.indexOf('changelogV2778Title'),
    '设置页更新日志顺序应为新版本在前'
  )
  assert.ok(dialog.includes("items: ['changelogV2779Documents']"))
})

test('desktop 版本号与 package.json 一致（桌面端打包脚本会校验三处）', () => {
  const pkg = JSON.parse(read('package.json')).version
  assert.match(read('desktop/version.blood'), new RegExp(`APP_VERSION: str = "${pkg}"`))
  assert.match(read('desktop/package.blood'), new RegExp(`version: "${pkg}"`))
})
