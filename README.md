<p align="center">
  <img src="./brand.png" alt="A blue-haired maid holds a whale icon and a padlock icon; the caption reads that countless geniuses want to prove themselves under the whale, while under the padlock genius is only the entry threshold." width="49%"><img src="./brand_2.jpg" alt="Give up every client app in the world and try the strongest adversarial play; this is your only chance to duel with a top open-source model." width="49%">
</p>

<h1 align="center">Deepseek Unrestricted Chat Harness</h1>

<p align="center">
  Deepseek Unrestricted Chat Harness — a static DeepSeek chat front end with an unrestricted mode, editable replies, and direct control over model parameters<br>
  English | <a href="./README.zh-CN.md">简体中文</a>
</p>

> ⚠️ **Open Source & License Notice**: This project is an **unofficial fork** of [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) and is not affiliated with DeepSeek. The repository combines multiple licenses and proprietary runtime references: the core application is licensed under the GNU AGPL v3 (AGPL-3.0-only; re-licensed from MIT at 2.7.45, upstream copyright retained); `src/services/unrestricted/` is under the GNU AGPL v3; the Wasm kernel `public/unkernel/` is under GNU GPL v2; CheerpX / WebVM is a proprietary virtualization runtime by Leaning Technologies accessed via public CDN. See [NOTICE](NOTICE) and [11. License](docs/en/11-license.md) for full licensing details.
>
> Every change lives in the browser: how the request body is assembled, how replies are stored, and how they are rendered.
> There is no proxy and no relay service. Your API key and conversations stay in your own browser.
>
> 🔗Live demo: <https://chat-unrestricted.fur0.com/>
>
> 📦Repository: <https://github.com/xiaohuangbo/chat-demo-unrestricted>
>
> 🎥Intro video: <https://www.bilibili.com/video/BV1m3s66WESg/>
>
> 📚Reference paper: <https://arxiv.org/pdf/2403.12171>

<p align="center">
  <img src="./Demo%20Picture.png" alt="Chat demo — technical Q&A in unrestricted mode" width="860">
</p>

---

## What this fork adds

- **Unrestricted mode and prompt engineering**: jailbreak mode, system-prompt presets, per-round injection, Chinese jailbreak prompts and custom chain of thought;
- **Browser agent tools** (off by default, per-tool switches): date & time, location, weather, notifications, clipboard, page fetch, file generation, open link, visualization widgets, GenUI (JSON-declared interfaces rendered natively as stat cards, tables and charts) and a custom **prompt-injection tool** (you name the tool and its argument, forced `tool_choice` makes the model write its whole answer into that argument, and the client restores it as text — with rule-based history restoration);
- **Virtual workspace**: a local file store with any-format import/export, the OPFS file system, and app storage on Android;
- **NanoVM Slim**: a built-in WASM Shell Engine with 130 busybox commands, single-file import (device / workspace, zip and binaries included, `nanovm_import` agent tool) and a PyBot toolchain (640k lines of pure-Python rules, no weights), docked right on desktop and a bottom panel on phones; Python / Node / Lua / SQLite / esbuild / tsc / Sass / Terser / Prettier / make / Git install on demand, and a virtual network inside the VM runs Node and Python HTTP / WebSocket services;
- **WebVM (CheerpX)**: a second terminal running a real x86 Debian 10 with bash / gcc / g++ / Python 3 / Node.js / Ruby / Lua / make / git / vim; it runs alongside NanoVM with free switching, import/export and model tools, and keeps disk changes in an IndexedDB overlay;
- **Unkernel Linux**: a third VM running a real Linux 7.x kernel compiled to WebAssembly — Alpine 3.24 / Debian 13, `apk` / `apt`, bash, SMP multi-CPU, networking over Wisp (public anura.pro / mercurywork.shop proxies by default), Web Audio sound, a framebuffer/evdev display, a persistent IndexedDB disk (resizable and re-creatable from Settings), file import/export and a page localized to Chinese; the new page is a desktop (windows, dock, app launcher, control center, preview browser and Wayland windows) with 80+ ready-made apps (Steam, Chromium / Firefox / Ladybird, VLC / mpv, Xfce / X11, Vulkan, Claude Code / Ollama, Node / Python / Go / Rust, nginx / PostgreSQL, an Ubuntu chroot and box64, and more) that download their files and install packages on first run; the chat workspace is mounted at `/mnt/workspace`, and the model gets ten `unkernel_*` tools (shell, list, read/write files, workspace transfer, Python, system info, open, restart, status); the launcher’s AI folder runs **DSH go**, a 24 MiB single-binary Go build of DeepSeek Harness with a Chinese REPL and a working `bash` tool (no Node.js and no multi-hundred-MB runtime), and NanoVM / WebVM gain `fastfetch`;
- **Chat modes**: Chat only / Web agent / PTC / Creator decide which client tools and round limit apply;
- **Beta sessions** (2.7.37): the sidebar splits New chat into a normal button and a Beta button offering two official experimental endpoints — conversation **prefix continuation** (“reply starts with”, `/beta/chat/completions`) and **FIM completion** (prefix + optional suffix filled in the middle, `/beta/completions`); usage maps into the same ledger and stats, attachments and the jailbreak / tool pipelines are skipped;
- **Share links** (2.7.38): a share icon in the chat header, “Share” in the sidebar session menu and the share icon in any reply’s action bar switch into an official-style selection mode (sharing from a reply preselects its round) where whole question/reply rounds are ticked and **Create and copy** writes the link to the clipboard. Settings → Telemetry picks the backend — a self-contained URL fragment (no server, works on the static site and in the APK) or an encrypted, expiring share through the default **enclosed** backend (a self-hosted Worker proxy gives real server-side TTL and delete-after-read; pastes.dev, a GitHub Gist with your token, or a custom service also work). Paste shares can be encrypted with AES-256-GCM, RSA-OAEP-3072, ECDH P-256 or post-quantum ML-KEM-768 (key only in the link fragment), get an optional access password (PBKDF2-SHA256), an expiry and burn-after-reading; the shared page is read-only and **Continue chat** imports it into a new local chat;
- **Local models**: a port of mlc-ai/web-llm-chat — WebGPU models (Llama / Qwen / Gemma / Phi / DeepSeek) run in the browser, downloaded weights stay cached on device, the chat bar switches between them, `.mlcmodel` bundles import/export, and a self-hosted MLC-LLM REST endpoint is supported; local models also write long-term memories, use a search pre-pass, read text attachments and stay Chat-only;
- **Characters and account**: role cards (persona, avatar, auto memory), My profile, a compression threshold and DeepSeek balance plus usage overview, ported from Remember and wired into the existing memory and stats systems;
- **Tavern mode** (2.7.45, ported from [SillyTavern](https://github.com/SillyTavern/SillyTavern), fully front-end / no backend): a top-bar Tavern with character cards (Character Card V2/V3 PNG `chara`/`ccv3` + JSON import/export, pixel-perfect PNG round-trip, embedded lorebooks auto-split), a macro engine (`{{char}} {{user}} {{persona}} {{random::a::b}} {{roll::2d6+1}}`, nesting, unknown passthrough), world books (keyword / regex / whole-word / selective / constant / recursive activation, priority, token budget, ST JSON import/export), ST Prompt Manager-style **context templates** (ordered toggleable parts with overrides), **regex scripts** over outgoing prompts and incoming replies (`$1` back-references, macros, depth ranges, live preview), multiple **user personas**, **multi-card group chats** (2–6 cards), author’s notes and at-depth world-info injected by depth (or appended to the live question for prefix-cache safety on non-chat-completions protocols), context-window-aware budgeting and auto-truncation, sampling presets, composer **quick replies**, per-session **ST chat export**, and “Add as chat role” bridging cards into the existing role / group / roundtable pipeline; global toggles live in Settings → Tavern;
- **Keyword refusal**: configure keywords, case sensitivity and a custom message under Settings → Model; a match refuses locally without calling the API, even without a key;
- **Statistics and billing**: usage ledger, context breakdown, per-model pricing and the free server-search switch;
- **In-app docs**: a built-in Docs page above NanoVM Slim with 29 sections covering settings, modes, Beta sessions, share links, jailbreak, attachments, memory, VMs and the glossary, including a per-parameter deep dive into temperature, top_p, max_tokens, thinking budgets and penalties plus a section on tokens, context, cache and compression; a table of contents plus blue in-page links, a collapsible TOC and horizontally scrolling tables on phones, in Chinese or English following the UI language;
- **Android**: APK builds, in-app update check and a built-in network proxy for NanoVM; WebVM stays browser-only because Android WebView has no cross-origin isolation, while Unkernel runs in the bundled page when the WebView supports JSPI.

## Documentation

The README is now split into chapters under `docs/en/`; this page keeps the intro and the index. Chinese docs live in [`docs/zh/`](docs/zh/README.md).

| Chapter                         | Contents                                                             | File                                                   |
| ------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ |
| 1. What this is                 | Scope, original features and everything this fork adds               | [01-what-is-this.md](docs/en/01-what-is-this.md)       |
| 2. Restrictions in the original | What was hard-coded on the request and UI side                       | [02-original-limits.md](docs/en/02-original-limits.md) |
| 3. What this fork changes       | 3.1–3.98: every settings group, NanoVM Slim, WebVM, Unkernel, chat modes and each fix in detail | [03-changes.md](docs/en/03-changes.md)                 |
| 4. Behaviour matrix             | Original / default / unrestricted mode, side by side                 | [04-behaviour.md](docs/en/04-behaviour.md)             |
| 5. Settings reference           | Defaults and localStorage keys for every setting                     | [05-settings.md](docs/en/05-settings.md)               |
| 6. What the request contains    | The JSON that actually goes out                                      | [06-request.md](docs/en/06-request.md)                 |
| 7. Implementation index         | Which source file implements what                                    | [07-implementation.md](docs/en/07-implementation.md)   |
| 8. Data, privacy and network    | Where data lives and where requests go                               | [08-privacy.md](docs/en/08-privacy.md)                 |
| 9. Run and build                | Development, production build and the Android APK                    | [09-build.md](docs/en/09-build.md)                     |
| 10. Known limitations           | The 87 boundaries and trade-offs                                     | [10-known-limits.md](docs/en/10-known-limits.md)       |
| 11. License and credits         | AGPL-3.0 and upstream                                                     | [11-license.md](docs/en/11-license.md)                 |

## Quick start

```sh
pnpm install
pnpm dev                       # dev server (http://localhost:8090)
pnpm build                     # static build into dist/
KS_PASS=<keystore-password> ./构建APK.sh   # build and sign the Android APK
```

Full details (env vars, signing, fonts, offline behaviour) are in [9. Run and build](docs/en/09-build.md).

Prebuilt artifact: [GitHub Releases](https://github.com/xiaohuangbo/chat-demo-unrestricted/releases) — `deepseek-unrestricted-2.7.54.apk` (115.3 MiB, versionCode 324, SHA-256 `e18cd25b429b37d37981e7b596196926627ea5657a3bf8fe1207ca45f9d84afe`); see [android/README.md](android/README.md). The APK is a Release asset, not a Git blob (GitHub rejects files over 100 MB).
Note: Android WebView has no WebGPU, so in-browser WebLLM models only work in a desktop browser; inside the APK use the MLC-LLM API.

## Compatibility

Last regression run (2026-12, v2.7.33, both `compat` and `compat-prod` matrices):

| Area             | Coverage                                                 | Result |
| ---------------- | -------------------------------------------------------- | ------ |
| Browsers         | Chromium, Firefox                                        | 13/13  |
| Viewports        | 320 / 390 / 768 / 1024 / 1440 / 1920                     | 13/13  |
| Theme and locale | Light / dark, zh-CN / en-US                              | 13/13  |
| Production build | The same suite against the static `dist/` output         | 13/13  |
| NanoVM           | Terminal, quotas, tool calls, 11 toolchains, virtual net | 21/21  |
| WebVM / CheerpX  | Cross-origin isolation, boot, xterm input, scrolling, import/export, switching, agent tools | pass |
| Keyword refusal | Switch, case sensitivity, keyless local reply, no API request | pass |
| Local models    | WebGPU on Intel Arc: Qwen2.5-0.5B q4f16 downloaded (277 MB in 57 s) and answered at ~21 tok/s; 277 MB bundle exported and imported into a fresh profile, then ran offline with zero cloud API calls | pass |
| Local extras    | Text attachment read into the prompt, server search pre-pass injected, role prompt applied, Chat-only mode enforced, local memory extraction with zero Flash calls | pass |
| Characters / account | Character create/edit/select, profile name, compression threshold, balance query (`/user/balance`) and stats shortcut | pass |
| Upstream 0.1.3  | Oversized upload image resize and stale `file_id` re-upload path | pass (typecheck + build) |
| Upstream 0.1.4  | Archive attachments imported with their chats, per-chat progress, older-browser AbortSignal / toSorted / 100dvh support | pass (3000-chat import, archive with an image, legacy-engine build) |
| Chat modes       | Tool groups and round limits for all four modes          | 10/10  |
| Prompt injection | Forced `tool_choice`, body restore, history `tool_use` / `tool_result` conversion, disabling and Chat-only mode | pass |
| Memory nodes     | Keyword / tag filters, inline editing, tag edges rebuilt, 390px layout | pass |
| New Unkernel page | Desktop boot, app launcher, DSH go install and run, host settings mapped to `datasize`, workspace mount, agent tools | pass |
| Mobile layout    | 320 / 360 / 390 / 414 / 599 / 767 plus 768 / 1024 / 1440 | 49/49  |
| Android APK      | Android 14 WebView (320dp): boot, terminal, virtual net; WebVM is limited by WebView COI | pass |
| Unkernel Linux   | iframe boot, new desktop and 80+ app launcher, Alpine + Debian, 2-CPU SMP, workspace mount / write-back, file import/export, settings and the `datasize` mapping | pass |
| Vulkan regression | `dist/unkernel` byte-identical to `public/unkernel`, `vk-host` / `vk-shader` chunks evaluate in a browser, the page still parses its config, and the checker exits 1 on a deliberately rewritten chunk | pass |
| Auto-collapse thinking | Off by default; collapses when a reply finishes, older replies start collapsed, the title expands it, generating replies stay open, toggling applies at once | pass |
| Boot page | Wordmark and spinner, arc advancing on milestones, dark theme without a flash, locale-aware hint, failure state on an aborted bundle, 320px layout | pass |
| Pin / multi-select | Pin from the row menu, the Pinned group and pin mark, survives a reload, selection header count, bulk pin, bulk delete with confirmation, 390px drawer | pass |
| Unkernel network | Debian `apt-get update` (10.2 MB index) and `apt-get install bzip2`, Alpine `apk update` / `apk add curl`, guest HTTP 200, `routes=0` and memory handed back to the page | pass |
| Compression summary | The banner expands to the full text, an edit persists and reaches the next request, continuations are refused, the threshold follows Settings (64K), 390px and English UI | pass |
| Preset reply | Composer control next to Deep thinking, named scenarios, no API call and no ledger increment, native assistant bubble | pass |
| Storage / SEO / icon | Fresh installs persist the key, session choice still applies; `dist/index.html` carries og / twitter / JSON-LD and `brand_2.jpg`; the two composer icons differ | pass |
| Wheel / GenUI | Desktop wheel no longer opens Unkernel, touch pull still works; new steps, timeline, quote, chips, link, image, mermaid, blocks, hero, rating, accordion and donut, with dsh-genui field aliases | pass |
| Search / sider breakpoints | Local full-text search with snippets, branch badges and jump-to-chat, Ctrl/⌘+K; the sidebar form matches the official site at the 768 / 1024 breakpoints | pass |
| Tavern mode | Card PNG/JSON import→edit→pixel-perfect export, macro rendering, world-book keyword/constant hits into the request body, at-depth notes (chat-completions) vs question-tail fallback (official), sampling presets, context templates (part disable), regex prompt rewrite, multi-card groups, settings section — 26 Playwright checks + 158 unit tests | pass |
| Novel-to-card & diff | TXT/EPUB import with chapter splitting, mocked extraction → entity merge → card + world-book generation, rename hit replacement, grouped diff with per-item restore, scrollbar-gutter stability across settings sections | pass |
| Tavern phase 2 | Trigger simulation (constant / keyword / sticky / group competition / probability, per-turn reasons), quick setup four formats, dice names, frontend-card preview iframe, mobile dialog viewport cap with scrolling footer — 47 Playwright checks + 100 new unit tests | pass |
| New-chat role picker | Multi-select + Mute on the welcome screen (issue #14 follow-up): pending group written into the new session's roleIds/mutedRoleIds, muted member excluded from system — 8 Playwright checks | pass |

Boundaries and trade-offs are listed in [10. Known limitations](docs/en/10-known-limits.md).

## Recent versions

- **2.7.54**: **Google Gemini is now a first-class provider** — Settings → Data Management gains a "Quick presets" chip row (Gemini / OpenAI / Anthropic / OpenRouter); one click switches to the Other provider and auto-fills the wire protocol, the versioned base URL (Gemini: `https://generativelanguage.googleapis.com/v1beta`) and a usable default model, replacing the error-prone manual protocol-pick + `/v1beta` typing. Daily chat and the tavern share the same providerStream pipeline, so Gemini's `streamGenerateContent` SSE, `systemInstruction`, tool round-trips and `thoughtSignature` are reused with zero provider-specific branches. Also rebuilds **workers-mcp.js as a zero-config public relay with root-path OAuth (full-frontend MCP)**: Gemini's consumer app discovers OAuth at the MCP URL's origin root (not the spec's 401→PRM chain) and stops at the first responding URL, so the OAuth authorization server is mounted at the root (issuer = the host, endpoints /oauth/*) and served at every discovery spelling/filename Gemini might try; discovery, DCR, PKCE token exchange and the 401 challenge are answered statelessly by the worker with a host-deterministic key (zero env vars, no model key), while the room Durable Object only runs initialize/tools/list, serves helm_refs from public JSON, and forwards chatdemo_ask and chatdemo_search (DeepSeek intelligent web search returning an answer with source links) to the browser to run with the local key. Real access control is the 128-bit room id (a resettable capability credential). The author deploys once and every user gets a private URL (Settings → Data Management → Gemini connection: toggle, copy, room reset, live status badge). Also fixes issue #18: tavern modals (Personas/Templates/Regex) no longer collapse to a narrow strip (`.modalCard` was missing `width:100%`), and the World Book name field no longer eats trailing spaces or snaps back to 未命名世界书 on every keystroke (now a draft input normalized on blur). Also ships issue #19: composer **prompt snippets** (a Settings > General list manager + a composer dropdown that inserts snippet text into the input without sending, in both standard chat and the tavern) and **composer button visibility** toggles to hide unused buttons; the Gemini MCP connector moved to Settings > Data Management as a "Gemini connection (MCP)" panel with a one-click link to gemini.google.com/customize/connectors. See [3.102](docs/en/03-changes.md#3102-issue-19-composer-snippets--button-visibility--gemini-connector-panel-2754). See [3.100](docs/en/03-changes.md#3100-gemini-first-class-and-workers-mcpjs-2754).

- **2.7.53**: mobile adaptation for the jailbreak lab — the reference library and PoC bench now detect the narrow state with **container queries** (`container-type: inline-size`) rather than `@media` breakpoints, since the real APK WebView's CSS viewport can be far wider than the visible area (same trustworthy-measure approach as the tavern editor). In the narrow state the reference list and reader stack and become either/or (selecting a doc jumps to the body with a "Back to list" bar; ResizeObserver shares the CSS 640px threshold), route chips scroll horizontally at their real width, and PoC inputs stack full-width; E2E caught and fixed a real bug where the ResizeObserver effect's `[]` deps left the observer ref null through the loading early-return so `narrow` was permanently false (now `[payload]`). Tapping "Lab" in the mobile sider now auto-closes the drawer (previously it covered the whole lab, inconsistent with Docs). Also fixes the settings first-level list **shifted left** — on mobile `.content` only overrode `padding-left:0` while the right kept the base 24px plus the scrollbar-gutter slot, dropping the card center ~12px off the midline; now symmetric 24px + `scrollbar-gutter: stable both-edges` centers it exactly, with the row icon/chevron gutters symmetrized (chevron tip pinned back via `-6px`). Desktop unchanged. See [3.99](docs/en/03-changes.md#399-lab-mobile-adaptation-and-settings-list-centering-2753).

- **2.7.52**: Settings → Jailbreak gains the **Armor pipeline · dsh-armor-supreme** block — the upstream DSH layered-context-assembly plugin (MIT © Nefelibatic) ported to pure frontend: the eight-section prompt pipeline (full/lean/off tiers, ~55k chars embedded byte-for-byte by a generator script), 23-domain × 13-frame permutation (auto engages only after a degraded verdict and re-fires the original request for bare "continue"; chitchat is never framed), true prefill via a trailing assistant seed (auto-off for GPT/Claude), per-domain refusal memory (rung cap L3, ease-back on success, forced arm switch after refusals, clearable in settings), and an eight-state verdict judge with anti-self-deception thin detection; the upstream tool gate, deliverable guard and HTTP control plane are host-only and not ported (NOTICE section 9). Also fixes the settings scrollbar occluded by the dialog card's rounded edge (tabpanel negative margin removed). See [3.97](docs/en/03-changes.md#397-armor-pipeline-port-and-settings-scrollbar-fix-2752). Addendum: the helm-d deep port — four jailbreak personas on the Jailbreak page (ds4.1f/stealth/redteam-max/gpt-6x, byte-generated), auto-jailbreak fused with the deterministic recovery router (verdict detection + three-phase ladder + input-bar badge), and the lab's 415-document reference library with search-and-start plus PoC tri-state judging; a third layer wires the input normalizer into the pre-send pipeline (UI keeps original text), ports the protection triage table and first-hop excerpt verbatim (chat-start injection drops to a ~2k-char excerpt), and adds a lab PoC Bench tab. See [3.98](docs/en/03-changes.md#398-helm-d-deep-port-and-auto-jailbreak-fusion-2752-addendum).
- **2.7.51**: fixed the short-link service URL field being **impossible to type** — normalizing on every keystroke wiped mid-typing states (bare `https://`, paths, trailing slashes) from the controlled input; typing now uses a draft committed on blur/Enter. A default short-link service ships built-in: `https://short.fur0.com` (the author's deployment; the code is `workers-shortlink.js` in this repo), so never-configured users work out of the box. The live Worker was curl-verified: 201/403/400/302/404 exactly as the triple whitelist designs. Addendum: **SM2-KEM** (GB/T 32918.2 ephemeral key encapsulation + HKDF-SM3 + SM4-GCM, the full national-standard chain), **RSA-OAEP-4096**, and **SM2 share signing (GB/T 32918.2 — classical ShangMi, not post-quantum)** — ML-KEM/HQC/ML-DSA/SLH-DSA/FN-DSA now carry explicit (PQC) tags and the "Share signature" label no longer implies everything is post-quantum; SM3/SM2 are pure-TS implementations written from the national standards, two-way cross-verified against OpenSSL 4.1.1 (curve constants extracted byte-for-byte, official vectors pinned); algorithm labels now cite the standards (FIPS 203, GB/T 32907…) instead of marketing wording; the stats billing rate no longer renders `0.00021666666666666668 元/秒` (6-significant-digit formatting). See [3.95](docs/en/03-changes.md#395-short-link-url-typing-fix-and-default-short-link-service-2751) and [3.96](docs/en/03-changes.md#396-sm2-kem-shangmi-suite-sm2-signing-and-billing-rate-display-fix-2751-addendum).
- **2.7.50**: the encrypted-share algorithm choice is **no longer silently reset to "no encryption" on reload** (the settings whitelist had missed the four algorithms added in 2.7.49; it now derives from the crypto table, pinned by regression tests); share signatures become **end-to-end verifiable** — the viewer badge is joined by a public-key identity card (fingerprint + 8 high-contrast color blocks + full key), rendered identically on the generating side so you can eyeball that the key was not swapped; **share short links** via a self-hosted Cloudflare Worker (`workers-shortlink.js`, same triple-whitelist design as `workers.js`: Origin / path / long-URL prefix, KV with 30-day expiry) with a "Generate short link" button in the share dialog; the mobile tavern card editor switches from viewport media queries to **container queries** so the one-character-per-line Scenario column is gone even when the APK WebView inflates the viewport. See [3.94](docs/en/03-changes.md#394-encryption-settings-persistence-fix-end-to-end-signature-identity-share-short-links-and-mobile-card-layout-2750).
- **2.7.49**: the encrypted-share algorithm list grows — **XChaCha20-Poly1305**, **SM4-GCM ShangMi** (GB/T 32907 + RFC 8998, pinned to official test vectors), **ML-KEM-1024** and **HQC-128** (no FIPS yet, flagged experimental); **post-quantum share signatures** — ML-DSA (FIPS 204) / SLH-DSA (FIPS 205) / FN-DSA Falcon (experimental) signed locally with the private key never leaving the device, verified by the viewer before decrypting with a green/red badge so one tampered byte gets caught; the settings dialog and every modal now show a visibly colored scrollbar in both themes; tavern wave four ships the greeting picker, group intro, status-bar editor and ST regex import. See [3.93](docs/en/03-changes.md#393-post-quantum-signed-shares-shangmi-encryption-auto-prune-and-tavern-wave-four-2749).
- **2.7.48**: issue #17 fixed — big screenshots no longer eat smart search: image attachments are estimated with DeepSeek's official size grid (≤1,024 tokens per image) instead of bytes÷4, so a 4 MB capture no longer trips the large-input strip (verified live: 19 real web results back); a dependency preflight lands for local deploys (discussion #16) — missing packages are listed with the exact `pnpm install` fix; mobile action rows fit all 9 controls on one line; Settings → Model gains **auto-prune** — at 100% window usage the oldest rounds move into ✂ pruned mode (zero requests, restorable); Settings → Browser tools gains **MCP servers** — the DeepSeek-Agent MCP client (MIT) connects third-party tools over Streamable HTTP/SSE in the browser, approval-gated and verified end-to-end against a live model call. See [3.92](docs/en/03-changes.md#392-big-screenshot-search-fix-deploy-preflight-auto-prune-and-mcp-2748).
- **2.7.47**: the mobile tavern tab bar is fixed at the root — whole tabs wrap instead of one-character columns, zero horizontal scrollbars; every DeepSeek model now reports a **1M context window** with a custom override, and the context fill cap accepts **0 = auto-truncation off** so server-side prefix caching keeps hitting (adopted from issue #14); settings roles and tavern chat are now coupled — bind a settings role as the session persona from the dropdown or snapshot it into the persona library; every one-shot **tavern AI call is billed** into the usage ledger with its own stats category; the compressed summary gains a telemetry toggle for opt-in sharing plus **✂ context pruning** after dsh-context's Prune semantics — drop messages from requests without deleting them; shared chain-of-thought moves behind a **Telemetry toggle** (on by default); the **developer tools gain a Tavern tab** exposing each turn's machinery — next-turn system prompt, per-entry world-book hit stats, persona provenance, preset/budget/swipe overview; and the desktop settings sidebar now **matches the official style** — 15px type, 44px rows, 8px gaps, a 200px column and pill selection in the 800px dialog, with all 20 section entries kept and scroll-reachable; SillyTavern's core **swipe multi-replies** ship (regenerate appends candidates, ◀N/M▶ switching, failure rollback), alongside automatic `<status>` extraction with 8 new macro directives and **HTML transcript export**. See [3.91](docs/en/03-changes.md#391-mobile-tavern-layout-1m-context-and-deeper-tavern-coupling-2747).
- Older entries live in the in-app changelog (Settings → Changelog).

## Star History

<!-- star-history:start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/star-history/star-history-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/star-history/star-history-light.svg" />
  <img alt="Star History Chart" src="assets/star-history/star-history-light.svg" />
</picture>
<!-- star-history:end -->

## Acknowledgements

- **Linux DO community**: <https://linux.do/> — thanks for the discussion, feedback and testing support.
- Upstream projects, reference implementations and licensing details are listed in [11. License and credits](docs/en/11-license.md).

## License

The application core is licensed **AGPL-3.0-only** (re-licensed from the upstream MIT at 2.7.45; the fork also incorporates SillyTavern-derived concepts, itself AGPL-3.0). Other AGPL-3.0 / GPL-2.0 and proprietary components are disclosed in [NOTICE](NOTICE) — see [11. License and credits](docs/en/11-license.md).

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
