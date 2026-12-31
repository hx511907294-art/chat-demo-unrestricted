// 2.7.78 回归锁：NSIS 安装脚本生成（转义层级是 Windows CI 的真实事故点）
//
// 背景：把 nsisScript 从 package-desktop.mjs 抽成模块，就是为了让它在 Linux / macOS 上也能被单测。
// NSIS 有两层转义（JS 模板 → .nsi 文本 → makensis），写错的表现是「Windows 上装出来的快捷方式
// 路径不对 / 卸载残留 / 注册表键错位」，而 makensis 只有 Windows runner 上有。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { escapePath, nsisScript } from '../scripts/lib/nsis.mjs'

const sample = (overrides = {}) =>
  nsisScript({
    displayName: 'DeepSeek Unrestricted',
    packageName: 'deepseek-unrestricted-desktop',
    version: '2.7.78',
    exeName: 'deepseek-unrestricted.exe',
    stageDir: 'C:\\work\\desktop-dist\\stage',
    outPath: 'C:\\work\\desktop-dist\\setup.exe',
    iconPath: 'C:\\work\\desktop\\icon.ico',
    ...overrides,
  })

test('escapePath 把反斜杠双写（.nsi 的字面量要求）', () => {
  assert.equal(escapePath('C:\\a\\b.ico'), 'C:\\\\a\\\\b.ico')
  assert.equal(escapePath('/unix/path'), '/unix/path', '正斜杠不动')
})

test('路径在脚本里都是双写反斜杠，不会被 makensis 当转义吃掉', () => {
  const text = sample()
  // 直接来自 outPath / iconPath 的行（不经过 join）：反斜杠必须逐字双写
  assert.match(text, /OutFile "C:\\\\work\\\\desktop-dist\\\\setup\.exe"/)
  assert.match(text, /Icon "C:\\\\work\\\\desktop\\\\icon\.ico"/)
  // File 行由 join(stageDir, ...) 拼出来：POSIX 上 join 只插 '/'，Windows 上才是全反斜杠。
  // 这里断言「路径前缀是双写反斜杠 + 以正确文件名收尾」，两种平台都成立。
  assert.match(text, /File "C:\\\\work\\\\desktop-dist\\\\stage[\\\\/]deepseek-unrestricted\.exe"/)
  assert.match(text, /File \/r "C:\\\\work\\\\desktop-dist\\\\stage[\\\\/]web"/)
  assert.match(text, /File "C:\\\\work\\\\desktop-dist\\\\stage[\\\\/]README\.txt"/)
  // 关键：不能出现单个反斜杠后直接跟字母（那会被 makensis 当转义）
  const single = /[^\\]\\[A-Za-z]/.exec(text)
  assert.equal(single, null, `出现未转义的反斜杠：${single?.[0]}`)
})

test('注册表键双写后仍能还原成一个反斜杠', () => {
  const text = sample()
  // 生成出来的 .nsi 文本里每段之间是 2 个反斜杠，makensis 解析后才是 1 个
  assert.match(
    text,
    /UNINSTKEY "Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Uninstall\\\\DeepSeekUnrestricted"/,
  )
})

test('卸载段必须叫 Uninstall，且卸载项齐全', () => {
  const text = sample()
  assert.match(text, /Section "Uninstall"/, '卸载段名必须是 Uninstall')
  assert.match(text, /Delete "\$INSTDIR\\\\\$\{APPEXE\}"/)
  assert.match(text, /RMDir \/r "\$INSTDIR\\\\web"/)
  assert.match(text, /DeleteRegKey HKLM "\$\{UNINSTKEY\}"/)
})

test('快捷方式指向 $INSTDIR 下的主程序', () => {
  const text = sample()
  assert.match(text, /CreateShortcut "\$SMPROGRAMS\\\\DeepSeek Unrestricted\\\\DeepSeek Unrestricted\.lnk" "\$INSTDIR\\\\\$\{APPEXE\}"/)
  assert.match(text, /CreateShortcut "\$DESKTOP\\\\DeepSeek Unrestricted\.lnk"/)
})

test('install dir 用 $PROGRAMFILES64，且需要管理员权限', () => {
  const text = sample()
  assert.match(text, /InstallDir "\$PROGRAMFILES64\\\\DeepSeek Unrestricted"/)
  assert.match(text, /RequestExecutionLevel admin/)
})

test('中文注释与段名不破坏 ASCII 前置指令', () => {
  const text = sample()
  // !define 必须出现在 Name 之前（NSIS 预处理器顺序）
  assert.match(text, /^!define APPNAME /m, '必须先定义 APPNAME')
  assert.match(text, /^!define APPEXE /m, '必须先定义 APPEXE')
  assert.ok(text.indexOf('!define APPNAME') < text.indexOf('Name "'))
  assert.ok(text.indexOf('!define APPEXE') < text.indexOf('File "'))
  // 生成注释只在首行，不影响后续指令
  assert.match(text.split('\n')[0], /^; 由 scripts\/package-desktop\.mjs 生成/)
})
