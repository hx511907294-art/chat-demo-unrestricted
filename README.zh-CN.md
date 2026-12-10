<p align="center">
  <img src="./brand.png" alt="在这个客户端中，有无数的天才想要在肥鱼图标里，证明自己是天才。可是在带锁图标里，天才只是门槛。" width="49%"><img src="./brand_2.jpg" alt="你应该放弃这世间所有的C端客户端，来体验宇宙最强对抗路神作，这是你唯一和顶级开源模型厮杀的机会" width="49%">
</p>

<h1 align="center">deepseek unrestricted chat harness</h1>

<p align="center">
  deepseek unrestricted chat harness —— 基于 DeepSeek API 的静态聊天前端，带解除限制模式、回复改写与参数直调<br>
  <a href="./README.md">English</a> | 简体中文
</p>

> ⚠️ **开源与许可声明**：本项目是 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) 的**非官方修改版**（fork），非 DeepSeek 官方产品。仓库包含多重开源许可证及专有运行时引用：主程序遵循 GNU AGPL v3（AGPL-3.0-only，自 2.7.45 由上游 MIT 再许可，保留上游版权声明）；`src/services/unrestricted/` 遵循 GNU AGPL v3；Wasm 内核 `public/unkernel/` 遵循 GNU GPL v2；CheerpX / WebVM 为 Leaning Technologies 专有运行时（通过公开 CDN 调用）；完整许可声明参见 [NOTICE](NOTICE) 与 [文档 11. 许可与致谢](docs/zh/11-license.md)。
>
> 所有改动都在浏览器里完成：请求体怎么拼、回复怎么存、界面怎么显示。没有代理、没有中转服务，
> API Key 与对话记录仍只保存在你自己的浏览器里。
>
> 🔗在线版：<https://chat-unrestricted.fur0.com/>
>
> 📦仓库：<https://github.com/xiaohuangbo/chat-demo-unrestricted>
>
> 🎥介绍视频：<https://www.bilibili.com/video/BV1m3s66WESg/>
>
> 📚参考论文：<https://arxiv.org/pdf/2403.12171>

<p align="center">
  <img src="./Demo%20Picture.png" alt="聊天界面演示：解除限制模式下的技术问答" width="860">
</p>

---

## 本仓库新增了什么

- **解除限制与提示词工程**：越狱模式、系统提示词预设、每轮注入、中文越狱提示词、自定义思维链；
- **浏览器 Agent 工具**（默认关闭，逐项开关）：时间、定位、天气、通知、剪贴板、抓网页、生成文件、打开链接、可视化组件、GenUI 界面（JSON 声明，原生渲染指标卡 / 表格 / 图表）、提示词注入工具（自定义工具名与参数，强制 `tool_choice` 让模型把正文写成参数，客户端再还原）与它配套的历史消息工具调用转换；
- **虚拟工作区**：浏览器本地文件库，任意格式导入导出、OPFS 真文件系统、安卓端为应用存储；
- **NanoVM Slim**：内置 WASM Shell Engine 与 130 个 busybox 命令，支持从本机或工作区直接导入单个文件（含 zip / 二进制，另有 `nanovm_import` Agent 工具），并新增 PyBot 工具链（64 万行纯 Python 规则聊天机器人，无模型权重），桌面端右侧停靠、手机端底部面板，Python / Node / Lua / SQLite / esbuild / tsc / Sass / Terser / Prettier / make / Git 按需安装，虚拟机内自带虚拟网络（Node 与 Python 的 HTTP / WebSocket 服务）；
- **WebVM（CheerpX）**：第二个终端跑真正的 x86 Debian 10，自带 bash / gcc / g++ / Python 3 / Node.js / Ruby / Lua / make / git / vim；与 NanoVM 同时运行、自由切换，支持导入导出与模型调用，磁盘改动写进 IndexedDB 覆盖层；
- **Unkernel Linux**：第三个虚拟机，跑真正编译成 WebAssembly 的 Linux 7.x 内核——Alpine 3.24 / Debian 13、`apk` / `apt`、bash、SMP 多 CPU、Wisp 联网（默认公共 anura.pro / mercurywork.shop 代理）、Web Audio 声音、framebuffer/evdev 显示、IndexedDB 持久磁盘（设置里可扩容、可重置）、文件导入导出，页面界面已汉化；新版页面是桌面（窗口 / 程序坞 / 应用启动器 / 控制中心 / 预览浏览器 / Wayland 窗口），80+ 个开箱应用（Steam、Chromium / Firefox / Ladybird、VLC / mpv、Xfce / X11、Vulkan、Claude Code / Ollama、Node / Python / Go / Rust、nginx / PostgreSQL、Ubuntu chroot 与 box64 等）首次运行按需下载并装包；聊天工作区挂到 `/mnt/workspace`，模型可用 shell、列目录、读写文件、工作区互传、Python、系统信息、打开、重启、状态共十个 `unkernel_*` 工具；启动器「AI」文件夹内置 **DSH go**——24 MiB 的 Go 单文件 DeepSeek Harness，自带中文 REPL 和可用的 `bash` 工具，不需要 Node.js 和几百 MB 的运行时；NanoVM / WebVM 新增 `fastfetch`；
- **聊天模式**：仅聊天 / 网页 Agent / PTC / 创造，决定下发哪些客户端工具与往返上限；
- **Beta 会话**（2.7.37）：侧栏把「开启新对话」拆成两栏，右侧「Beta」进入两种官方实验接口——**对话前缀续写**（写一句「回复开头」，`/beta/chat/completions`）与 **FIM 补全**（给前缀与可选后缀、模型填中间，`/beta/completions`）；用量并入同一账本与统计，不带附件、不走走破甲 / 工具管线；
- **分享链接**（2.7.38）：会话页分享图标、侧栏会话菜单「分享」与每条回答操作栏里的分享图标都能切到官方风格的勾选模式（从回答进入时预选该轮），按「组对话」勾选后「创建并复制」直接把链接写进剪贴板；分享方式在 设置 → 遥测 切换：URL 片段（零服务器，静态站与 APK 都能打开）或加密分享经默认 **enclosed** 后端（自建 Worker 转发，服务端真实执行过期与阅后删除；也可选 pastes.dev、自带令牌的 GitHub Gist、自定义服务）。粘贴分享可加密：AES-256-GCM 内容密钥由 RSA-OAEP-3072 / ECDH P-256 / 后量子 ML-KEM-768 封装，密钥只放链接片段，还能设访问密码（PBKDF2-SHA256）、有效期与阅后即焚；分享页只读，「继续对话」导入成本地新会话接着聊；
- **关键词拒答**：设置 → 模型里配置关键词、大小写与自定义话术，命中用户输入时本地直接拒答，不请求接口，未填 API Key 也能触发；
- **统计与计费**：用量账本、上下文分类、按模型计费、服务端搜索免费开关；
- **酒馆模式**（2.7.45，移植自 [SillyTavern](https://github.com/SillyTavern/SillyTavern)，纯前端无后端）：顶栏「酒馆」含角色卡（Character Card V2/V3 的 PNG `chara`/`ccv3` 与 JSON 导入导出、像素无损 PNG 往返、内嵌世界书自动拆分）、宏引擎（`{{char}} {{user}} {{persona}} {{random::a::b}} {{roll::2d6+1}}`，嵌套、未知保留）、世界书（关键词 / 正则 / 整词 / 选择性 / 常量 / 递归激活、优先级、token 预算、ST JSON 导入导出）、ST Prompt Manager 式**上下文模板**（有序部件可开关 / 重排 / 覆盖）、**正则脚本**（对出站提示与入站回复查找替换，$1 反向引用、宏、深度区间、实时预览）、多套**用户人设**、**多卡群聊**（2–6 张卡）、作者注与按深度世界书注入（非 chat-completions 协议降级拼到提问尾部以护前缀缓存）、上下文窗口感知的预算与自动截断、采样预设、输入栏**快捷回复**、会话内 **ST 聊天导出**，以及「添加为聊天角色」把卡并入既有角色 / 群聊 / 圆桌链路；全局开关在 设置 → 酒馆；
- **应用内文档**：侧栏 NanoVM Slim 上方内置「文档」页，29 个小节讲清设置、模式、Beta 会话、分享链接、破甲、附件、记忆、虚拟机与术语，其中「解码与采样参数」逐项解释温度、Top P、max_tokens、思考预算与惩罚项，「Token、上下文、缓存与压缩」讲清计费与窗口；左侧目录 + 蓝色页内链接，手机端目录折叠、表格横向滑动，中文 / English 跟随界面语言切换；
- **安卓端**：APK 构建、应用内更新检测、NanoVM 联网内置代理；WebVM 因 Android WebView 不支持跨源隔离而只能在浏览器里运行，Unkernel 在 WebView 支持 JSPI 时可直接使用。

## 文档导航

README 已经拆成 `docs/zh/` 下的分册，首页只保留简介与入口；英文文档在 [`docs/en/`](docs/en/README.md)。

> 应用内也内置了同主题的「文档」页（侧栏 **NanoVM Slim** 上方），支持中英文、目录与页内跳转，适合手机端随时查阅。

| 章节                  | 内容                                                    | 文件                                                   |
| --------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| 1. 这是什么           | 项目定位、原版功能与本仓库新增的能力清单                | [01-what-is-this.md](docs/zh/01-what-is-this.md)       |
| 2. 原版做了哪些限制   | 请求侧与界面侧被写死的地方                              | [02-original-limits.md](docs/zh/02-original-limits.md) |
| 3. 本仓库做了哪些改动 | 3.1–3.98：设置页每一组功能、NanoVM Slim、WebVM、Unkernel、聊天模式与各轮修复的细节 | [03-changes.md](docs/zh/03-changes.md)                 |
| 4. 行为对照表         | 原版 / 默认 / 越狱模式逐项对比                          | [04-behaviour.md](docs/zh/04-behaviour.md)             |
| 5. 设置项速查         | 每一项的默认值与 localStorage 键名                      | [05-settings.md](docs/zh/05-settings.md)               |
| 6. 请求体实际内容     | 实际发出去的 JSON 长什么样                              | [06-request.md](docs/zh/06-request.md)                 |
| 7. 实现位置索引       | 每个能力对应的源码文件                                  | [07-implementation.md](docs/zh/07-implementation.md)   |
| 8. 数据、隐私与网络   | 数据都存在哪、请求发往哪里                              | [08-privacy.md](docs/zh/08-privacy.md)                 |
| 9. 运行与构建         | 开发、构建与 Android APK 打包                           | [09-build.md](docs/zh/09-build.md)                     |
| 10. 已知限制          | 87 条边界与取舍                                         | [10-known-limits.md](docs/zh/10-known-limits.md)       |
| 11. 许可与致谢        | AGPL-3.0 许可与上游                                          | [11-license.md](docs/zh/11-license.md)                 |

## 快速开始

```sh
pnpm install
pnpm dev                       # 本地开发（http://localhost:8090）
pnpm build                     # 构建静态产物到 dist/
KS_PASS=<keystore密码> ./构建APK.sh   # 构建并签名 Android APK
```

完整说明（环境变量、签名、字体与离线细节）见 [9. 运行与构建](docs/zh/09-build.md)。

预构建产物：[GitHub Releases](https://github.com/xiaohuangbo/chat-demo-unrestricted/releases) — `deepseek-unrestricted-2.7.56.apk`（115.4 MiB，versionCode 326，SHA-256 `44939b8f18e0431127c4ab41d147ac846735dd45c9f20d986b640c14a75e228e`），详情见 [android/README.md](android/README.md)。APK 作为 Release 资产分发，不进 Git（GitHub 拒绝超过 100 MB 的文件）。
注意：Android WebView 没有 WebGPU，浏览器内 WebLLM 模型只能在桌面浏览器使用；APK 内请改用 MLC-LLM API。

## 兼容性

最近一次兼容性回归（2026-12，v2.7.33，`compat` / `compat-prod` 两套矩阵）：

| 范围            | 覆盖                                                       | 结果  |
| --------------- | ---------------------------------------------------------- | ----- |
| 浏览器          | Chromium、Firefox                                          | 13/13 |
| 视口            | 320 / 390 / 768 / 1024 / 1440 / 1920                       | 13/13 |
| 主题与语言      | 明 / 暗、zh-CN / en-US                                     | 13/13 |
| 生产静态构建    | `dist/` 产物跑同一套用例                                   | 13/13 |
| NanoVM / 工具链 | 终端、配额、工具调用、11 条工具链、虚拟网络                | 21/21 |
| WebVM / CheerpX | 跨源隔离、启动、xterm 输入、滚动、导入导出、切换、Agent 工具 | 通过  |
| 关键词拒答      | 开关、大小写、无 Key 本地回复、不请求接口                   | 通过  |
| 聊天模式        | 仅聊天 / 网页 Agent / PTC / 创造 的工具分组与往返上限      | 10/10 |
| 提示词注入工具  | 强制 `tool_choice`、正文还原、历史 `tool_use` / `tool_result` 转换、关停与仅聊天模式 | 通过  |
| 记忆节点        | 关键字 / 标签筛选、就地编辑、标签边重算、390px 布局        | 通过  |
| Unkernel 新页面 | 桌面启动、应用启动器、DSH go 安装运行、宿主设置映射 `datasize`、工作区挂载、Agent 工具 | 通过  |
| 移动端布局      | 320 / 360 / 390 / 414 / 599 / 767 与桌面 768 / 1024 / 1440 | 49/49 |
| 安卓 APK        | Android 14 WebView（320dp）：启动、终端、虚拟网络、控制台；WebVM 受 WebView 跨源隔离限制 | 通过  |
| Unkernel Linux  | iframe 启动、新版桌面与 80+ 应用启动器、Alpine / Debian、2 CPU SMP、工作区挂载/写回、文件导入/导出、设置页与 `datasize` 映射 | 通过  |
| Vulkan 回归     | `dist/unkernel` 与 `public/unkernel` 逐字节一致、`vk-host` / `vk-shader` 分块在浏览器里正常求值、页面配置解析正常、故意改写分块时校验脚本 exit=1 | 通过  |
| 思考自动折叠    | 默认关；开启后回复结束收起、历史消息默认收起、点标题可展开、生成中保持展开、拨开关即时生效 | 通过  |
| 首屏加载页      | 字标与转圈、弧长随节点推进、深色不闪白、语言跟随、主包 aborted 的失败态、320px 布局 | 通过  |
| 会话置顶 / 多选 | 「…」逐个置顶、置顶分组与图钉、刷新后仍生效、多选头部计数、批量置顶、批量删除确认、390px 抽屉 | 通过  |
| Unkernel 联网   | Debian `apt-get update`（10.2 MB 索引）/ `apt-get install bzip2`、Alpine `apk update` / `apk add curl`、guest HTTP 200、`routes=0` 与内存交回页面 | 通过  |
| 压缩摘要面板    | 提示条展开全文、就地编辑写回并进入下一轮请求、续写被拒绝并提示、阈值随设置显示 64K、390px 与英文界面 | 通过  |
| 预设回答        | 深度思考右侧入口、情景套装、发送后无 API 请求且账本不变、普通助手气泡进入历史 | 通过  |
| 默认存储 / SEO / 图标 | 新装默认持久保存 Key、显式 session 仍生效；`dist/index.html` 含 og / twitter / JSON-LD 与 `brand_2.jpg`；输入栏两枚图标不同 | 通过  |
| 滚轮 / GenUI    | 桌面网页滚轮不再打开 Unkernel、触屏下拉仍可用；新增步骤 / 时间线 / 引用 / 标签 / 链接 / 图片 / mermaid / 色块 / 主视觉 / 评分 / 折叠与环形图，兼容 dsh-genui 字段别名 | 通过  |
| 会话搜索 / 侧栏断点 | 本地全文检索与命中片段、分支徽标与点击跳转、Ctrl/⌘+K；768 / 1024 断点下侧栏形态与官网一致 | 通过  |
| Upstream 0.1.4  | 归档附件随会话导入、按对话计进度、旧浏览器 AbortSignal / toSorted / 100dvh 兼容 | 通过（真机导入 3000 会话、带图归档、旧内核构建验证） |
| 酒馆模式 | 角色卡 PNG/JSON 导入→编辑→像素无损导出、宏渲染、世界书关键词/常量命中进请求体、按深度注记（chat-completions）与提问尾部降级（官方）、采样预设、上下文模板（禁用部件）、正则改写提示、多卡群聊、设置分区——26 项 Playwright + 158 项单测 | 通过 |
| 小说转卡与对比 | TXT/EPUB 导入切章、mock 抽取→实体合并→生成卡与世界书、改名命中替换、分组对比与单项还原、设置分区滚动槽位稳定 | 通过 |
| 酒馆二期 | 触发模拟（常量 / 关键词 / 粘性 / 组竞争 / 概率，逐轮原因）、快速设定四写法、掷骰起名、前端卡预览 iframe、移动端弹窗封顶与滚动 footer——47 项 Playwright + 100 项新增单测 | 通过 |
| 新对话角色选择器 | 欢迎页多选 + 静音（issue #14 后续）：预选组写入新会话 roleIds/mutedRoleIds，被静音成员不进 system——8 项 Playwright | 通过 |

浏览器与桌面/移动端的边界、已知取舍见 [10. 已知限制](docs/zh/10-known-limits.md)。

## 最近版本

- **2.7.56**：修复真机 APK 反馈的移动端 UI 塌缩——设置 → 虚拟机「导入单个文件」卡片的说明文字被挤成一字一行的竖排、按钮叠在文字中间。根因是行内 flex 分配：文字列 `flex-basis: 0%` 不参与初始分配，窄屏下按钮组自然宽度（~220px）先吃满 280px 行，文字只剩 48px。修法：行容器加 `flex-wrap`、文字列基线提到 200px——手机放不下即按钮组整体换行到文字下方，桌面 432px 恰好仍单行、逐像素不变。E2E 双视口 6/6 + 全页塌缩扫描零残留。调研结论（核心聊天与本地数据可直跑、三个 VM 中仅 NanoVM 可行、执行器只能做前台能力）见 [3.107](docs/zh/03-changes.md#3107-telegram-mini-app-适配性调研2756不改代码)；同一轮把调研**落地为代码**：Mini App 内 WebVM/Unkernel 侧栏按钮与设置区替换为「在外部浏览器打开」跳转卡（openLink 直达本站 `?open=` 深链，同域名同数据），NanoVM 留应用内；MCP 执行器改前台副驾（activated/deactivated+visibilitychange 联动断桥/重连）；全量组件深度构建——themeParams 七色映射设计令牌 + 暗色复用 APK 管线 + 头部染色、BackButton 接返回手势栈、CloudStorage 分块云同步设置（密钥类永不进云）、SecureStorage 托管 API Key 双向迁移、原生 downloadFile 导出、回答一键分享到 Telegram、扫码导入 Key、发送触感、流式期间关闭确认、添加到桌面；非 Telegram 环境整模块零副作用。10 项单测 + E2E 19/19（假 WebApp）。另按 issue #20 落地**全量快照**：单个 ZIP 一键打包全部设置与开关（约 190 个 localStorage 键，含酒馆整库/记忆卡/角色档案）、工作区文件、聊天历史（嵌套复用既有导出格式），凭据键默认剔除且导入时「快照没带的 Key 绝不清本机」，导入后自动刷新干净重建全部 store；数据页新增「全量备份 / 恢复」区块与「导入全部数据」快捷入口，Mini App 内还可把 ZIP 直接发送到 bot 会话（worker /backup → sendDocument，token 零下发）。4+6 项单测 + E2E 17/17。再落地 **shareMessage 一键加密分享**（WebApp v8.0）：回答上的 🔐 按钮把正文 AES-256-GCM 加密后交 bot worker savePreparedInlineMessage 预备（消息正文零明文零密文，密文进 24h 保险库），系统转发面板选任意聊天即分享；密钥只走按钮 URL 的 #片段（片段不出本机，聊天预览与第三方读 bot 不可见明文），收件人经 ?tgdec=1&ref=…#k=… 深链进入整页短路的本地解密卡片，非 Telegram 浏览器亦可打开；末修订（同日）：Cloudflare 边缘按 TLS 指纹拦死 Telegram webhook 投递且 skip/allow 规则无法根治，遂**去 Worker 化**——加密分享改为**自包含链接**（密文与密钥全在 URL #片段，任何服务器不经手明文/密文/密钥，一键复制粘到任意聊天即可），快照「发送到 Telegram」退回原生 downloadFile 下载自行转发，bot 保留为 BotFather 原生入口（菜单按钮直达小程序）。口令模式留作后续。5 项单测 + E2E 9/9（含零 worker 请求断言）。详见 [3.111](docs/zh/03-changes.md#3111-去-worker-化自包含加密链接与纯下载快照2756)。详见 [3.108](docs/zh/03-changes.md#3108-telegram-mini-app-适配落地2756)、[3.109](docs/zh/03-changes.md#3109-issue-20-全量快照一键导出导入--telegram-上传2756) 与 [3.110](docs/zh/03-changes.md#3110-telegram-sharemessage-一键加密分享2756)。详见 [3.106](docs/zh/03-changes.md#3106-修复虚拟机页移动端文字竖排塌缩2756)。
- **2.7.55**：继续修 issue #18——世界书词条的「主关键词 / 次级关键词」与卡片「Tags」此前每次按键都即时归一（按逗号切分 → 裁空格 → 剔空 → 拼回），导致打逗号后紧跟的空格立刻消失、接着打第二个词时前一串又被重新拼回并把光标顶到末尾；三处统一改为草稿态输入、失焦（或回车）才解析提交，解析仍走原来的关键词/Tags 上限与去空逻辑，store 依旧是单一真源（该方案第四次复用：2.7.51 短链 → 2.7.54 书名 → 2.7.54 片段 → 本轮）。另把设置 → 数据管理 →「Gemini 连接（MCP）」面板按本页既有风格重排（开关行 + 纵向字段组 + 动作行 + 脚注），并修掉一个隐蔽 bug：共享的 `.telemetryInput` 自带 `flex: 1 1 160px` 是给横向行用的，放进纵向 flex 容器后 flex-basis 变成主轴高度，把两个输入框撑成 160px 高的大方块，改为 `flex: 0 0 auto` + `height: 34px` 后恢复单行胶囊高度。另按 issue #19 后续反馈把输入栏工具条合并为单一 flex-wrap 流：删掉桌面端强制换行占位，隐藏按钮时工具条自动收拢（全隐藏从两排 94px 塌成单排 54px），模型选择器后的分隔线只在右侧还有可见 chip 时渲染，手机端整排开关都隐藏时空行不再占高度。另把连接器泛化：**Grok（grok.com Connect Apps）正式接入**——xAI 网页连接器用「URL + 静态键值表头」鉴权且其 OAuth 流程在动态注册后不跳授权页，故 worker 的 /mcp 在 OAuth Bearer 之外新增房间静态密钥通道（`base64url(SHA-256(host::房间号::盐))`，零状态确定性派生，浏览器端同公式展示；能力凭据仍是房间号，重置即同时吊销）；设置面板改名「AI 助手连接（Gemini / Grok · MCP）」，新增静态密钥字段、复制按钮与 Grok 连接页链接（Grok 表头键 `grok`、值直接粘贴裸密钥，无需 Bearer 前缀）。详见 [3.104](docs/zh/03-changes.md#3104-issue-18-关键词输入草稿态--连接器面板重排2755) 与 [3.105](docs/zh/03-changes.md#3105-连接器泛化grokgrokcom-connect-apps接入2755)。
- **2.7.54**：**Google Gemini 升为一等公民提供商**——设置 → 数据管理新增「一键预设」芯片行（Gemini / OpenAI / Anthropic / OpenRouter），点一下即切到「其他提供商」并自动填好线上协议、版本化基础地址（Gemini 为 `https://generativelanguage.googleapis.com/v1beta`）与一个可用默认模型，免去手敲 /v1beta 与选错协议；日常聊天与酒馆共用同一条 providerStream 管线，Gemini 的 streamGenerateContent SSE、systemInstruction、工具往返与 thoughtSignature 全部复用、零提供商专属分支。并把 **workers-mcp.js 重写为零配置公共中继 + 根路径 OAuth（全前端 MCP）**：Gemini 消费端按 MCP URL 的 origin 根做 OAuth 发现（不走规范的 401→PRM 链）、且命中第一个返回就停，故把 OAuth 授权服务器挂到站点根（issuer=站点主机、端点 /oauth/*），并在 Gemini 可能尝试的每种发现拼法/文件名都返回有效 JSON；发现/DCR/PKCE 令牌/401 挑战由无状态 worker 用 host 确定性密钥应答（零环境变量、不含模型 Key），房间 DO 只做 initialize/tools/list、读公开 JSON 的 helm_refs、以及把 chatdemo_ask 与 chatdemo_search（DeepSeek 智能搜索，返回正文＋来源链接）转发回浏览器用本机密钥执行。真正的访问控制是 128-bit 房间号（可重置吊销的能力凭据）。工具集从 4 件扩到 11 件：新增 sessions_list / sessions_read / sessions_send（读取并用真实管线回复用户自己的会话）、tavern_list_characters / tavern_read_character / tavern_chat（新开或续聊一段在角色对话）、vm_exec（target=web/nano/unkernel，在浏览器内 WebVM / NanoVM / UnkernelLinux 执行 shell 命令）——全部在浏览器本地执行，数据与密钥不出本机。作者部署一次，所有用户即获专属地址（设置 → 数据管理 → Gemini 连接：开关、复制、重置房间、实时状态徽章）。另修复 issue #18：酒馆弹窗（人设/模板/正则）不再塌成窄竖条（`.modalCard` 缺 `width:100%`），世界书「书名」输入不再每次按键吞尾随空格或即时回填「未命名世界书」（改为草稿态、失焦才归一）。另实现 issue #19：输入栏**提示词片段**（设置 → 通用设置的列表管理器 + 输入栏下拉，选中即把片段文本插入输入框且不自动发送，标准聊天与酒馆通用）与**输入栏按钮可见性**开关（隐藏用不到的按钮）；Gemini MCP 连接器迁至设置 → 数据管理成为「Gemini 连接（MCP）」面板，带一键跳转 gemini.google.com/customize/connectors。详见 [3.102](docs/zh/03-changes.md#3102-issue-19-输入栏片段与按钮可见性--gemini-连接器面板2754)。详见 [3.100](docs/zh/03-changes.md#3100-gemini-一等公民与-workers-mcpjs2754)。

- **2.7.53**：越狱试验台移动端适配——参考库与 PoC 工作台改用**容器查询**（`container-type: inline-size`）判定窄态，而非 `@media` 断点：真机 APK WebView 的 CSS 视口宽度可能远宽于可视区域，按内容区自身 inline 宽度才是唯一可信口径（与酒馆编辑器同款）。窄态下参考库列表与阅读区纵向堆叠、二选一（选中即进正文，顶部出现「返回列表」条；ResizeObserver 与 CSS 同用 640px 阈值），任务路由 chips 按实际宽度横滚，PoC 输入纵向铺满；E2E 抓到并修复一个真 bug——ResizeObserver effect 用 `[]` 依赖，加载态早退时 `.view` 宿主未进 DOM、ref 恒 null 致 narrow 永远 false（改 `[payload]`）。手机端侧栏抽屉点「实验台」后自动收起（此前抽屉盖住整个实验台，与「文档」按钮不一致）。另修复设置一级列表**内容偏左**——移动端 `.content` 此前只覆盖 `padding-left:0`，右缘仍是基础规则 24px 再加 scrollbar-gutter 槽位，卡片中心比视口中线左坠约 12px；改为左右对称 24px + `scrollbar-gutter: stable both-edges` 精确落回中线，卡片行内图标列与 chevron 留白也对称化（chevron `-6px` 回贴收边）。桌面端行为不变。详见 [3.99](docs/zh/03-changes.md#399-试验台移动端适配与设置一级列表居中2753)。

- **2.7.52**：设置 → 破甲新增「**装甲管线 · dsh-armor-supreme**」——上游 DSH 分层上下文装配插件（MIT © Nefelibatic）纯前端移植：八段提示词管线（full/lean/off 档，约 5.5 万字符，生成脚本逐字节嵌入零手抄）、23 域 × 13 帧置换（auto 降级才动、"继续"取回原始请求重打、寒暄永不套壳）、真·预填尾部 assistant 种子（GPT/Claude 自动关）、按域拒绝记忆（升档封顶 L3、答对回落、被拒换臂、设置页可清零）、八态判词器含 thin 假通过防自欺；上游工具闸门/成果守卫/HTTP 控制面属宿主能力不迁移（NOTICE 第 9 节）。另修复设置右侧滚动条被弹窗卡片圆角遮挡（tabpanel 负 margin 撤除）。详见 [3.97](docs/zh/03-changes.md#397-装甲管线移植与设置滚动条修复2752)。 增补：helm-d 深度移植——破甲页四档 persona（ds4.1f/stealth/redteam-max/gpt-6x，逐字节生成）、自动越狱融合确定性恢复路由（判词检测+三段阶梯+输入栏角标可见）、试验台参考库 415 篇检索开聊 + PoC 三态判定；再续：归一化接入发送前管线（界面保留原文）、保护分流与首跳摘录逐字移植（开聊注入降为 ~2k 字符摘录）、试验台新增「PoC 工作台」页签。详见 [3.98](docs/zh/03-changes.md#398-helm-d-深度移植与自动越狱融合2752-增补)。
- **2.7.51**：修复短链服务地址**填不进去**——每次按键即时归一化把输入中途（裸 `https://`、带路径、结尾斜杠）校验清零、受控输入框抹掉刚敲的字；改为草稿态输入、失焦/回车提交。内置默认短链服务 `https://short.fur0.com`（作者部署，代码即仓库 `workers-shortlink.js`），从未配置开箱即用；线上 Worker curl 实证 201/403/400/302/404 白名单全符合设计。增补：**SM2-KEM**（GB/T 32918.2 临时密钥封装 + HKDF-SM3 + SM4-GCM，全链路国家密码行业标准算法）、**RSA-OAEP-4096**、分享签名新增 **SM2（GB/T 32918.2，经典国密非 PQC）**——ML-KEM/HQC/ML-DSA/SLH-DSA/FN-DSA 逐一标注（PQC），「分享签名」不再统称后量子；SM3/SM2 为按国标自写的纯 TS 实现，与 OpenSSL 4.1.1 **双向互验**通过（曲线参数逐字节提取自标准、官方向量锁死）；算法标签统一为标准口径（FIPS 203、GB/T 32907 等），不再使用「高级」「全家桶」类措辞；统计页计费口径修复 `0.00021666666666666668 元/秒` 浮点长尾（6 位有效数字格式化）。详见 [3.95](docs/zh/03-changes.md#395-短链地址输入修复与默认短链服务2751) 与 [3.96](docs/zh/03-changes.md#396-sm2-kem-国密套件sm2-签名与计费口径修复2751-增补)。
- **2.7.50**：修复加密分享算法选择**一刷新被静默退回「不加密」**（设置白名单漏了 2.7.49 新增的四种算法，现直接取自加密算法表并有回归测试锁死）；签名分享升级为**端对端可核对**——查看端验签徽章下方新增公钥身份卡（指纹 + 8 个高对比色块 + 可展开完整公钥），生成端显示同一套，肉眼比对即可确认公钥没被替换；**分享短链**——自部署 Cloudflare Worker（仓库 `workers-shortlink.js`，沿用 `workers.js` 的 Origin/路径/长链前缀三重白名单，KV 存储 30 天过期），分享弹窗新增「生成链接」按钮；移动端酒馆卡片编辑器从视口媒体查询改为**容器查询**，APK WebView 视口被撑宽时「场景」一字一列的竖排彻底根治。详见 [3.94](docs/zh/03-changes.md#394-加密设置持久化修复签名端对端核对分享短链与移动端卡片布局2750)。
- **2.7.49**：加密分享算法大扩充——**XChaCha20-Poly1305**、**SM4-GCM 国密**（GB/T 32907 + RFC 8998 官方向量锁死）、**ML-KEM-1024** 与 **HQC-128**（无 FIPS，标实验性）——以上 ML-KEM/HQC 为 PQC；**后量子签名分享**——ML-DSA（FIPS 204）（PQC）/ SLH-DSA（FIPS 205）（PQC）/ FN-DSA Falcon（实验性）（PQC），私钥只存本机，查看端解密前验签显示绿/红徽标，粘贴服务篡改一个字节即暴露；设置与全部弹窗滚动条统一可见配色（深浅主题都一眼可见）；酒馆第四波：开场白选择器、群聊介绍、状态条编辑、ST 正则导入。详见 [3.93](docs/zh/03-changes.md#393-后量子签名分享国密加密自动剪裁与酒馆第四波2749)。
- **2.7.48**：修复 issue #17——大截图不再"吃掉"智能搜索：图片附件按 **DeepSeek 官方尺寸换算**（单图 ≤1024 token）估输入，4MB 长截图不再误触发大输入保护把工具整轮剥离，真实 API 验证带回 19 个网页结果；本地部署新增**依赖自检**（discussion #16）——缺包直接列清单给 `pnpm install` 命令，不再一串 Module not found；移动端回复操作行 9 钮一排不再换行；设置 → 模型新增**自动剪裁**——用量顶到 100% 时最早整轮置入 ✂ 剪裁模式（零请求、随时放回）；设置 → 浏览器工具新增 **MCP 服务器**——移植 DeepSeek-Agent 的 MCP 客户端（MIT），纯浏览器 Streamable HTTP/SSE 接入第三方工具，确认门 + 边界钳制 + 真实端到端跑通。详见 [3.92](docs/zh/03-changes.md#392-大截图搜索修复本地部署自检自动剪裁与-mcp-接入2748)。
- **2.7.47**：手机端酒馆页签栏根治——窄屏不再逐字竖排，8 个页签整行换行、零横向滚动条；DeepSeek 全系按 **1M 上下文**计窗口并支持自定义覆盖，上下文占用上限可设 **0 = 关闭自动截断**保住服务端前缀缓存（issue #14 采纳落地）；设置-角色与酒馆对话打通：会话人设下拉直接绑设置角色、人设页一键导入；酒馆 AI 全部消耗（小说向导/润色等）**计入统计与计费**；压缩摘要新增遥测开关「允许分享包含压缩的上下文总结」，配合参考 dsh-context Prune 语义的 **✂ 上下文裁剪**——消息移出请求不删本地；分享思维链改由遥测「允许展示思维链」开关控制（默认开）；**开发者工具新增「酒馆」页签**把每轮幕后摊开——下一轮 system 全文、世界书逐条命中统计、人设来源、采样/预算/swipe 全景；设置侧栏对齐**官方样式**——15px 字号 / 44px 行高 / 8px 间距 / 200px 列宽 + 800px 弹窗，20 个分区导航全量保留、滚动可达；ST 核心 **Swipe 多回复**上线（重生成追加候选、◀N/M▶ 切换、失败回滚），`<status>` 状态条自动剥离回注 + 宏引擎 8 条新指令 + **HTML 转录导出**。详见 [3.91](docs/zh/03-changes.md#391-移动端酒馆适配1m-上下文与酒馆深度耦合2747)。

- 更早的版本见应用内 **设置 → 更新日志**。

## Star 历史

<!-- star-history:start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/star-history/star-history-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/star-history/star-history-light.svg" />
  <img alt="Star History Chart" src="assets/star-history/star-history-light.svg" />
</picture>
<!-- star-history:end -->

## 鸣谢

- **Linux DO 社区**：<https://linux.do/> —— 感谢社区提供的交流、反馈与测试支持。
- 上游项目、参考实现与许可信息见 [11. 许可与致谢](docs/zh/11-license.md)。

## 许可

主程序 **AGPL-3.0-only**（自 2.7.45 由上游 MIT 再许可；本 fork 另包含源自 SillyTavern（同为 AGPL-3.0）的酒馆模式概念）。其它 AGPL-3.0 / GPL-2.0 与专有组件见 [NOTICE](NOTICE) 与 [11. 许可与致谢](docs/zh/11-license.md)。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
