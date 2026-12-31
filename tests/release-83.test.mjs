// 2.7.83 发布锁：文档、README、发布说明、三语更新日志与设置页分组，
// 以及「当前 package.json 版本必须有对应发布物料」这条不变量（2.7.83 起补上）。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

/** 版本条目所在行号（只看「- **x.y.z**」开头的条目行，避免被 APK 行干扰） */
const entryLine = (text, version) =>
  text.split('\n').findIndex((line) => line.startsWith(`- **${version}**`))

/** 2.7.83 → changelogV2783Title 的约定（主*100 + 次*10 + 修订 拼成键名） */
const changelogKey = (version) =>
  `changelogV${version
    .split('.')
    .map((part) => String(Number(part)))
    .join('')}`

test('文档：§3.144 中英双语都在，且排在 §3.143 之后', () => {
  for (const [file, needles] of [
    ['docs/zh/03-changes.md', ['P0', '凭据', '18766', '沙箱', 'versionCode']],
    ['docs/en/03-changes.md', ['P0', 'credential', '18766', 'sandbox', 'versionCode']],
  ]) {
    const text = read(file)
    assert.match(text, /## 3\.144/, `${file} 缺少 §3.144`)
    assert.ok(text.indexOf('## 3.143') >= 0, `${file} 缺少 §3.143`)
    assert.ok(text.indexOf('## 3.144') >= 0, `${file} 缺少 §3.144`)
    assert.ok(
      text.indexOf('## 3.143') < text.indexOf('## 3.144'),
      `${file} 章节顺序应为 3.143 → 3.144`
    )
    for (const needle of needles) {
      assert.ok(text.includes(needle), `${file} 的 §3.144 缺少「${needle}」`)
    }
  }
})

test('README 两个语言都有 2.7.83 条目，且排在 2.7.82 之前', () => {
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = read(file)
    const at = entryLine(text, '2.7.83')
    assert.ok(at >= 0, `${file} 缺少 2.7.83 条目`)
    assert.ok(text.includes('3.144'), `${file} 的 2.7.83 条目要链到 §3.144`)
    const previous = entryLine(text, '2.7.82')
    assert.ok(previous >= 0 && at < previous, `${file} 的 2.7.83 条目应排在 2.7.82 之前`)
  }
})

test('发布说明存在且含三个语言块', () => {
  assert.ok(exists('.github/release-notes/2.7.83.md'), '缺少 2.7.83 发布说明')
  const text = read('.github/release-notes/2.7.83.md')
  const blocks = text.split('v2.7.83 · 2026-12').length - 1
  assert.equal(blocks, 3, `应当有三个语言块，实际 ${blocks} 个`)
  assert.ok(text.includes('P0'), '发布说明要写 P0')
  assert.ok(text.includes('P1'), '发布说明要写 P1')
})

test('三语更新日志键齐全，设置页分组置顶', () => {
  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    const text = read(`src/i18n/${file}`)
    assert.ok(text.includes('changelogV2783Title:'), `${file} 缺少 changelogV2783Title`)
    assert.ok(text.includes('changelogV2783AuditFix:'), `${file} 缺少 changelogV2783AuditFix`)
  }
  const dialog = read('src/components/settings/SettingsDialog.tsx')
  assert.ok(dialog.includes("items: ['changelogV2783AuditFix']"), '设置页要有 2.7.83 分组')
  assert.ok(
    dialog.indexOf('changelogV2783Title') < dialog.indexOf('changelogV2782Title'),
    '2.7.83 分组应排在 2.7.82 之前'
  )
})

test('不变量：当前 package.json 版本必须有发布说明 / README 条目 / 三语更新日志键', () => {
  const pkg = JSON.parse(read('package.json')).version
  assert.ok(exists(`.github/release-notes/${pkg}.md`), `缺少 ${pkg} 发布说明`)
  for (const file of ['README.md', 'README.zh-CN.md']) {
    assert.ok(entryLine(read(file), pkg) >= 0, `${file} 缺少 ${pkg} 条目`)
  }
  const key = `${changelogKey(pkg)}Title`
  for (const file of ['zh.ts', 'en.ts', 'zhTW.ts']) {
    assert.ok(read(`src/i18n/${file}`).includes(`${key}:`), `${file} 缺少 ${key}`)
  }
  assert.ok(read('src/components/settings/SettingsDialog.tsx').includes(key), '设置页缺少当期更新日志分组')
})

test('desktop 版本号与 package.json 一致（桌面端打包脚本会校验三处）', () => {
  const pkg = JSON.parse(read('package.json')).version
  assert.match(pkg, /^\d+\.\d+\.\d+$/, 'package.json 版本号格式')
  assert.match(read('desktop/version.blood'), new RegExp(`APP_VERSION: str = "${pkg}"`))
  assert.match(read('desktop/package.blood'), new RegExp(`version: "${pkg}"`))
})

test('versionCode 三处统一为单调公式（2.7.83 起；旧公式会在 2.8.0 倒退）', () => {
  for (const file of ['构建APK.sh', 'android/build-apk.sh', '.github/workflows/release-apk.yml']) {
    const text = read(file)
    assert.ok(text.includes('1000000'), `${file} 应使用主*1000000 的单调公式`)
    // 只看非注释行：脚本注释里会说明「旧公式（主*100+次*10+修订）为什么不能再用」
    const code = text
      .split('\n')
      .filter((line) => !/^\s*(#|\/\/)/.test(line))
      .join('\n')
    assert.ok(
      !/\*\s*100\s*\+\s*[^)]*\*\s*10\s*\+/.test(code),
      `${file} 不应再保留旧公式 主*100+次*10+修订（注释除外）`
    )
  }
})
