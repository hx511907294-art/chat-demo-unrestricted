/* eslint-disable no-console -- 打包脚本：进度、产物路径与错误必须打到终端。 */
/**
 * 桌面端打包（2.7.78）：Blood 宿主 + `pnpm build` 产出的 dist → 一个可分发的目录（可选压缩包）。
 *
 * 用法：node scripts/build-desktop.mjs [--out <dir>] [--skip-web] [--archive]
 *                                      [--formats <list>] [--tools-dir <dir>]
 *
 *   --out <dir>  产物根目录，默认 <仓库>/desktop-dist（相对路径按当前工作目录解析）
 *   --skip-web   跳过 `pnpm build`，直接用现有 dist/
 *   --archive    额外产出压缩包（POSIX: .tar.gz，Windows: .zip）
 *   --formats    额外交给 scripts/package-desktop.mjs 产出系统包，逗号分隔：
 *                Linux deb,rpm,pkg.tar.zst；Windows exe；macOS pkg（默认不产出）
 *   --tools-dir  传给 package-desktop.mjs 的额外工具目录（非标准安装的工具链用）
 *   --prepare-only  只做版本校验与 Windows WebView2 SDK 准备，不构建
 *   --rpm-rcfile / --rpm-macros / --rpm-config-dir
 *                同样透传给 package-desktop.mjs（非标准安装的 rpm 工具链用，
 *                例如把 rpm 解压到临时目录时；CI 用发行版包则不需要）
 *   -h, --help   显示用法
 *
 * 产物：
 *   <out>/deepseek-unrestricted-desktop-<version>-<platform>/
 *     deepseek-unrestricted(.exe)  Blood 宿主（文件名取 desktop/version.blood 的 APP_NAME）
 *     web/                         dist 的拷贝（宿主按 <exe目录>/web 找到它）
 *     README.txt                   中文启动说明
 *     DeepSeek Unrestricted.app/   仅 macOS：Contents/{Info.plist,MacOS/<exe>,Resources/web}
 *   <out>/deepseek-unrestricted-desktop-<version>-<platform>.tar.gz|.zip   （--archive）
 *
 * 版本号三处必须一致（package.json / desktop/version.blood / desktop/package.blood），
 * 不一致直接失败：避免「Web 端发了新版、桌面端还停在旧版」这种漂移。
 */
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildShellCommand } from './lib/quote.mjs'
import { extractZipEntries } from './lib/unzip.mjs'
import { writeZipDir } from './lib/zip.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const desktopDir = join(root, 'desktop')
const distDir = join(root, 'dist')
const isWindows = process.platform === 'win32'

/** macOS 应用包：包名、Bundle ID、最低系统版本（写进 Info.plist）。 */
const BUNDLE_NAME = 'DeepSeek Unrestricted'
const BUNDLE_ID = 'com.xiaohuangbo.deepseekunrestricted'
const MIN_MACOS = '15.0'

/** 打印错误并以退出码 1 结束：打包失败必须让 CI 变红，不能悄悄产出半个包。 */
function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function printHelp() {
  console.log('用法：node scripts/build-desktop.mjs [--out <dir>] [--skip-web] [--archive] [--formats <list>]')
  console.log('')
  console.log('  --out <dir>  产物根目录（默认 <仓库>/desktop-dist）')
  console.log('  --skip-web   跳过 pnpm build，直接用现有 dist/')
  console.log('  --archive    额外产出压缩包（POSIX: .tar.gz，Windows: .zip）')
  console.log('  --formats    额外出系统包（Linux: deb,rpm,pkg.tar.zst；Windows: exe；macOS: pkg）')
  console.log('  --tools-dir  传给 package-desktop.mjs 的额外工具目录')
  console.log('  --prepare-only  只做版本校验与 Windows WebView2 SDK 准备，不构建（CI 里给 blood test 铺路）')
  console.log('  --rpm-rcfile / --rpm-macros / --rpm-config-dir  透传给 package-desktop.mjs')
  console.log('  -h, --help   显示本用法')
}

function parseArgs(argv) {
  const options = {
    out: join(root, 'desktop-dist'),
    skipWeb: false,
    archive: false,
    prepareOnly: false,
    formats: [],
    toolsDir: '',
    rpmRcfile: '',
    rpmMacros: '',
    rpmConfigDir: '',
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--skip-web') {
      options.skipWeb = true
    } else if (arg === '--archive') {
      options.archive = true
    } else if (arg === '--prepare-only' || arg === '--prepare') {
      options.prepareOnly = true
    } else if (arg === '--formats' || arg.startsWith('--formats=')) {
      const value = arg === '--formats' ? argv[i + 1] : arg.slice('--formats='.length)
      if (arg === '--formats') {
        i += 1
      }
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--formats 需要一个列表参数，例如 --formats deb,rpm,pkg.tar.zst')
      }
      options.formats = value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '')
    } else if (arg === '--tools-dir' || arg.startsWith('--tools-dir=')) {
      const value = arg === '--tools-dir' ? argv[i + 1] : arg.slice('--tools-dir='.length)
      if (arg === '--tools-dir') {
        i += 1
      }
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--tools-dir 需要一个目录参数，例如 --tools-dir /opt/tools/bin')
      }
      options.toolsDir = resolve(process.cwd(), value)
    } else if (arg === '--rpm-rcfile' || arg.startsWith('--rpm-rcfile=')) {
      const value = arg === '--rpm-rcfile' ? argv[(i += 1)] : arg.slice('--rpm-rcfile='.length)
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--rpm-rcfile 需要一个文件参数')
      }
      options.rpmRcfile = resolve(process.cwd(), value)
    } else if (arg === '--rpm-macros' || arg.startsWith('--rpm-macros=')) {
      const value = arg === '--rpm-macros' ? argv[(i += 1)] : arg.slice('--rpm-macros='.length)
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--rpm-macros 需要一个文件列表参数（冒号分隔）')
      }
      options.rpmMacros = value
    } else if (arg === '--rpm-config-dir' || arg.startsWith('--rpm-config-dir=')) {
      const value = arg === '--rpm-config-dir' ? argv[(i += 1)] : arg.slice('--rpm-config-dir='.length)
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--rpm-config-dir 需要一个目录参数')
      }
      options.rpmConfigDir = resolve(process.cwd(), value)
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      const value = arg === '--out' ? argv[i + 1] : arg.slice('--out='.length)
      if (arg === '--out') {
        i += 1
      }
      if (value === undefined || value === '' || value.startsWith('-')) {
        fail('--out 需要一个目录参数，例如 --out desktop-dist')
      }
      options.out = resolve(process.cwd(), value)
    } else if (arg === '-h' || arg === '--help') {
      printHelp()
      process.exit(0)
    } else {
      fail(`未知参数：${arg}（-h 看用法）`)
    }
  }
  return options
}

/** 从 desktop/ 下的 Blood 源码里读一个字符串常量；读不到就失败（格式变了脚本要跟着改）。 */
function readBloodConst(file, pattern, label) {
  const text = readFileSync(join(desktopDir, file), 'utf8')
  const match = pattern.exec(text)
  if (match === null) {
    fail(`读不到 desktop/${file} 里的 ${label}（文件格式变了？脚本要跟着改）`)
  }
  return match[1]
}

/** 三处版本号必须一致，否则拒绝打包。 */
function assertVersionsMatch() {
  const pkgVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  const appVersion = readBloodConst(
    'version.blood',
    /pub\s+const\s+APP_VERSION\s*:\s*str\s*=\s*"([^"]+)"/,
    'APP_VERSION',
  )
  const manifestVersion = readBloodConst('package.blood', /^\s*version\s*:\s*"([^"]+)"/m, 'version')
  if (pkgVersion !== appVersion || appVersion !== manifestVersion) {
    console.error('✖ 版本号三处不一致，拒绝打包：')
    console.error(`  package.json          version     = ${pkgVersion}`)
    console.error(`  desktop/version.blood APP_VERSION = ${appVersion}`)
    console.error(`  desktop/package.blood version     = ${manifestVersion}`)
    process.exit(1)
  }
  console.log(
    `✓ 版本三处一致：package.json / desktop/version.blood / desktop/package.blood = ${pkgVersion}`,
  )
  return pkgVersion
}

/** 平台标签：Blood 桌面端只支持这三种组合，其余直接失败（别产出跑不起来的包）。 */
function resolvePlatform() {
  if (process.platform === 'linux' && process.arch === 'x64') {
    return 'linux-x64'
  }
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    return 'macos-arm64'
  }
  if (process.platform === 'win32' && process.arch === 'x64') {
    return 'windows-x64'
  }
  return fail(
    `不支持的平台 ${process.platform}-${process.arch}（只支持 linux-x64 / macos-arm64 / windows-x64）`,
  )
}


/** PATH 里有没有 blood（不 spawn 进程，纯文件探测）。 */
function hasBloodOnPath() {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter((dir) => dir !== '')
  const names = isWindows ? ['blood.exe', 'blood.cmd', 'blood.bat', 'blood'] : ['blood']
  for (const dir of dirs) {
    for (const name of names) {
      if (existsSync(join(dir, name))) {
        return true
      }
    }
  }
  return false
}

/**
 * 找 blood：环境变量 BLOOD > PATH 里的 blood > 官方安装目录 ~/.blood/bin。
 * 最后一个兜底是为了「装完 Blood 但当前 shell 没 export PATH」也能直接打包。
 */
function resolveBlood() {
  if (process.env.BLOOD !== undefined && process.env.BLOOD !== '') {
    return process.env.BLOOD
  }
  if (hasBloodOnPath()) {
    return 'blood'
  }
  const home = process.env.HOME ?? process.env.USERPROFILE ?? ''
  if (home !== '') {
    const installed = join(home, '.blood', 'bin', isWindows ? 'blood.exe' : 'blood')
    if (existsSync(installed)) {
      return installed
    }
  }
  return fail('找不到 blood：先装 Blood（https://github.com/anomalyco/blood），或用环境变量 BLOOD 指到可执行文件')
}

function run(command, commandArgs, options = {}) {
  const spawn = isWindows
    ? spawnSync(buildShellCommand(command, commandArgs), {
        stdio: 'inherit',
        shell: true,
        ...options,
      })
    : spawnSync(command, commandArgs, { stdio: 'inherit', ...options })
  if (spawn.error) {
    fail(`执行 ${command} 失败：${spawn.error.message}`)
  }
  if (spawn.status !== 0) {
    const detail =
      spawn.status === null ? `被信号 ${spawn.signal ?? '未知'} 终止` : `退出码 ${spawn.status}`
    fail(`${command} ${commandArgs.join(' ')} 失败：${detail}`)
  }
}

/** 递归统计目录字节数与文件数（产物报告用）。 */
function measureDir(dir) {
  let bytes = 0
  let files = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = measureDir(full)
      bytes += inner.bytes
      files += inner.files
    } else if (entry.isFile()) {
      bytes += statSync(full).size
      files += 1
    }
  }
  return { bytes, files }
}

function infoPlist(version, exeName) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>${exeName}</string>
  <key>CFBundleName</key>
  <string>${BUNDLE_NAME}</string>
  <key>CFBundleDisplayName</key>
  <string>${BUNDLE_NAME}</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleVersion</key>
  <string>${version}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>${MIN_MACOS}</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`
}

function readmeText({ version, platform, exeName }) {
  const runCommand = platform === 'windows-x64' ? exeName : `./${exeName}`
  const appLine =
    platform === 'macos-arm64'
      ? `  ${BUNDLE_NAME}.app  macOS 应用包（可直接双击，或 open "${BUNDLE_NAME}.app"）\n`
      : ''
  const runtime = {
    'linux-x64': 'libwebkit2gtk-4.1 与 GTK3（发行版自带；Debian/Ubuntu 装 libwebkit2gtk-4.1-0）',
    'macos-arm64': '系统自带的 WKWebView（无需额外安装）',
    'windows-x64': 'Edge WebView2 Runtime（Windows 11 / 新版 Edge 自带）',
  }[platform]
  return `DeepSeek Unrestricted 桌面版 ${version}（${platform}）

目录内容
  ${exeName}  桌面端宿主（Blood 写的原生可执行文件）
  web/  Web 端静态资源（pnpm build 的产物）
  README.txt  本说明
${appLine}
怎么运行
  ${runCommand}

运行后会发生什么
  1. 宿主在 127.0.0.1 上起一个只读静态服务（默认固定端口 18766；被占用时直接报错，不会静默换端口）；
  2. 打开一个系统原生窗口（GTK3 / NSWindow / Win32），窗口里是系统自带的 WebView
     （WebKitGTK / WKWebView / WebView2），加载上面那个本机地址——不是浏览器，没有地址栏和标签页；
  3. 关掉窗口，宿主跟着退出（退出码 0）。
  服务只监听本机回环地址，不对外网开放；健康检查：GET /__desktop/health 返回 200 ok。

系统要求
  ${runtime}
  没有图形会话（无 X11 / Wayland）时开不了窗口；此时用 --no-window 只起服务。

只起服务、不开窗口
  ${runCommand} --no-window
  终端会打印 http://127.0.0.1:<端口>/ ，自己用浏览器打开即可；Ctrl-C 结束。

数据目录（与浏览器版数据隔离）
  桌面端用独立的 WebView 数据目录，和你日常浏览器的登录、书签、localStorage 互不相干：
    Linux    $XDG_DATA_HOME/deepseek-unrestricted/webview（默认 ~/.local/share/deepseek-unrestricted/webview）
    macOS    ~/Library/Application Support/deepseek-unrestricted/webview
    Windows  %LOCALAPPDATA%\\deepseek-unrestricted\\webview
  换位置：--data-dir <目录>。删掉这个目录相当于把桌面端数据清空。

全部参数
  --web <DIR>          Web 资源目录（默认找可执行文件旁的 web/）
  --port <PORT>        本地端口；默认 18766（固定，换端口会读不到本地数据）；0 = 自动挑空闲端口
  --no-window          只起服务，不开原生窗口
  --data-dir <DIR>     WebView 数据目录
  --width <PX>         窗口宽度（默认 1280）
  --height <PX>        窗口高度（默认 860）
  --close-after <SEC>  开窗 N 秒后自动请求关窗并退出（无人值守冒烟用）
  -h, --help           帮助
  -V, --version        版本号

怎么结束
  关掉窗口即退出；--no-window 时在终端按 Ctrl-C（SIGTERM 同样有效）。

说明
  桌面端不做代码签名：首次启动系统可能提示「未知开发者」/ SmartScreen，手动放行即可。
  许可证见仓库根目录的 LICENSE / LICENSE-AGPL-3.0 / LICENSE-MITNC-1.0（web/ 里也带了一份）。
`
}

/**
 * Windows 上把 WebView2 SDK（NuGet 包）取到 desktop/vendor/webview2：
 * package.blood 的 windows Link 指向 include/ 与 lib/x64/，SDK 体积大且与编译器无关，不入库。
 * 已就绪则跳过，CI 与本地重复构建都不会重复下载。
 */

async function prepareWindowsSdk() {
  if (!isWindows) {
    return
  }
  const vendor = join(desktopDir, 'vendor', 'webview2')
  const header = join(vendor, 'include', 'WebView2.h')
  const loader = join(vendor, 'lib', 'x64', 'WebView2LoaderStatic.lib')
  if (existsSync(header) && existsSync(loader)) {
    console.log('==> WebView2 SDK 已就绪')
    return
  }
  console.log('==> 下载 WebView2 SDK（NuGet）')
  const indexRes = await fetch('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/index.json')
  if (!indexRes.ok) {
    fail(`查不到 WebView2 版本列表：HTTP ${indexRes.status}`)
  }
  const { versions } = await indexRes.json()
  const stable = versions.filter((v) => !v.includes('-')).pop()
  if (stable === undefined) {
    fail('NuGet 上没有可用的 WebView2 稳定版')
  }
  console.log(`==> WebView2 ${stable}`)
  const pkgRes = await fetch(
    `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${stable}/microsoft.web.webview2.${stable}.nupkg`,
  )
  if (!pkgRes.ok) {
    fail(`下载 WebView2 SDK 失败：HTTP ${pkgRes.status}`)
  }
  mkdirSync(vendor, { recursive: true })
  const nupkg = join(vendor, 'webview2.nupkg')
  writeFileSync(nupkg, Buffer.from(await pkgRes.arrayBuffer()))
  // 解包用 Node 自己读 zip，不依赖系统工具：
  // Windows PowerShell 5.1 的 Expand-Archive 在长路径上有 ExtractToDirectory 重载 bug，
  // 而 GitHub runner 的默认 shell 恰恰会调到它。只挑需要的条目解出来，省掉整包展开。
  const wanted = {
    'build/native/include/WebView2.h': join(vendor, 'include', 'WebView2.h'),
    'build/native/include/WebView2EnvironmentOptions.h': join(
      vendor,
      'include',
      'WebView2EnvironmentOptions.h',
    ),
    'build/native/x64/WebView2LoaderStatic.lib': loader,
  }
  let names
  try {
    names = extractZipEntries(nupkg, wanted)
  } catch (error) {
    fail(`解包 WebView2 SDK 失败：${error.message}`)
  }
  for (const [entry, dest] of Object.entries(wanted)) {
    if (!existsSync(dest)) {
      fail(`WebView2 SDK 包结构与预期不符（缺 ${entry}，包内条目：${names.slice(0, 8).join('、')}）`)
    }
  }
  rmSync(nupkg, { force: true })
  console.log('==> WebView2 SDK 就绪')
}

const options = parseArgs(process.argv.slice(2))
const appName = readBloodConst(
  'version.blood',
  /pub\s+const\s+APP_NAME\s*:\s*str\s*=\s*"([^"]+)"/,
  'APP_NAME',
)
const version = assertVersionsMatch()
const platform = resolvePlatform()
const exeName = platform === 'windows-x64' ? `${appName}.exe` : appName

// --prepare-only：只把「构建前必须具备的东西」备好（版本一致性 + Windows 的 WebView2 SDK）。
// CI 里先跑这一步，再跑 blood test——测试二进制会链接 native/ 下的垫片，
// Windows 上缺 SDK 头文件会直接编不过；本地跑 blood test 之前也能用它铺路。
if (options.prepareOnly) {
  console.log('==> --prepare-only：只准备，不构建')
  await prepareWindowsSdk()
  console.log('==> 准备完成')
  process.exit(0)
}

console.log(`==> 打包 ${appName} ${version}（${platform}）`)

mkdirSync(options.out, { recursive: true })
const stageName = `${appName}-desktop-${version}-${platform}`
const stageDir = join(options.out, stageName)
if (existsSync(stageDir)) {
  console.log(`==> 清理旧产物：${stageDir}`)
  rmSync(stageDir, { recursive: true, force: true })
}
mkdirSync(stageDir, { recursive: true })

// Web 端：默认现跑 pnpm build；--skip-web 时复用现有 dist/（主代理在跑构建时用）。
if (options.skipWeb) {
  console.log('==> --skip-web：跳过 pnpm build，直接用现有 dist/')
} else {
  console.log('==> pnpm build')
  run(isWindows ? 'pnpm.cmd' : 'pnpm', ['build'], { cwd: root })
}
if (!existsSync(join(distDir, 'index.html'))) {
  fail('dist/index.html 不存在：先跑 pnpm build（或去掉 --skip-web）')
}

// 宿主：blood build 直接输出到暂存目录，不碰 desktop/ 里已有的可执行文件。
const blood = resolveBlood()
const exePath = join(stageDir, exeName)
// 依赖：冷包缓存（CI 首次构建）下 blood build 会因为缺包收据直接失败，必须先取包。
console.log(`==> ${blood} pkg fetch`)
run(blood, ['pkg', 'fetch'], { cwd: desktopDir })
await prepareWindowsSdk()
console.log(`==> ${blood} build desktop.main -o ${exePath}`)
run(blood, ['build', 'desktop.main', '-o', exePath], { cwd: desktopDir })
if (!existsSync(exePath)) {
  fail(`blood build 没有产出 ${exePath}`)
}
chmodSync(exePath, 0o755)

// 组装：可执行文件 + web/（dist 拷贝）+ README.txt。
const webDir = join(stageDir, 'web')
console.log(`==> 拷贝 dist → ${webDir}`)
cpSync(distDir, webDir, { recursive: true })
if (!existsSync(join(webDir, 'index.html'))) {
  fail('拷贝后 web/index.html 不存在：dist 不完整，重跑 pnpm build')
}
writeFileSync(join(stageDir, 'README.txt'), readmeText({ version, platform, exeName }), 'utf8')

// macOS 额外产出 .app：Contents/MacOS/<exe> + Contents/Resources/web（宿主按 ../Resources/web 找）。
if (platform === 'macos-arm64') {
  const appDir = join(stageDir, `${BUNDLE_NAME}.app`)
  const contentsDir = join(appDir, 'Contents')
  const macOsDir = join(contentsDir, 'MacOS')
  const resourcesDir = join(contentsDir, 'Resources')
  mkdirSync(macOsDir, { recursive: true })
  mkdirSync(resourcesDir, { recursive: true })
  const bundledExe = join(macOsDir, exeName)
  cpSync(exePath, bundledExe)
  chmodSync(bundledExe, 0o755)
  cpSync(distDir, join(resourcesDir, 'web'), { recursive: true })
  // 应用图标：Info.plist 的 CFBundleIconFile=AppIcon 指向 Resources/AppIcon.icns。
  const icnsSrc = join(desktopDir, 'icon.icns')
  if (existsSync(icnsSrc)) {
    copyFileSync(icnsSrc, join(resourcesDir, 'AppIcon.icns'))
    console.log(`==> macOS 图标：${join(resourcesDir, 'AppIcon.icns')}`)
  } else {
    console.log('==> desktop/icon.icns 不存在：.app 不带图标（先跑 python3 scripts/build-icons.py）')
  }
  writeFileSync(join(contentsDir, 'Info.plist'), infoPlist(version, exeName), 'utf8')
  console.log(`==> macOS 应用包：${appDir}`)
}

let archivePath = ''
if (options.archive) {
  const isZip = platform === 'windows-x64'
  archivePath = join(options.out, `${stageName}.${isZip ? 'zip' : 'tar.gz'}`)
  rmSync(archivePath, { force: true })
  if (isZip) {
    // 自己写 zip：Windows PowerShell 5.1 的 Compress-Archive 有长路径问题，
    // 而且它压目录时不含顶层文件夹，与 tar.gz 的层级还不一致。
    console.log(`==> 写 zip → ${archivePath}`)
    const count = writeZipDir(archivePath, stageDir, stageName)
    console.log(`   已打入 ${count} 个文件`)
  } else {
    console.log(`==> tar -czf → ${archivePath}`)
    run('tar', ['-czf', archivePath, '-C', options.out, stageName])
  }
}

// 二次打包（可选）：把暂存目录交给 scripts/package-desktop.mjs 产出系统包。
// 默认不跑：本机没装 dpkg-deb / rpmbuild / makensis / pkgbuild 时构建仍应成功。
const packageArtifacts = []
if (options.formats.length > 0) {
  console.log(`==> 二次打包：${options.formats.join(', ')}`)
  const packager = join(root, 'scripts', 'package-desktop.mjs')
  const args = [packager, '--stage', stageDir, '--out', options.out, '--formats', options.formats.join(',')]
  if (options.toolsDir !== '') {
    args.push('--tools-dir', options.toolsDir)
  }
  if (options.rpmRcfile !== '') {
    args.push('--rpm-rcfile', options.rpmRcfile)
  }
  if (options.rpmMacros !== '') {
    args.push('--rpm-macros', options.rpmMacros)
  }
  if (options.rpmConfigDir !== '') {
    args.push('--rpm-config-dir', options.rpmConfigDir)
  }
  run(process.execPath, args)
  // 产物名由 package-desktop.mjs 决定，这里按扩展名收进报告（压缩包是 .tar.gz/.zip，不会混进来）。
  for (const entry of readdirSync(options.out)) {
    if (/\.(deb|rpm|pkg\.tar\.zst|pkg|exe)$/.test(entry)) {
      packageArtifacts.push(join(options.out, entry))
    }
  }
}

console.log('')
console.log('==> 产物')
const stage = measureDir(stageDir)
console.log(`  ${stageDir}（目录：${stage.files} 个文件，${stage.bytes} 字节）`)
if (archivePath !== '') {
  console.log(`  ${archivePath}（${statSync(archivePath).size} 字节）`)
}
for (const artifact of packageArtifacts) {
  console.log(`  ${artifact}（${statSync(artifact).size} 字节）`)
}
