// 2.7.71 回归锁：issue #24（逐书窗口/严格递归/深度0/单选触发）+ AGPL×MITNC 双许可链路
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const src = new URL('src/', root)
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(src.href) &&
      specifier.startsWith('.') &&
      specifier.endsWith('.js')
    ) {
      const target = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith(src.href) && url.endsWith('.txt')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`,
      }
    }
    return next(url, context)
  },
})

const read = (rel) => readFileSync(new URL(rel, root), 'utf8')

const { matchLore, normalizeEntry, normalizeBook } = await import('../src/services/tavern/worldbook.ts')
const { simulateWorldInfo } = await import('../src/services/tavern/loreSim.ts')
const { parseStWorldbook, loreBookToSt } = await import('../src/services/tavern/stworldbook.ts')

const entry = (over) =>
  normalizeEntry(Object.assign({ id: 'e', keys: ['kw'], content: 'c', constant: false, selective: false, caseSensitive: false, wholeWord: true, useRegex: false, order: 0, depth: 0, position: 'defs', enabled: true }, over))
const book = (entries, over) =>
  normalizeBook(Object.assign({ id: 'b', name: 'B', entries, recursive: false, scanDepth: 2, budgetTokens: 1000 }, over))

// ---------- matchLore：单选触发 ----------

test('exclusive 命中时抑制其它关键词条目，常量保留', () => {
  const b = book([
    entry({ id: 'solo', keys: ['room'], exclusive: true, order: 10 }),
    entry({ id: 'other', keys: ['room'], order: 9 }),
    entry({ id: 'const', keys: [], constant: true, order: 1 }),
  ])
  const hits = matchLore([b], 'entering the room')
  const ids = hits.map((h) => h.entryId)
  assert.ok(ids.includes('solo'), 'exclusive 条目命中')
  assert.ok(ids.includes('const'), '常量不受抑制')
  assert.ok(!ids.includes('other'), '非 exclusive 关键词条目被抑制')
})

test('无 exclusive 命中时行为与旧版一致', () => {
  const b = book([entry({ id: 'a', keys: ['x'] }), entry({ id: 'b2', keys: ['x'] })])
  assert.equal(matchLore([b], 'x').length, 2)
})

test('多条 exclusive 同轮命中时全部保留（按 order 排序）', () => {
  const b = book([
    entry({ id: 's1', keys: ['room'], exclusive: true, order: 5 }),
    entry({ id: 's2', keys: ['room'], exclusive: true, order: 9 }),
    entry({ id: 'n', keys: ['room'] }),
  ])
  const hits = matchLore([b], 'room')
  assert.deepEqual(hits.map((h) => h.entryId), ['s2', 's1'], 'order 降序且抑制 n')
})

// ---------- matchLore：递归门控（书级开关必须被尊重） ----------

test('recursive=false 时正文不回灌扫描（A→B 链不触发）', () => {
  const b = book([
    entry({ id: 'A', keys: ['alpha'], content: 'contains beta inside' }),
    entry({ id: 'B', keys: ['beta'] }),
  ])
  assert.deepEqual(matchLore([b], 'alpha').map((h) => h.entryId), ['A'], '关递归只命中 A')
  const r = book([
    entry({ id: 'A', keys: ['alpha'], content: 'contains beta inside' }),
    entry({ id: 'B', keys: ['beta'] }),
  ], { recursive: true })
  assert.deepEqual(matchLore([r], 'alpha').map((h) => h.entryId).sort(), ['A', 'B'], '开递归链式命中')
})

// ---------- 归一化与 ST 往返 ----------

test('normalizeEntry：exclusive 仅显式真值落键；scanDepth 允许 0', () => {
  assert.equal(entry({}).exclusive, undefined, '缺省不落键（旧数据不变）')
  assert.equal(entry({ exclusive: true }).exclusive, true)
  assert.equal(entry({ exclusive: false }).exclusive, undefined)
  assert.equal(book([], { scanDepth: 0 }).scanDepth, 0, '书深度 0 合法')
  assert.equal(book([], { scanDepth: -3 }).scanDepth, 0, '负值钳到 0')
})

test('ST 世界书导入导出保留 exclusive', () => {
  const parsed = parseStWorldbook({
    name: 'W',
    entries: [
      { id: 1, keys: 'room', comment: '', content: 'x', constant: false, selective: false, case_sensitive: false, whole_words: true, use_regex: false, order: 0, position: 0, depth: 0, enabled: true, exclusive: true },
    ],
  })
  assert.ok(parsed, '解析成功')
  assert.equal(parsed.entries[0].exclusive, true, '导入映射 exclusive')
  const out = loreBookToSt(parsed)
  assert.equal(out.entries['0'].exclusive, true, '导出回写 exclusive')
})

// ---------- loreSim：深度 0 与单选留痕 ----------

test('模拟器 scanDepth=0：只在含关键词的那条消息触发，后续中性消息不复触发', () => {
  const b = book([entry({ id: 'k', keys: ['room'] })], { scanDepth: 0 })
  const turns = simulateWorldInfo({
    books: [b],
    messages: [
      { role: 'user', content: 'go to room' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: '...' },
    ],
  })
  assert.equal(turns[0].activated.length, 1, '第 0 轮命中')
  assert.equal(turns[1].activated.length, 0, '第 1 轮不再从历史窗口重触发')
  assert.equal(turns[2].activated.length, 0, '中性消息零触发（issue 核心症状）')
})

test('模拟器 exclusive 抑制留痕 exclusive-lost', () => {
  const b = book([
    entry({ id: 'solo', keys: ['room'], exclusive: true, order: 10 }),
    entry({ id: 'other', keys: ['room'], order: 9 }),
  ])
  const turns = simulateWorldInfo({ books: [b], messages: [{ role: 'user', content: 'room' }] })
  const ids = turns[0].activated.map((a) => a.entryId)
  assert.deepEqual(ids, ['solo'])
  const skipped = turns[0].skipped.find((s) => s.entryId === 'other')
  assert.equal(skipped?.reason, 'exclusive-lost', '被抑制条目有明确原因')
})

// ---------- tavernTurn：逐书窗口与严格递归（源码断言） ----------

test('真实回合：逐书 scanText、书级 recursive 严格、全局仅兜底', () => {
  const s = read('src/services/chat/tavernTurn.ts')
  assert.match(s, /const scanTextFor = \(book/, '逐书窗口函数')
  assert.match(s, /matchLore\(\[scanBook\], scanTextFor\(book\)/, '每书用自己的窗口')
  assert.match(s, /typeof book\.recursive === 'boolean' \? book\.recursive : settings\.tavernRecursiveScan/, '全局开关退为兜底，不再 OR 强制')
  assert.doesNotMatch(s, /Math\.max\(book\.scanDepth, settings\.tavernScanDepth\)/, '全局下限强制已删除')
})

// ---------- 双许可链路 ----------

test('双许可文件与声明全链路一致', () => {
  const lic = read('LICENSE')
  assert.match(lic, /AGPL-3\.0-only OR LicenseRef-MITNC-1\.0/, 'LICENSE 是双许可声明页')
  assert.match(read('LICENSE-AGPL-3.0'), /GNU AFFERO GENERAL PUBLIC LICENSE/)
  assert.match(read('LICENSE-MITNC-1.0'), /MIT \+ NO CLAUDE License \(MITNC-1\.0\)/)
  assert.match(read('LICENSE-MITNC-1.0'), /NO CLAUDE EXCLUSION AND RESERVATION OF RIGHTS/)
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.license, 'AGPL-3.0-only OR LicenseRef-MITNC-1.0')
  assert.match(read('rspack.config.ts'), /LICENSE-AGPL-3\.0.*toType: 'file'/s, 'rspack 复制 AGPL 全文')
  assert.match(read('rspack.config.ts'), /LICENSE-MITNC-1\.0.*toType: 'file'/s, 'rspack 复制 MITNC 全文')
  assert.match(read('README.md'), /AGPL--3\.0%20OR%20MITNC--1\.0/, 'en badge')
  assert.match(read('README.zh-CN.md'), /AGPL--3\.0%20OR%20MITNC--1\.0/, 'zh badge')
  assert.match(read('README.md'), /dual-licensed AGPL-3\.0-only OR MITNC-1\.0/)
  assert.match(read('README.zh-CN.md'), /双许可：AGPL-3\.0-only 或 MITNC-1\.0/)
  assert.match(read('NOTICE'), /dual license: AGPL-3\.0-only OR MITNC-1\.0/)
  assert.match(read('docs/en/11-license.md'), /AGPL-3\.0-only OR MITNC-1\.0 \(MIT \+ NO CLAUDE\)/)
  assert.match(read('docs/zh/11-license.md'), /AGPL-3\.0-only 或 MITNC-1\.0/)
  assert.match(read('src/components/docs/docsContent.ts'), /AGPL-3\.0-only 与 MITNC-1\.0/)
  assert.match(read('src/components/docs/docsContent.ts'), /dual-licensed AGPL-3\.0-only OR MITNC-1\.0/)
  assert.match(read('src/components/docs/docsTW.ts'), /AGPL-3\.0-only 與 MITNC-1\.0/)
})

test('编辑器控件：单选 checkbox 与深度 0 钳制', () => {
  const s = read('src/components/tavern/TavernView.tsx')
  assert.match(s, /\['exclusive', 'tavernBookEntryExclusive', 'tavernBookEntryExclusiveHint'\]/)
  assert.match(s, /Math\.max\(Number\.isFinite\(Number\(event\.target\.value\)\) \? Number\(event\.target\.value\) : 2, 0\)/, '深度下限 0 且 0 不被 ||2 吞掉')
  for (const key of ['tavernBookEntryExclusive:', 'tavernBookEntryExclusiveHint:']) {
    for (const f of ['src/i18n/zh.ts', 'src/i18n/en.ts', 'src/i18n/zhTW.ts']) {
      assert.ok(read(f).includes(key), `${key} 缺于 ${f}`)
    }
  }
})

test('GitHub Pages robots.txt：TDM 退出与 MITNC 立场一致，随构建进 dist', () => {
  const r = read('robots.txt')
  assert.match(r, /^User-agent: \*/m, '通配组存在')
  assert.match(r, /Disallow: \/unkernel\/distros\//, '大体积镜像不喂爬虫')
  // MITNC 排除对象与常见 AI 采集器逐名覆盖，整站 Disallow
  for (const bot of ['ClaudeBot', 'anthropic-ai', 'Claude-User', 'GPTBot', 'CCBot', 'Google-Extended', 'PerplexityBot']) {
    assert.match(r, new RegExp(`User-agent: ${bot}\\b`), `缺 ${bot}`)
  }
  assert.match(r, /User-agent: GPTBot[\s\S]*?Disallow: \/$/m, 'AI 组整站拒绝')
  assert.match(read('rspack.config.ts'), /robots\.txt.*toType: 'file'/, '复制进 dist（Pages 根生效）')
})

