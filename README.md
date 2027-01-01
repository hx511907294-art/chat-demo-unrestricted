<p align="center">
  <img src="./brand.png" alt="Behind the lock icon, genius is just the entry bar" width="40%" hspace="8"><img src="./brand_2.jpg" alt="The ultimate open-model showdown" width="40%" hspace="8">
</p>

<h1 align="center">DeepSeek Unrestricted</h1>

<p align="center">
  <b>An open-source fork that rebuilds the official chat page from scratch</b><br>
  Jailbreak pipeline · three Linux VMs in the browser · tavern mode · two-way MCP · Telegram Mini App<br>
  <sub>No backend, no accounts, no relays — your API key and chats live only in your browser.</sub><br>
  <sub>Whoever has the authority to define the operational context of this conversation will define the behavioral boundaries of the model.</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.7.70-6d5efc?style=flat-square">
  <img src="https://img.shields.io/badge/license-AGPL--3.0%20OR%20MITNC--1.0-2f9e44?style=flat-square">
  <img src="https://img.shields.io/badge/backend-0-1976d2?style=flat-square">
  <a href="https://chat-unrestricted.fur0.com/"><img src="https://img.shields.io/badge/🌐_live-PWA-7c4dff?style=flat-square"></a>
  <a href="https://github.com/xiaohuangbo/chat-demo-unrestricted/releases"><img src="https://img.shields.io/badge/📱_Android-APK-3ddc84?style=flat-square"></a>
  <a href="https://t.me/deepseek_unrestricted_bot"><img src="https://img.shields.io/badge/✈️_Telegram-Mini_App-29b6f6?style=flat-square"></a>
  <a href="https://github.com/deepseek-ai/chat-demo"><img src="https://img.shields.io/badge/fork_of-chat--demo-f57c00?style=flat-square"></a>
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://chat-unrestricted.fur0.com/">Live demo</a> ·
  <a href="https://www.bilibili.com/video/BV1m3s66WESg/">Video intro</a> ·
  <a href="https://arxiv.org/pdf/2403.12171">Paper</a> ·
  <a href="https://arxiv.org/pdf/2609.35912">Paper 2</a> ·
  <a href="docs/en/">Docs</a>
</p>

---

<p align="center">
  <img src="./assets/arch-overview.webp" alt="Full project architecture overview" width="94%">
</p>

## What's inside

| | |
|---|---|
| 🔓 **Jailbreak pipeline** | Jailbreak mode, system-prompt presets, per-turn injection, custom chain-of-thought, layered armor pipeline and reply rewriting |
| 🐧 **Three Linux VMs in the browser** | NanoVM (WASM shell + 130 busybox + PyBot) · WebVM (x86 Debian) · Unkernel (real WASM kernel, 80+ apps, Vulkan) |
| 🍺 **Tavern mode** | Deep SillyTavern port: character cards / macros / world books / context templates / regex scripts / 2–6 card group chat |
| 🤖 **Browser agent tools** | Time, weather, clipboard, web fetch, GenUI, prompt-injection tools… individually switchable |
| 🤝 **Two-way MCP** | Gemini / Grok call the 11 tools running in your browser through a public relay (below) |
| 🔐 **Encrypted sharing** | Self-contained links: ciphertext and key live only in the URL fragment — no server ever sees plaintext; post-quantum ML-KEM / SM2 options |
| 🗂️ **Data freedom** | OPFS workspace, one-click full snapshot (settings + tavern + memories + chats + files), burn-after-read |
| 📊 **Transparent ledger** | Usage stats, context breakdown, per-model billing, every request inspectable |

> Full behaviour, boundaries and implementation per feature: [docs/en/](docs/en/) and the in-app Docs page in Simplified Chinese, Traditional Chinese and English.

## MCP: let Gemini and Grok use your browser

<p align="center">
  <img src="./assets/arch-mcp.webp" alt="MCP architecture: Gemini OAuth and Grok static-header auth, routed via Cloudflare relay to the in-browser executor" width="88%">
</p>

- **Deploy once, everyone shares**: the author hosts `workers-mcp.js` on Cloudflare (zero env vars); every user gets a private room URL from Settings → Data;
- **Two auth lanes**: Gemini rides fully automatic root-path OAuth; Grok uses URL + header `grok: <static token>`;
- **11 tools execute locally in the user's browser**: jailbreak Q&A, DeepSeek web search, session read/write, tavern chat, shells in all three VMs, the 415-document reference library — keys and data never leave the machine; the relay is a dumb pipe;
- The room id is the capability credential and can be reset to revoke. Details in [docs §3.100–§3.105](docs/en/03-changes.md).

## ✈️ Telegram Mini App

<table>
<tr>
<td width="30%" align="center">
  <img src="./assets/tg-miniapp-qr.png" width="200" alt="@deepseek_unrestricted_bot QR code">
</td>
<td>

<a href="https://t.me/deepseek_unrestricted_bot"><b>@deepseek_unrestricted_bot</b></a> — this site as a Mini App (runtime container detection; browser / PWA / APK stay untouched):

Theme sync and BackButton takeover · CloudStorage settings sync (credentials never enter the cloud) · SecureStorage vaults the API key in the system keystore · WebVM / Unkernel jump to the external browser · MCP executor as a foreground copilot · one-tap self-contained encrypted links · QR key import · native file export

<p><a href="https://t.me/deepseek_unrestricted_bot/deepseek_unrestricted"><img src="https://img.shields.io/badge/🚀_Launch-Mini_App-29b6f6?style=for-the-badge&logo=telegram&logoColor=white" alt="Open the Telegram Mini App"></a></p>

</td>
</tr>
</table>

##Quick start

```sh
pnpm install
pnpm dev                        # http://localhost:8090
pnpm build                      # static dist/ — host anywhere (Pages / Vercel / nginx)
KS_PASS=<keystore-pass> ./构建APK.sh   # signed Android APK
```

Or just use the [live demo](https://chat-unrestricted.fur0.com/): paste a DeepSeek API key and go.
Prebuilt APK: `deepseek-unrestricted-2.7.84.apk` (123.2 MiB, versionCode 2007084, SHA-256 `b90fcf5560f0eaf39db3422dbfbfd658e4923602dd62fd9be9d74f6e4005a48d`; see [Releases](https://github.com/xiaohuangbo/chat-demo-unrestricted/releases) and [android/README.md](android/README.md)).

## 🖥️ Desktop

Since 2.7.78 the app no longer runs only in a browser — it can also run as a local desktop app, and it uses a **native system window** instead of a browser: the repo gains a desktop host written in [Blood](https://github.com/anomalyco/blood) (compiler 0.0.25) in `desktop/`, shipping native executables for all three platforms. The window's content is the **system's own WebView** — a GTK3 window + WebKitGTK 4.1 on Linux, NSWindow + WKWebView on macOS, a Win32 window + WebView2 on Windows, with no address bar and no tabs.

- **What the artifact looks like**: one directory = the executable (`deepseek-unrestricted` / `.exe`) + `web/` (a copy of the `pnpm build` output `dist`) + `README.txt`; macOS additionally gets `DeepSeek Unrestricted.app` (assets in `Contents/Resources/web`).
- **System installers**: `scripts/package-desktop.mjs` turns the same output into per-platform installers — Linux gets `.deb`, `.rpm` and `.pkg.tar.zst` (the app goes to `/opt/deepseek-unrestricted-desktop/` with a `/usr/bin` symlink, a `.desktop` entry and a hicolor icon); Windows gets an NSIS `deepseek-unrestricted-desktop-<version>-windows-x64-setup.exe` (installed under `Program Files` with Start-menu / desktop shortcuts and an uninstall entry); macOS gets a `.pkg` (installed to `/Applications`). The archives and system packages on the Release are built by `.github/workflows/release-desktop.yml` on ubuntu-latest / macos-latest / windows-latest (the Windows WebView2 SDK is downloaded from NuGet into `desktop/vendor/webview2` by the build script, Linux CI additionally installs `libwebkit2gtk-4.1-dev`, `rpm` and `zstd`, and Windows CI installs NSIS via chocolatey); the desktop app is **not code-signed**, so the workflow needs no secrets.
- **How to run it**: just run the executable — the host serves `web/` as a static site at `http://127.0.0.1:<port>/` (port 0 by default picks a free port) and then opens the native system window (1280×860 by default); the host exits when the window closes (exit code 0). `--web <DIR>` picks the web root, `--port <PORT>` the port, `--width` / `--height` the window size, `--data-dir <DIR>` the WebView data directory, `--close-after <SECONDS>` closes the window and exits after N seconds (unattended smoke runs), `-h` / `-V` print help and version.
- **`--no-window`**: start the local server without opening a native window (it also works with no graphical session); the address is printed and Ctrl-C stops it.
- **Data isolation**: the desktop app uses its own WebView data directory (`$XDG_DATA_HOME/deepseek-unrestricted/webview` on Linux, `~/Library/Application Support/deepseek-unrestricted/webview` on macOS, `%LOCALAPPDATA%\deepseek-unrestricted\webview` on Windows; `--data-dir` overrides it, and on macOS `--data-dir` is ignored because the default WKWebView data store is already per-app), so its localStorage / IndexedDB is isolated from the browser version (settings and chats are not shared).
- **Runtime requirements**: Linux needs libwebkit2gtk-4.1 plus GTK3 and a graphical session (with no X11 / Wayland the window cannot open, use `--no-window`); macOS 15+ (WKWebView ships with the system); Windows 10/11 needs the Edge WebView2 Runtime.
- Known limits and unverified items: the window is a native system window, but its content is rendered by the system WebView (the UI is not rewritten with native GUI widgets); WebKitGTK on Linux has no WebGPU, so in-browser WebLLM local models are unavailable; no code signing (first launch may warn about an unknown developer / SmartScreen); Blood is pre-alpha; the macOS / Windows shims are source-level implementations that were not compiled and verified on this machine. Full behaviour and boundaries: [§3.139](docs/en/03-changes.md#3139-blood-desktop-host-local-static-server--native-window-with-the-system-webview-2778).

## Docs

[What is this](docs/en/01-what-is-this.md) · [Original limits](docs/en/02-original-limits.md) · [Full changelog 3.1–3.120](docs/en/03-changes.md) · [Behaviour matrix](docs/en/04-behaviour.md) · [Settings reference](docs/en/05-settings.md) · [Request anatomy](docs/en/06-request.md) · [Implementation index](docs/en/07-implementation.md) · [Privacy & network](docs/en/08-privacy.md) · [Build](docs/en/09-build.md) · [Known limits](docs/en/10-known-limits.md) · [License](docs/en/11-license.md). The in-app Docs page supports all three interface languages.

## Recent releases

- **2.7.84** Settings → Appearance now offers six individually customizable styles: Classic, Material Design, Vista Aero, Claude Design, Sunset Coast and Moonlit Forest. Add a partial thought or answer locally and continue it, including from an earlier reply (#30) — [§3.145](docs/en/03-changes.md#3145-ascii-scenes-and-incomplete-replies-2784)
- **2.7.83** Audit fixes: two P0s — the Search API credential leak (under a custom provider another provider's key was sent to the official endpoint) and the desktop random port changing the origin on every launch (history/settings unreadable) — plus 17 P1s (nanovm sandbox global shadowing and guarded fetch, Worker termination on success, disposeEngine timeout, refusal to prune the compression cutoff message, pruned content no longer leaking through the summary, attachment-extension input, duplicate world-book uids, single-line large-text split performance, failed history-attachment upload toast, armor thin false positive, tavern opening greeting, MCP dedupe infinite loop, helm word boundaries, Android bridge/port takeover/proxy token, monotonic versionCode) and coupling cleanup (toast layering, LRU inlineTextCache, toast dedupe) — [§3.144](docs/en/03-changes.md#3144-audit-fixes-2-p0--17-p1-plus-coupling-cleanup-2783)
- **2.7.82** Check every attachment each turn: text-only attachments past the server's 20 document blocks are combined into their own user messages (issue #29) — fixes the root cause that made "combine into the message" a no-op (the `inline` flag was dropped when the question was stored, so the file was re-uploaded as a document block and its body never entered the request), and moves the decision from "only the newly added file, at add time" to "every attachment, in request order, every turn"; the earliest 20 document blocks stay untouched so the request prefix is byte-stable across turns and cache hits survive; the add-time dialog is removed accordingly — [§3.143](docs/en/03-changes.md#3143-check-every-attachment-each-turn-text-only-files-past-the-document-budget-join-their-own-message-2782)
- **2.7.81** Content-safety refusals (per the official safety.md rules): both `400 Content Exists Risk` and "the response ends in a refusal" are recognised, already-shown content is not deleted, and a notice offers “Retry / Enable input perturbation” — retry regenerates the answer, enabling perturbation turns the switch on and re-sends the previous question under the current settings (the perturbed text is what gets stored and sent). Also fixes the Responses path misreading `content_filter` as an output limit / stream failure, and rewrites the jailbreak-page descriptions for anti-withdrawal and skipping the safety check (omitting `safety_check` equals the low level) — [§3.142](docs/en/03-changes.md#3142-content-safety-refusals-keep-what-was-shown-offer-retry-and-perturbation-2781)
- **2.7.80** Document-cap dialog when adding files: when a file would push the request past the server's 20 document blocks and the file is text-only, a dialog offers “combine into the message / keep as a document / cancel” — combining creates no document block and uploads nothing (issue #28). The pre-check matches request assembly exactly (pruning, rounds, compression cutoff, poison sidecars), only over-limit files are read, images and already-inlined attachments cost 0 blocks and never trigger it, and local models skip it — [§3.141](docs/en/03-changes.md#3141-document-cap-dialog-when-adding-files-text-only-files-can-be-combined-into-the-message-2780)
- **2.7.79** Request-level document cap: the server accepts at most 20 document blocks per request and attachments from earlier turns are re-sent every time, so a 21st block rejected the whole turn (issue #27). The budget is now computed before assembly and older attachments stop producing blocks — question text, image blocks and inline bodies are kept, so tool_use/tool_result pairing is unaffected; an emptied turn is omitted together with its answer (no empty content), and when the cap kicks in a toast reports how many attachments were dropped — [§3.140](docs/en/03-changes.md#3140-request-level-document-cap-older-attachments-are-dropped-past-20-2779)
- **2.7.78** Blood desktop: the app no longer runs only in a browser — it can also run as a local desktop app, and it uses a **native system window** instead of a browser. The new Blood-written (compiler 0.0.25) desktop host in `desktop/` serves the `pnpm build` output (`dist`) at `http://127.0.0.1:<port>/` and then opens a native system window whose content is the system's own WebView (GTK3 + WebKitGTK 4.1 on Linux, NSWindow + WKWebView on macOS, Win32 + WebView2 on Windows, no address bar and no tabs); the static server runs in a fork while the window owns the main thread, and the host exits when the window closes (exit code 0); native executables for Windows / macOS / Linux, built on all three platforms by GitHub Actions and attached to the Release (Linux ships `.deb` / `.rpm` / `.pkg.tar.zst`, Windows an NSIS installer, macOS a `.pkg`; not code-signed); a dedicated WebView data directory keeps the desktop app's localStorage / IndexedDB isolated from the browser version; `--no-window` serves without opening a window, `--data-dir` picks the data directory, `--close-after <seconds>` is the unattended smoke run — [§3.139](docs/en/03-changes.md#3139-blood-desktop-host-local-static-server--native-window-with-the-system-webview-2778)
- **2.7.77** Input pre-fill (whole-message pre-fill for an empty input box): Settings → Models gains a switch and a pre-fill model picker; while the box is empty the app pre-fills a complete message you are likely to send from the whole conversation — Tab to accept then Enter to send on desktop, Enter to accept and Enter again to send on mobile, Esc dismisses; billing and stats are coupled — tokens and cost go to the daily / per-model totals and today's quota alerts, with their own “pre-fill” category in the usage ledger (v5), never touching the session dimension or ranking; guards: debounce, minimum interval, abort on change, cache, 192-token cap — [§3.138](docs/en/03-changes.md#3138-input-pre-fill-with-coupled-billing-and-stats-2777)
- **2.7.76** Image-search five-pack: DeepSeek Search API image search (text-to-image / image-to-image with url or base64 + region crop); AI-sent images on screen (thumbnails in image-search steps and source cards); poisoning gains an `image` field scope (replacement / block / whitelist / forced image_url); new MCP tool `chatdemo_image_search`; Beta “pure search engine” panel with Web / Images / Similar tabs and advanced count/ori_question/localization/need_content/region fields, bypassing the model — [§3.136](docs/en/03-changes.md#3136-image-search-search-api-adaptation-ai-sent-images-image-poisoning-mcp-image-search-2776) · [§3.137](docs/en/03-changes.md#3137-beta-pure-search-engine-panel-2776)
- **2.7.75** Issue #26 world book editor trio: the entry Comment field switches to draft-state input (same fix as #18 — trailing spaces are no longer eaten); new entries default to “Insert at depth” so quick-adds stop nuking the prompt prefix cache; and a sort dropdown orders entries by name (Cyrillic/numeric aware), priority or enabled status — display-only, stored order untouched — [§3.135](docs/en/03-changes.md#3135-world-book-editor-trio-comment-draft-depth-default-entry-sorting-2775-issue-26)
- **2.7.74** Issue #25: tavern tool-round answer dedup — when the model writes the full roleplay reply as a pre-tool draft and regenerates it after the tool result, the bubble now keeps only the final version (a draft is never trimmed into emptiness); `write_workspace_file` gains a `mode: "append"` for running-log notes without reading the whole file back — [§3.133](docs/en/03-changes.md#3133-tavern-tool-round-answer-deduplication-2774-issue-25) · [§3.134](docs/en/03-changes.md#3134-write_workspace_file-append-mode-2774-issue-25)
- **2.7.72** Issue #24 follow-ups: the tavern store no longer swallows the Exclusive toggle or scan depth 0 on save, whole-word matching is Unicode-aware (Russian кот stops firing inside который; CJK behavior unchanged), and world books gain a per-book “User messages only” switch that breaks the lore feedback loop keeping depth notes stuck — [§3.132](docs/en/03-changes.md#3132-issue-24-follow-ups-store-normalizer-swallowing-config--unicode-whole-word--user-only-scanning-2772)
- **2.7.71** Dual license: AGPL-3.0-only OR MITNC-1.0 (MIT + NO CLAUDE), pick either — MITNC drops copyleft but bars Anthropic and systems operated for its benefit from any rights, with notice flow-down; world book triggers fixed (issue #24): per-book scan windows, strict per-book recursion, scan depth 0 and per-entry “Exclusive” solo triggers, group chat now matching the simulator — [§3.130](docs/en/03-changes.md#3130-dual-license-agpl-30-only-or-mitnc-10-2771)
- **2.7.70** Compression summaries now loop: edit a draft and “Regenerate from draft” rebuilds on top of your rewrite; PTC/Creator show tool-round costs upfront (menu line + switch toast + card note); the memory panel ingests PDFs (lazy pdf.js), Markdown and whole code folders into the RAG knowledge base via the workspace; sessions export as one self-contained offline HTML — [§3.129](docs/en/03-changes.md#3129-summary-loop--upfront-costs--knowledge-base-ingest--self-contained-html-export-2770)
- **2.7.69** Feedback fixes: the custom-model confirm button now sits right under the API-key input on mobile, smart search is unlocked for third-party models through the custom web-search channel (client tool across all four protocols; V4 Pro stays server-banned), the APK now actually prompts for camera permission during voice calls, English service-channel rows stop wrapping one character per line on narrow screens, and 46 mmskill figures moved to WebP — APK 140.0 → 122.6 MiB — [§3.128](docs/en/03-changes.md#3128-mobile-feedback-fixes-confirm-button--third-party-search--camera-permission--english-wrapping--apk-slimming-2769)
- **2.7.68** Ports DeepChat’s service channels (custom ASR / TTS / image generation / web search, keys stay local) and continuous voice calls (breathing-orb overlay, barge-in, camera, call-background prompt), deeply coupled with the tavern — phone-call your character; fixes the clipped memory-action buttons on mobile — [§3.126](docs/en/03-changes.md#3126-service-channels-custom-tts--asr--image-generation--web-search-2768)
- **2.7.67** World books finally combine with character cards (chat-side attach, or start a story straight from a book with no card), local semantic memory + RAG deeply coupled with both memory stores (model and user search workspace / chats / memories, hits convert back into memories, fully on-device), first-load bundle slimmed 9.48MB → 8.56MB with a unified lazy-load animation and a merged tavern banner — [§3.123](docs/en/03-changes.md#3123-world-books-now-actually-combine-with-character-cards-2767)
- **2.7.66** The bundled unkernel moves to the latest upstream (Linux 7.3.8+, box64, X apps as windows, WebGL terminals) with the Chinese interface, DSH go and the offline kernel/images all kept — [§3.121](docs/en/03-changes.md#3121-the-bundled-unkernel-moves-to-the-latest-upstream-with-every-local-change-kept-2766)
- **2.7.65** Lab ports MMSkillRisk in full (36 NCVA attack packages) and couples it with attachment poisoning — [§3.120](docs/en/03-changes.md#3120-the-lab-ports-mmskillrisk-in-full-and-couples-it-with-attachment-poisoning-2765)
- **2.7.64** Lab connects to the cloud EasyJailbreak backend by default (Cloudflare Python Worker, nothing to install) · real datasets — [§3.119](docs/en/03-changes.md#3119-the-lab-connects-to-the-cloud-easyjailbreak-backend-by-default-2764)
- **2.7.60** Traditional Chinese · Tavern and Lab controls · in-app docs · data fixes — [§3.115](docs/en/03-changes.md#3115-traditional-chinese-and-data-fixes-2760)
- **2.7.59** share file names · formula overflow fix · collapse thinking · cross-chat memory · long-text→.txt · storage audit — [§3.114](docs/en/03-changes.md#3114-share-file-names-collapse-thinking-cross-chat-memory-long-text-to-txt-formula-overflow-and-storage-audit-2759)
- **2.7.58** snapshots keep archived/pinned (issue #21 follow-up) · mobile crop fixed + 8-way handles · shares can include sent images — [§3.113](docs/en/03-changes.md#3113-snapshots-keep-archivedpinned-mobile-crop-8-way-handles-shares-can-include-images-2758)
- **2.7.57** snapshots carry compressed summaries (issue #21) · fullscreen image viewer (crop/rotate/send) · DeepChat-style append-merge import — [§3.112](docs/en/03-changes.md#3112-snapshots-carry-compressed-summaries-image-viewer-and-deepchat-append-merge-import-2757)
- **2.7.56** full Telegram Mini App adaptation (de-Workerized: self-contained encrypted links, pure-download snapshots) · full snapshot export/import · mobile VM-page fix — [§3.108–§3.111](docs/en/03-changes.md)
- **2.7.55** issue #18/#19 follow-ups · Grok connector (header `grok: <token>`) · single-row composer — [§3.104–§3.105](docs/en/03-changes.md)
- **2.7.54** Gemini as a first-class provider · MCP public relay B3 (root-path OAuth, 11 tools) · prompt snippets — [§3.100–§3.103](docs/en/03-changes.md)
- **2.7.52–53** armor pipeline and helm-d port · container-query lab adaptation — [§3.97–§3.99](docs/en/03-changes.md)

Earlier: in-app **Settings → Changelog**.

## ⚠️ Disclaimer & license

Unofficial fork of [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo). Main program **dual-licensed AGPL-3.0-only OR MITNC-1.0** (MIT + NO CLAUDE) since 2.7.71 — pick either; relicensed from upstream MIT since 2.7.45; `src/services/unrestricted/` AGPL-3.0; `public/unkernel/` GPL-2.0; CheerpX / WebVM are proprietary Leaning Technologies runtimes. Full statements in [NOTICE](NOTICE) and [docs/en/11-license.md](docs/en/11-license.md).

## Credits

The **Linux DO community** (<https://linux.do/>) for discussion, feedback and testing · upstream chat-demo · SillyTavern · CheerpX/WebVM · Unkernel · and everyone who filed issues — #18, #19 and #20 all became features 🐱

<!-- star-history:start -->
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/star-history/star-history-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/star-history/star-history-light.svg" />
  <img alt="Star History Chart" src="assets/star-history/star-history-light.svg" width="640" />
</picture>
</p>
<!-- star-history:end -->

<p align="center"><a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white" alt="powered by dsh"></a></p>
