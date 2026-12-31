// 2.7.78 回归锁：Blood 桌面端宿主（系统原生窗口 + 系统 WebView）、打包链路、文档与三语更新日志
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const exists = (path) => existsSync(new URL(path, root))

const pkg = JSON.parse(read('package.json'))
const versionBlood = read('desktop/version.blood')
const packageBlood = read('desktop/package.blood')
const main = read('desktop/main.blood')
const serve = read('desktop/serve.blood')
const windowBlood = read('desktop/window.blood')
const paths = read('desktop/paths.blood')

test('版本三处一致：package.json / version.blood / package.blood', () => {
  const appVersion = /pub const APP_VERSION: str = "([^"]+)"/.exec(versionBlood)?.[1]
  const manifestVersion = /version: "([^"]+)"/.exec(packageBlood)?.[1]
  // 不写死具体版本：升版本时这三处必须同步改，测试只校验它们彼此一致
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json 版本号格式')
  assert.equal(appVersion, pkg.version, 'version.blood 的 APP_VERSION')
  assert.equal(manifestVersion, pkg.version, 'package.blood 的 version')
})

test('桌面宿主源文件齐全，且不再有「开浏览器」的代码', () => {
  for (const file of [
    'desktop/package.blood',
    'desktop/version.blood',
    'desktop/paths.blood',
    'desktop/serve.blood',
    'desktop/window.blood',
    'desktop/main.blood',
    'desktop/paths_tests.blood',
    'desktop/serve_tests.blood',
    'desktop/window_tests.blood',
    'desktop/README.md',
    'desktop/native/webview_abi.h',
    'desktop/native/webview_linux.c',
    'desktop/native/webview_mac.m',
    'desktop/native/webview_win.cpp',
  ]) {
    assert.ok(exists(file), `缺少 ${file}`)
  }
  // 浏览器 app 模式那条路已经删干净：桌面端必须是系统原生窗口
  assert.equal(exists('desktop/launch.blood'), false, 'launch.blood（开浏览器）必须不存在')
  assert.equal(exists('desktop/launch_tests.blood'), false, 'launch_tests.blood 必须不存在')
  for (const file of ['desktop/main.blood', 'desktop/window.blood', 'desktop/paths.blood']) {
    const text = read(file)
    assert.equal(/--app=|user-data-dir|chromium|google-chrome|xdg-open/.test(text), false, `${file} 不该再出现浏览器启动`)
  }
})

test('清单：三平台 FFI 链接规则指向系统 WebView', () => {
  assert.match(packageBlood, /name: "desktop"/)
  assert.match(packageBlood, /entry: "desktop\.main"/)
  assert.match(packageBlood, /Dep \{ name: "http"/)
  assert.match(packageBlood, /toolchain: "0\.0\.25"/, '编译器版本要钉死')
  assert.match(packageBlood, /ffi: Ffi \{/)
  assert.match(packageBlood, /symbols: \["blood_desktop_webview_\*"\]/)
  // Linux：WebKitGTK 4.1 + GTK3
  assert.match(packageBlood, /native\/webview_linux\.c/)
  assert.match(packageBlood, /libs: \["webkit2gtk-4\.1", "gtk-3", "gobject-2\.0", "glib-2\.0"\]/)
  // macOS：AppKit + WebKit 框架
  assert.match(packageBlood, /native\/webview_mac\.m/)
  assert.match(packageBlood, /frameworks: \["Cocoa", "WebKit", "Foundation"\]/)
  // Windows：WebView2 SDK（构建脚本下载到 vendor/webview2）
  assert.match(packageBlood, /native\/webview_win\.cpp/)
  assert.match(packageBlood, /vendor\/webview2\/include/)
  assert.match(packageBlood, /WebView2LoaderStatic/)
})

test('原生窗口接线：主线程开窗 + fork 跑服务 + 关窗即退出', () => {
  // 开窗不是 shareable（必须主线程），关窗请求是 shareable（可以从 fork 调）
  assert.match(windowBlood, /pub extern service WebviewSys \{/)
  assert.match(windowBlood, /pub shareable extern service WebviewCloseSys \{/)
  assert.match(windowBlood, /blood_desktop_webview_open/)
  assert.match(windowBlood, /blood_desktop_webview_request_close/)
  assert.match(windowBlood, /pub fn is_loopback_url\(url: str\) -> bool/)
  assert.match(windowBlood, /pub fn validate_window\(opts: WindowOptions\) -> Option<str>/)

  assert.match(main, /@derive\(cli\.Command\)/)
  assert.match(main, /cli\.try_parse_env_as<Cli>\(APP_NAME, APP_VERSION\)/)
  assert.match(main, /provide \{ std\.tasks\.PoolTasks, WebviewSys, WebviewCloseSys \}/)
  // 服务在 fork 里，窗口占住主线程
  assert.match(main, /fork \{/)
  assert.match(main, /http\.serve_on\(/)
  assert.match(main, /WebviewSys\.open\(/)
  assert.match(main, /std\.sync\.Atomic\.new<bool>\(false\)/)
  assert.match(main, /std\.sync\.Atomic\.store\(done, true, std\.sync\.Ordering\.Release\)/)
  assert.match(main, /std\.tasks\.Task\.join\(move server\)/)
  assert.match(main, /defer \{ std\.sys\.Net\.close\(move listener\) \?\? \(\) \}/)
  // 只起服务模式仍然保留
  assert.match(main, /no_window: bool/)
  assert.match(main, /http\.serve_on_signals\(/)
  // 无人值守冒烟：到点请求关窗
  assert.match(main, /close_after: Option<u64>/)
  assert.match(main, /WebviewCloseSys\.request_close\(\)/)
})

test('C / ObjC / C++ 垫片各自用系统原生窗口与系统 WebView', () => {
  const abi = read('desktop/native/webview_abi.h')
  assert.match(abi, /blood_desktop_webview_open/)
  assert.match(abi, /blood_desktop_webview_request_close/)

  const linux = read('desktop/native/webview_linux.c')
  assert.match(linux, /gtk_init_check/, 'Linux：GTK 初始化')
  assert.match(linux, /gtk_window_new/, 'Linux：原生 GTK 窗口')
  assert.match(linux, /webkit_web_view_new/, 'Linux：WebKitGTK WebView')
  assert.match(linux, /webkit_web_view_load_uri/)
  assert.match(linux, /gtk_main\(\)/, 'Linux：阻塞到窗口关闭')
  assert.match(linux, /gtk_window_present/, 'Linux：启动后把自己抬到前台')

  const mac = read('desktop/native/webview_mac.m')
  assert.match(mac, /NSWindow/, 'macOS：原生 NSWindow')
  assert.match(mac, /WKWebView/, 'macOS：系统 WKWebView')
  assert.match(mac, /\[NSApp run\]/)

  const win = read('desktop/native/webview_win.cpp')
  assert.match(win, /CreateWindowExW/, 'Windows：原生 Win32 窗口')
  assert.match(win, /CreateCoreWebView2EnvironmentWithOptions/, 'Windows：WebView2')
  assert.match(win, /PostMessageW\(g_hwnd, WM_CLOSE/, 'Windows：线程安全关窗')

  // 2026-12-28 CI 真实事故：WebView2.h 用 MIDL 的 `interface` 宏，而新版 Windows SDK
  // 不再在 rpcndr.h 里定义它（挪到了 objbase.h），clang 编 MSVC 目标时直接
  // `error: unknown type name 'interface'`。必须在 include 之前兜底定义。
  const interfaceAt = win.search(/#ifndef interface/)
  const includeAt = win.indexOf('#include <WebView2.h>')
  assert.ok(interfaceAt >= 0 && includeAt > interfaceAt, '必须在 include WebView2.h 之前兜底定义 interface')
  assert.match(win.slice(interfaceAt, includeAt), /#define interface struct/)
})
test('清单：c_flags 只用 Blood 白名单里的参数', () => {
  const manifest = read('desktop/package.blood')
  // 只看 c_flags 数组内容（注释里提到某个参数是允许的，那是在解释为什么不用它）
  const arrays = [...manifest.matchAll(/c_flags:\s*\[([^\]]*)\]/g)].map((m) => m[1])
  assert.ok(arrays.length >= 3, `应当有 linux / macos / windows 三组 c_flags，实际 ${arrays.length} 组`)
  for (const banned of ['-fms-extensions', '-fms-compatibility', '-fno-exceptions']) {
    for (const array of arrays) {
      assert.equal(array.includes(banned), false, `${banned} 不在 Blood 的 c_flags 白名单里，用它会导致 blood check 失败`)
    }
  }
  assert.ok(arrays.some((array) => array.includes('-std=c++20')), 'Windows 侧要用 C++20')
})

test('静态服务：serve_file + SPA 回退 + 自检端点 + 256 MiB 上限 + 只读方法', () => {
  assert.match(serve, /pub layer StaticApp\(move root: str\): http\.App needs \{ std\.sys\.Fs \}/)
  assert.match(serve, /http\.serve_file\(/)
  assert.match(serve, /pub const HEALTH_PATH: str = "\/__desktop\/health"/)
  assert.match(serve, /pub const MAX_FILE_BYTES: u64 = 268_435_456u64/)
  assert.match(serve, /pub fn looks_like_asset\(path: str\) -> bool/)
  assert.match(serve, /first\.status == 404u16 && !looks_like_asset\(path\)/)
  assert.match(serve, /http\.Response\.wrong_method\("GET, HEAD"\)/)
})

test('路径解析：候选顺序 + index.html 校验 + 各平台数据目录', () => {
  assert.match(paths, /pub fn root_candidates\(exe: str, explicit: Option<str>, env_web: Option<str>\) -> Vec<str>/)
  assert.match(paths, /pub fn pick_root\(cands: Vec<str>\) -> Option<str> needs \{ std\.sys\.Fs \}/)
  assert.match(paths, /std\.sys\.Fs\.exists\(index\)/)
  assert.match(paths, /std\.path\.join\(exe, "web"\)/)
  assert.match(paths, /std\.path\.join\(exe, "\.\.\/Resources\/web"\)/)
  assert.match(paths, /pub const DATA_DIR_LEAF: str = "deepseek-unrestricted\/webview"/)
  assert.match(paths, /pub fn default_data_dir\(/)
  assert.match(paths, /Library\/Application Support/)
})

test('打包链路：构建脚本 + 三平台 workflow + 忽略护栏', () => {
  assert.ok(exists('scripts/build-desktop.mjs'), '缺少 scripts/build-desktop.mjs')
  const script = read('scripts/build-desktop.mjs')
  assert.match(script, /APP_VERSION/, '构建脚本要校验版本一致')
  assert.match(script, /run\(blood, \['build', 'desktop\.main'/, '构建脚本要构建宿主')
  assert.match(script, /run\(blood, \['pkg', 'fetch'\]/, '冷包缓存下必须先取包再构建')
  assert.match(script, /prepareWindowsSdk/, 'Windows 要先把 WebView2 SDK 取到 vendor/')
  assert.match(script, /api\.nuget\.org/, 'WebView2 SDK 从 NuGet 取')
  assert.match(script, /--skip-web/)
  const workflow = read('.github/workflows/release-desktop.yml')
  for (const runner of ['ubuntu-latest', 'macos-latest', 'windows-latest']) {
    assert.ok(workflow.includes(runner), `workflow 缺少 ${runner}`)
  }
  assert.ok(workflow.includes('install.sh'), 'workflow 要装 Blood')
  assert.ok(workflow.includes('build-desktop.mjs'), 'workflow 要跑构建脚本')
  assert.ok(workflow.includes('--version "$BLOOD_VERSION"'), 'POSIX 要按钉死版本装 Blood')
  assert.ok(workflow.includes('-Version $env:BLOOD_VERSION'), 'Windows 要按钉死版本装 Blood')
  assert.ok(workflow.includes('libwebkit2gtk-4.1-dev'), 'Linux CI 要装 WebKitGTK 开发包')
  const ignore = read('.gitignore')
  assert.ok(ignore.includes('desktop/.blood/'), '.gitignore 要忽略 Blood 缓存')
  assert.ok(ignore.includes('desktop-dist/'), '.gitignore 要忽略打包产物')
  assert.ok(ignore.includes('desktop/vendor/'), '.gitignore 要忽略 WebView2 SDK')
})

test('文档、README、发布说明与三语更新日志', () => {
  for (const file of ['docs/zh/03-changes.md', 'docs/en/03-changes.md']) {
    const text = read(file)
    assert.match(text, /## 3\.139/, `${file} 缺少 §3.139`)
    assert.ok(text.includes('2.7.78'), `${file} 缺少 2.7.78`)
  }
  for (const file of ['README.md', 'README.zh-CN.md']) {
    assert.ok(read(file).includes('2.7.78'), `${file} 缺少 2.7.78 条目`)
  }
  assert.ok(exists('.github/release-notes/2.7.78.md'), '缺少 2.7.78 发布说明')

  for (const file of ['src/i18n/zh.ts', 'src/i18n/en.ts', 'src/i18n/zhTW.ts']) {
    const text = read(file)
    assert.ok(text.includes('changelogV2778Title:'), `${file} 缺少 changelogV2778Title`)
    assert.ok(text.includes('changelogV2778Desktop:'), `${file} 缺少 changelogV2778Desktop`)
  }
  const dialog = read('src/components/settings/SettingsDialog.tsx')
  assert.ok(dialog.includes("title: 'changelogV2778Title'"), '更新日志分组缺少 2.7.78')
  assert.ok(dialog.includes("items: ['changelogV2778Desktop']"), '更新日志分组缺少条目')
})

test('系统包二次打包器：三种 Linux 包 + Windows NSIS + macOS pkg', () => {
  assert.ok(exists('scripts/package-desktop.mjs'), '缺少 scripts/package-desktop.mjs')
  const script = read('scripts/package-desktop.mjs')
  // 三种 Linux 包格式
  assert.match(script, /dpkg-deb/, 'deb 要用 dpkg-deb 打')
  assert.match(script, /rpmbuild/, 'rpm 要用 rpmbuild 打')
  assert.match(script, /--zstd|pkg\.tar\.zst/, 'Arch 包用 tar --zstd')
  // 安装布局：/opt + /usr/bin 符号链接 + .desktop + hicolor 图标
  assert.match(script, /\/opt\/deepseek-unrestricted-desktop/, 'Linux 装到 /opt')
  assert.match(script, /\/usr\/bin\//, '要建 /usr/bin 入口')
  assert.match(script, /\.desktop/, '要有 .desktop 启动项')
  assert.match(script, /hicolor/, '要装 hicolor 图标')
  // Windows NSIS / macOS pkgbuild
  assert.match(script, /makensis|nsis/i, 'Windows 走 NSIS')
  assert.match(script, /pkgbuild/, 'macOS 走 pkgbuild')
  // 非标准工具链兜底（本机解压到临时目录的 rpm 就要靠它）
  assert.match(script, /--rpm-rcfile/, '要支持 --rpm-rcfile')
  assert.match(script, /--rpm-macros/, '要支持 --rpm-macros')
  assert.match(script, /--rpm-config-dir/, '要支持 --rpm-config-dir')
})

test('--formats 是可选的：默认行为不变', () => {
  const script = read('scripts/build-desktop.mjs')
  assert.match(script, /--formats/, '构建脚本要接 --formats')
  // 只有在显式给了 formats 时才二次打包（默认不产出系统包）
  assert.match(script, /if \(options\.formats\.length > 0\)/, '默认不得触发二次打包')
  assert.match(script, /formats: \[\]/, '--formats 默认空')
  // 既有的三条产物链路不能被改坏
  assert.match(script, /run\(blood, \['build', 'desktop\.main'/)
  assert.match(script, /run\(blood, \['pkg', 'fetch'\]/)
  assert.match(script, /prepareWindowsSdk/)
})

test('workflow：矩阵按平台给 formats、上传新格式、按名核对资产', () => {
  const workflow = read('.github/workflows/release-desktop.yml')
  // 每平台各自的格式
  assert.match(workflow, /formats:\s*deb,rpm,pkg\.tar\.zst/, 'Linux 要出 deb/rpm/pkg.tar.zst')
  assert.match(workflow, /formats:\s*pkg/, 'macOS 要出 pkg')
  assert.match(workflow, /formats:\s*exe/, 'Windows 要出 exe')
  // 打包工具
  assert.ok(workflow.includes('rpm zstd') || /apt-get install[^\n]*\brpm\b/.test(workflow), 'Linux 要装 rpm/zstd')
  assert.ok(workflow.includes('nsis') || workflow.toLowerCase().includes('makensis'), 'Windows 要装 NSIS')
  // 上传新格式
  for (const glob of ['*.deb', '*.rpm', '*.pkg.tar.zst', '*.pkg', '*-setup.exe']) {
    assert.ok(workflow.includes(glob), `上传路径缺少 ${glob}`)
  }
  // 资产按名核对（不能只校验数量，否则加格式就红）
  assert.match(workflow, /EXPECTED=\(/)
  assert.match(workflow, /_amd64\.deb/)
  assert.match(workflow, /\.x86_64\.rpm/)
  assert.match(workflow, /-x86_64\.pkg\.tar\.zst/)
  assert.match(workflow, /-setup\.exe/)
  assert.match(workflow, /\.pkg"/)
})

test('图标：Windows ICO 用 BMP/DIB 条目、macOS ICNS、Linux hicolor 七档', () => {
  for (const file of [
    'desktop/icon.ico',
    'desktop/icon.png',
    'desktop/icon.icns',
    'scripts/build-icons.py',
  ]) {
    assert.ok(exists(file), `缺少 ${file}`)
  }
  for (const size of [16, 32, 48, 64, 128, 256, 512]) {
    assert.ok(
      exists(`desktop/icons/hicolor/${size}x${size}/apps/deepseek-unrestricted-desktop.png`),
      `缺少 ${size}x${size} 图标`,
    )
  }

  // ICO：7 个条目，且每个是 BITMAPINFOHEADER（BMP/DIB），不是 PNG 压缩
  // （PNG 条目只有 256x256 被普遍接受，小尺寸用 PNG 会让 PE / NSIS 行为不可靠）
  const ico = readFileSync(new URL('desktop/icon.ico', root))
  assert.equal(ico.readUInt16LE(2), 1, 'ICO type 必须是 1')
  const count = ico.readUInt16LE(4)
  assert.equal(count, 7, 'ICO 要有 7 个尺寸')
  for (let i = 0; i < count; i += 1) {
    const offset = ico.readUInt32LE(6 + i * 16 + 12)
    assert.equal(ico.readUInt32LE(offset), 40, `ICO 条目 ${i} 应是 BITMAPINFOHEADER，不是 PNG`)
  }

  // ICNS：magic 正确，声明长度与实际一致
  const icns = readFileSync(new URL('desktop/icon.icns', root))
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns')
  assert.equal(icns.readUInt32BE(4), icns.length, 'ICNS 声明长度要等于文件长度')
})

test('CI：blood test 之前必须有依赖与前置（2026-12-28 真事故回归锁）', () => {
  const workflow = read('.github/workflows/release-desktop.yml')
  const build = /build:([\s\S]*?)(?=\n {2}[a-z-]+:\n)/.exec(workflow)?.[1]
  assert.ok(build !== undefined, '找不到 build 作业')

  const names = [...build.matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1])
  const at = (needle) => names.findIndex((name) => name.includes(needle))
  const idxTest = at('Blood 单元测试')
  const idxDev = at('安装系统 WebView 开发包')
  const idxPrepare = at('准备宿主构建前置')
  const idxBuild = at('Build desktop package')
  assert.ok(idxTest > 0 && idxDev > 0 && idxPrepare > 0 && idxBuild > 0, '关键步骤缺失')

  // 测试二进制会链接 native/ 下的垫片：Linux 需要 libwebkit2gtk-4.1-dev，
  // Windows 需要 WebView2 SDK；排在它们后面才会编得过。
  assert.ok(idxTest > idxDev, 'Blood 单元测试必须排在系统 WebView 开发包之后')
  assert.ok(idxTest > idxPrepare, 'Blood 单元测试必须排在 WebView2 SDK 准备之后')
  assert.ok(idxBuild > idxTest, '构建要排在测试之后')

  // 冷包缓存：CI 上没有 provenance receipt，必须先 pkg fetch
  assert.match(workflow, /blood pkg fetch[\s\S]{0,200}?blood test/, 'blood test 之前要 blood pkg fetch')

  // Windows 安装脚本装到 %LOCALAPPDATA%\Programs\Blood，不是 ~/.blood
  assert.match(workflow, /LOCALAPPDATA[^\n]*Programs\\Blood\\bin/, 'Windows 要按真实安装位置找 blood')
  assert.doesNotMatch(
    workflow,
    /\$bin = Join-Path \$HOME '\.blood\\bin'\n\s*if \(-not \(Test-Path \$bin\)\)/,
    '不得只认 ~/.blood/bin 就抛错（Windows 上不存在）',
  )

  // --prepare-only 必须真的存在且只做前置
  const script = read('scripts/build-desktop.mjs')
  assert.match(script, /--prepare-only/)
  assert.match(script, /if \(options\.prepareOnly\)/)
})

test('CI：用 bash 语法的步骤必须显式声明 shell: bash（2026-12-28 第三次事故回归锁）', () => {
  const workflow = read('.github/workflows/release-desktop.yml')
  const lines = workflow.split('\n')

  // 极简步骤解析：步骤是 「- name: X」 起、到下一个同级 「- 」或更外层为止
  const steps = []
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)- name: (.+)$/.exec(lines[i])
    if (m === null) {
      continue
    }
    const indent = m[1]
    const block = []
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j]
      if (line.trim() === '') {
        block.push(line)
        continue
      }
      const lineIndent = line.length - line.trimStart().length
      if (lineIndent <= indent.length) {
        break
      }
      block.push(line)
    }
    steps.push({ name: m[2], body: block.join('\n') })
  }
  assert.ok(steps.length > 10, '没解析到足够的步骤，解析器要跟着 YAML 结构调整')

  // 复盘：Windows runner 默认 shell 是 pwsh，`set -euo pipefail` 会被当成 Set-Variable 直接报错。
  // 只要步骤里出现 bash 专有语法，就必须显式 shell: bash。
  const offenders = steps.filter((step) => {
    const hasBashism = /set -eu|#!/m.test(step.body)
    const declared = /^\s+shell: bash\s*$/m.test(step.body)
    return hasBashism && !declared
  })
  assert.deepEqual(
    offenders.map((step) => step.name),
    [],
    `这些步骤用了 bash 语法却没写 shell: bash：${offenders.map((s) => s.name).join('、')}`,
  )

  // 反向确认：Windows 专属步骤必须是 pwsh（PowerShell 语法在 bash 下会炸）
  for (const step of steps) {
    if (step.name.includes('Windows') && /^\s+if: .*Windows/m.test(step.body)) {
      assert.match(step.body, /shell: pwsh/, `${step.name} 是 Windows 专属，应声明 shell: pwsh`)
    }
  }
})

test('CI：Windows 必须用 clang >= 22（2026-12-28 第四次事故回归锁）', () => {
  const workflow = read('.github/workflows/release-desktop.yml')
  // VS 18 的 MSVC STL 要求 clang >= 22：yvals_core.h 里
  // `static_assert(false, "error STL1000: Unexpected compiler version, expected Clang 22 or newer.")`
  // windows-latest 镜像预装 clang 20，不升级就连 <string> 都编不过。
  assert.match(workflow, /LLVM_VERSION = '(\d+)\.(\d+)\.(\d+)'/, '要显式钉住 LLVM 版本')

  const [, major] = /LLVM_VERSION = '(\d+)/.exec(workflow)
  assert.ok(Number(major) >= 22, `钉住的 LLVM 主版本 ${major} 低于 22，MSVC STL 会拒绝编译`)

  // 必须有「装完仍然 < 22 就抛错」的兜底，否则版本解析失败时会静默用旧编译器
  assert.match(workflow, /if \(\$major -lt 22\)[\s\S]{0,200}?throw/, 'clang 版本不足时要显式失败')
  // Windows 链接需要 lld-link
  assert.match(workflow, /lld-link/)
})
