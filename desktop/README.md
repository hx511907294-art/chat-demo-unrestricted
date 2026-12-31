# DeepSeek Unrestricted 桌面端

用 [Blood](https://github.com/anomalyco/blood) 写的原生宿主：把 `pnpm build` 产出的 `dist` 当成静态站点起在
`http://127.0.0.1:<端口>/`（默认端口固定 `18766`，被占用时直接报错、绝不静默换端口），然后打开**系统原生窗口**——窗口里是
**系统自带的 WebView**（不是浏览器，没有地址栏、没有标签页）。窗口关掉，宿主跟着退出。

- 宿主入口：`desktop.main`（`desktop/package.blood` 的 `entry`）
- 版本：与仓库 `package.json` 的 `version` 一致（`desktop/version.blood`，打包时三处校验）
- 打包脚本：`scripts/build-desktop.mjs`（版本号三处不一致直接失败）
- 发布流水线：`.github/workflows/release-desktop.yml`（三平台 matrix + `gh release`）

## 目录结构

```
desktop/
├── package.blood      包清单：name / version / toolchain 0.0.25 / entry: desktop.main / deps / grants / ffi
├── version.blood      APP_NAME / APP_VERSION / DEEPSEEK_UNRESTRICTED_WEB / 原生窗口标题
├── paths.blood        可执行文件目录、Web 资源根候选、各平台 WebView 数据目录
├── serve.blood        只读静态服务：GET/HEAD、SPA 回退、/__desktop/health
├── window.blood       原生窗口 C ABI 的 extern service 声明、参数校验、结果码文案
├── main.blood         入口：解析 CLI → fork 起服务 → 主线程开窗 → 窗口关了宿主退
├── *_tests.blood      `blood test` 用的单元测试（paths / serve / window）
├── package.lock       依赖锁
└── native/            C / ObjC / C++ 垫片：webview_abi.h + webview_linux.c / webview_mac.m / webview_win.cpp
```

三份垫片实现同一个 C ABI（`native/webview_abi.h`：`blood_desktop_webview_open` /
`blood_desktop_webview_request_close`），通过 `package.blood` 的 `ffi` 块链接：

| 平台 | 窗口 | WebView | 垫片 | 链接 |
| --- | --- | --- | --- | --- |
| Linux | GTK3 窗口 | WebKitGTK 4.1 | `native/webview_linux.c` | `webkit2gtk-4.1` / `gtk-3` / `gobject-2.0` / `glib-2.0` |
| macOS | NSWindow | WKWebView | `native/webview_mac.m` | Cocoa / WebKit / Foundation 框架 |
| Windows | Win32 窗口 | WebView2 | `native/webview_win.cpp` | `WebView2LoaderStatic` + Win32 库 |

Linux 垫片自带最小函数原型、**不包含发行版头文件**（Blood 的 Link 不支持 pkg-config，写死 include 路径跨发行版会挂）。

`node scripts/build-desktop.mjs` 之后的产物布局：

```
desktop-dist/deepseek-unrestricted-desktop-2.7.83-linux-x64/
├── deepseek-unrestricted        宿主可执行文件（Windows 为 deepseek-unrestricted.exe）
├── web/                         dist 的拷贝（宿主按 <exe目录>/web 找到它）
├── README.txt                   中文启动说明
└── DeepSeek Unrestricted.app/   仅 macOS：Contents/{Info.plist,MacOS/<exe>,Resources/web}
```

## 构建

1. 装 Blood（<https://github.com/anomalyco/blood>）：

   ```bash
   # Linux / macOS
   curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
   export PATH="$HOME/.blood/bin:$PATH"

   # Windows（PowerShell）
   Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.ps1' -OutFile install.ps1
   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
   ```

   装完 `blood --version` 能出结果即可；打包脚本用 `process.env.BLOOD || 'blood'` 找它，
   所以也可以用 `BLOOD=/path/to/blood` 指到别处。CI 按 `package.blood` 里钉死的 `0.0.25` 装。

2. `pnpm install && pnpm build` —— 打包脚本默认会自己跑 `pnpm build`；加 `--skip-web` 则复用现有 `dist/`。

3. `node scripts/build-desktop.mjs [--out <dir>] [--skip-web] [--archive]`

   | 参数 | 作用 |
   | --- | --- |
   | `--out <dir>` | 产物根目录，默认 `desktop-dist`（相对路径按当前工作目录解析） |
   | `--skip-web` | 跳过 `pnpm build`，直接用现有 `dist/` |
   | `--archive` | 额外产出压缩包：POSIX 用 `tar -czf`（`.tar.gz`），Windows 用 `Compress-Archive`（`.zip`） |
   | `--formats <list>` | 额外出系统安装包（见下）；默认不产出，本机没装打包工具时构建仍应成功 |
   | `--tools-dir <dir>` | 额外工具目录（非标准安装的 `dpkg-deb` / `rpmbuild` / `makensis` / `pkgbuild`） |
   | `--rpm-rcfile` / `--rpm-macros` / `--rpm-config-dir` | 透传给 `package-desktop.mjs` 的 rpm 工具链参数 |

4. 需要系统安装包时加 `--formats`：同一份暂存目录交给 `scripts/package-desktop.mjs` 二次打包。

   ```bash
   # Linux：.deb + .rpm + .pkg.tar.zst
   node scripts/build-desktop.mjs --archive --formats deb,rpm,pkg.tar.zst

   # Windows：NSIS 安装包
   node scripts/build-desktop.mjs --archive --formats exe

   # macOS：.pkg
   node scripts/build-desktop.mjs --archive --formats pkg
   ```

   脚本会断言 `package.json` 的 `version`、`desktop/version.blood` 的 `APP_VERSION`、
   `desktop/package.blood` 的 `version` **三处一致**，不一致就打印三处值并以退出码 1 结束。
   在 Windows 上脚本还会先把 **WebView2 SDK 从 NuGet 下载到 `desktop/vendor/webview2`**（不入库）。

平台要求：

| 平台 | 构建要求 | 运行时要求 |
| --- | --- | --- |
| Linux | x86-64-v3 + glibc 2.27+ + Clang 16+ | libwebkit2gtk-4.1 + GTK3 + 图形会话（无 X11 / Wayland 时开不了窗口，用 `--no-window`） |
| macOS | 15+ arm64 + Xcode Command Line Tools | WKWebView 系统自带 |
| Windows | 10/11 x86-64（**实验性**）：Clang 16+、lld-link、MSVC Build Tools、Windows SDK | Edge WebView2 Runtime |

## 运行

```
./deepseek-unrestricted                    # Windows：deepseek-unrestricted.exe
./deepseek-unrestricted --no-window        # 只起本地服务，不开原生窗口
./deepseek-unrestricted --close-after 14   # 开窗 14 秒后自动请求关窗并退出（无人值守冒烟）
```

macOS 也可以直接双击 `DeepSeek Unrestricted.app`。

全部 CLI 参数：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--web <DIR>` | 自动探测 | Web 资源目录 |
| `--port <PORT>` | `18766` | 本地端口；默认固定（端口 = origin，变了就读不到本地数据）；被占用时启动失败并提示用 `--port`；`0` = 自动挑空闲端口 |
| `--no-window` | 关 | 只起本地服务，不开原生窗口 |
| `--data-dir <DIR>` | 平台默认 | WebView 数据目录（macOS 上被忽略） |
| `--width <PX>` | `1280` | 窗口宽度（320–16384） |
| `--height <PX>` | `860` | 窗口高度（240–16384） |
| `--close-after <SECONDS>` | 不启用 | 开窗 N 秒后自动请求关窗并退出 |
| `-h`, `--help` | — | 帮助 |
| `-V`, `--version` | — | 版本号 |

Web 资源根按顺序探测，取第一个含 `index.html` 的目录（一个都没有 → 退出码 2）：

1. `--web <DIR>`
2. 环境变量 `DEEPSEEK_UNRESTRICTED_WEB`
3. `<exe目录>/web`
4. `<exe目录>/../Resources/web`（macOS `.app`）
5. `<exe目录>/../web`
6. `./dist`
7. `./web`

静态服务行为：只允许 `GET` / `HEAD`（其它方法 405）；缺失资源 404；支持 ETag / 304 / Range / HEAD；
单文件缓冲上限 256 MiB；路径穿越被挡住（点段 404 → SPA 回退，编码穿越 400）；
最后一段不带扩展名的路径（`/settings`、`/chat/42`）回退到 `index.html`；
`GET /__desktop/health` 返回 200 `ok`。

端口与 origin：WebView 的 localStorage / IndexedDB 按 origin（协议 + 主机 + 端口）隔离，所以默认端口必须固定
（`18766`，避开 Android 壳的 `18765`）。默认端口被占用时宿主**不会**自动换端口（换了端口就等于换 origin，
历史会话 / 设置 / API Key 会全部读不到），而是打印可操作提示并以退出码 2 结束：换端口用 `--port <PORT>`，
或结束占用该端口的程序后重试。

## 线程模型与生命周期

- `blood_desktop_webview_open` **必须在进程主线程调用**（macOS AppKit 硬性要求），并一直阻塞到窗口关闭；
  所以静态服务跑在 **fork** 里，窗口占住主线程。
- 窗口关闭后宿主置位原子标志，服务的 tick 看到就优雅排空（2 秒）退出，宿主退出码 0。
- `blood_desktop_webview_request_close` 是线程安全的（GTK `g_idle_add` / macOS `dispatch_async` /
  Win32 `PostMessage`），所以单独声明成 shareable 的 extern service，可以从 fork 里调用；
  `--close-after` 走的就是和用户关窗同一条退出路径。
- 开窗前校验：地址必须是本机回环（`http://127.0.0.1:` / `http://localhost:`）、标题不能为空、
  宽高在 320×240 – 16384×16384 之间。
- 退出码：0 正常（窗口关闭或 `--no-window` 被信号收尾）、1 窗口创建失败 / 本地服务异常、2 启动失败
  （找不到 Web 资源 / 监听失败 / 监听信号失败 / 开窗参数被拒）。
- `--no-window` 时不碰任何图形库，Ctrl-C / SIGTERM 优雅排空 2 秒后退出（退出码 0）。

## 数据隔离

桌面端用的是**独立的 WebView 数据目录**，和浏览器版的 localStorage / IndexedDB 互不相干：

| 平台 | 默认数据目录 |
| --- | --- |
| Linux | `$XDG_DATA_HOME/deepseek-unrestricted/webview`（否则 `~/.local/share/deepseek-unrestricted/webview`） |
| macOS | `~/Library/Application Support/deepseek-unrestricted/webview` |
| Windows | `%LOCALAPPDATA%\deepseek-unrestricted\webview` |

`--data-dir <DIR>` 可覆盖；删掉这个目录等于把桌面端数据清空。
**macOS 上 `--data-dir` 被忽略**：WKWebView 的默认数据仓库本来就按应用隔离。

## 系统安装包

`scripts/package-desktop.mjs` 读 `scripts/build-desktop.mjs` 的暂存目录，按平台产出安装包：

| 平台 | 格式 | 工具 | 产物 |
| --- | --- | --- | --- |
| Linux | `.deb` | `dpkg-deb` | `deepseek-unrestricted-desktop_<版本>_amd64.deb` |
| Linux | `.rpm` | `rpmbuild` | `deepseek-unrestricted-desktop-<版本>-1.x86_64.rpm` |
| Linux | `.pkg.tar.zst` | `tar --zstd` | `deepseek-unrestricted-desktop-<版本>-1-x86_64.pkg.tar.zst` |
| Windows | `.exe`（NSIS） | `makensis` | `deepseek-unrestricted-desktop-<版本>-windows-x64-setup.exe` |
| macOS | `.pkg` | `pkgbuild` | `deepseek-unrestricted-desktop-<版本>-macos-arm64.pkg` |

Linux 三个包的布局一致：

```
/opt/deepseek-unrestricted-desktop/          可执行文件 + web/ + README.txt
/usr/bin/deepseek-unrestricted-desktop      → /opt/deepseek-unrestricted-desktop/deepseek-unrestricted
/usr/share/applications/deepseek-unrestricted-desktop.desktop
/usr/share/icons/hicolor/512x512/apps/deepseek-unrestricted-desktop.png
```

`/usr/bin` 用**符号链接**而不是包装脚本：宿主用 `std.sys.Process.self_path()` 解析 Web 资源根，
Linux 上取的是 `/proc/self/exe`（已解析符号链接），所以走链接启动仍然找得到 `<真实目录>/web`。

只生成元数据、不调用打包工具（方便人工核对或提前发现模板错误）：

```bash
node scripts/package-desktop.mjs --emit-metadata /tmp/meta --stage desktop-dist/<暂存目录>
```

## 图标

全套图标由 `scripts/build-icons.py` 从仓库根目录的 `logo.png` 生成（白底方形、图形占 82% 居中留白），
**产物提交入库**，构建时直接取用，不在 CI 里做图像处理：

| 产物 | 用途 |
| --- | --- |
| `desktop/icon.png` | 512×512 主图（通用引用） |
| `desktop/icons/hicolor/<N>x<N>/apps/deepseek-unrestricted-desktop.png` | Linux 图标主题，16 / 32 / 48 / 64 / 128 / 256 / 512 共 7 档 |
| `desktop/icon.ico` | Windows 图标（7 尺寸），既给 `package.blood` 嵌进 PE 资源，也给 NSIS 安装包与卸载程序 |
| `desktop/icon.icns` | macOS 图标（7 元素），打进 `.app` 的 `Contents/Resources/AppIcon.icns` |

重新生成（改 `logo.png` 后跑一次即可，需要 Pillow）：

```bash
python3 -m pip install --user Pillow
python3 scripts/build-icons.py
```

两个格式约定（踩过坑，别改回去）：

- **`icon.ico` 的条目必须是 BMP/DIB，不能用 PNG 压缩**。PIL 保存 ICO 时一律用 PNG，但 ICO 规范里
  PNG 条目只有 256×256 被普遍接受；更小尺寸用 PNG 会让资源编译器（Blood 的 PE 嵌入、NSIS）
  行为不可靠。生成器里手写了 BITMAPINFOHEADER + 底向上的 32bpp BGRA XOR 位图 + 1bpp AND 掩码。
- **`icon.icns` 是手写容器**：`icns` + 总长，之后每项 = 4 字节类型（`icp4`/`icp5`/`icp6`/`ic07`–`ic10`）
  + 长度 + PNG。生成器会自检头、总长、每项长度与 PNG 魔数。

## 打包与 CI

- `scripts/build-desktop.mjs` 组装「可执行文件 + `web/`（dist 拷贝）+ `README.txt`」，macOS 额外产出
  `DeepSeek Unrestricted.app`；加 `--formats` 再调 `scripts/package-desktop.mjs` 出系统包。
- `.github/workflows/release-desktop.yml` 在 ubuntu-latest / macos-latest / windows-latest 三平台各打一套
  「压缩包 + 系统包」并全部挂到 Release；**Linux CI 额外安装 `libwebkit2gtk-4.1-dev`、`rpm`、`zstd`**，
  **Windows CI 用 chocolatey 装 NSIS**，**macOS 用系统自带的 `pkgbuild`**，
  **Windows 的 WebView2 SDK 由构建脚本从 NuGet 下载到 `desktop/vendor/webview2`**（不入库）。
- 桌面端**不做代码签名**，workflow 不需要任何 Secret。

## 已实测结论

本机 Linux x86-64（blood 0.0.25）真跑：

- `blood check` 通过；`blood test` 11/11 通过；
- 构建出 1.44 MB ELF，`ldd` 显示链上 `libwebkit2gtk-4.1.so.0` / `libgtk-3.so.0`；
- 真实原生窗口打开并渲染应用（截图：KDE 原生标题栏「DeepSeek Unrestricted」、无地址栏无标签页、
  侧栏与设置弹窗正常）；
- WebView 数据目录里出现 `localstorage/http_127.0.0.1_<端口>.localstorage` 与
  `databases/indexeddb/v1/http_127.0.0.1_<端口>/…/IndexedDB.sqlite3`——证明 WebView 真的从本机服务
  加载了应用并初始化了存储；
- `--close-after 14` 冒烟：日志 `窗口已关闭`、退出码 0、无残留进程；
- 静态服务复核：首页 200、主 bundle 与 `dist` 逐字节一致、SPA 路由与 index 一致、缺失资源 404、
  自检端点 200、HEAD 200、大文件 Range 206、ETag 命中 304、POST 405、路径穿越零泄漏。

**macOS / Windows 的垫片只做了源码级实现，本机无法编译验证。**

## 已知限制

- **内容仍由系统 WebView 渲染**：窗口是系统原生窗口，但界面不是用原生 GUI 控件重写的。
- **Linux 的 WebKitGTK 没有 WebGPU**：浏览器内 WebLLM 本地模型不可用（与 APK 同款限制）。
- **无代码签名**：没有 Apple Developer ID、没有 Authenticode 证书，首次启动系统可能提示
  「未知开发者」/ SmartScreen，需要手动放行；发布流水线也不需要任何签名 Secret。
- **WebView2 SDK 需联网下载**（构建时从 NuGet 取）。
- **macOS / Windows 垫片未在本机编译验证**（只有源码级实现）。
- **Blood 仍是 pre-alpha（0.0.25）**：1.0 前不保证向后兼容，升级 Blood 后先跑
  `blood check` / `blood test`。
