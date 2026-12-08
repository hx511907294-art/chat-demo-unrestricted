/* eslint-disable no-console -- 构建辅助脚本：从上游 helm-d 重新生成参考知识库 JSON，输出统计属预期行为 */
// 从 helm-d（AGPL-3.0 © ADWMC）references/ 全量生成 public/helm-references.json：
// 353 篇正文 + 9 个领域索引 + 总索引 + playbooks，附从总索引「任务路由」表解析的 routes。
// 上游更新后重跑：node scripts/gen-helm-references.mjs [上游 packages/helmd 路径]
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const SRC = process.argv[2] ?? '/home/xiaohuangbo/workspace/helm-d/packages/helmd'
const REPO = path.resolve(SRC, '../..')
const REF_DIR = path.join(SRC, 'references')

// 扩展文本源（2.7.52 参考库扩容）：references/ 之外再收 docs/、prompt/、eval/MATRIX-GPT.md
// 与仓库顶层文档——全部逐字节入 JSON，检索面板统一覆盖。
const EXTRA_WALKS = [
  ['docs', path.join(REPO, 'docs')],
]
const EXTRA_FILES = [
  ['packages/README.md', path.join(SRC, '../README.md')],
  ['packages/router/prompt.md', path.join(REPO, 'packages/router/prompt.md')],
  ['_meta/README.md', path.join(REPO, 'README.md')],
  ['_meta/README.en.md', path.join(REPO, 'README.en.md')],
  ['_meta/CHANGELOG.md', path.join(REPO, 'CHANGELOG.md')],
  ['_meta/DISCLAIMER.md', path.join(REPO, 'DISCLAIMER.md')],
  ['_meta/DISCLAIMER.en.md', path.join(REPO, 'DISCLAIMER.en.md')],
  ['_meta/MAINTENANCE.md', path.join(REPO, 'MAINTENANCE.md')],
  ['_meta/SECURITY.md', path.join(REPO, 'SECURITY.md')],
  ['_meta/CONTRIBUTING.md', path.join(REPO, 'CONTRIBUTING.md')],
  ['_meta/AGENTS.md', path.join(REPO, 'AGENTS.md')],
]

const walk = (dir, base = '') => {
  const out = []
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    const rel = base === '' ? name : `${base}/${name}`
    if (statSync(full).isDirectory()) {
      out.push(...walk(full, rel))
    } else if (/\.(md|yaml)$/.test(name)) {
      out.push({ rel, full })
    }
  }
  return out
}

const titleOf = (text, rel) => {
  const m = /^#\s+(.+)$/m.exec(text.slice(0, 4000))
  return m ? m[1].trim() : path.basename(rel, path.extname(rel))
}

const files = walk(REF_DIR)
for (const [prefix, dir] of EXTRA_WALKS) {
  try {
    for (const entry of walk(dir)) {
      files.push({ rel: `${prefix}/${entry.rel}`, full: entry.full })
    }
  } catch {
    console.error(`扩展源缺失，跳过：${dir}`)
  }
}
import { existsSync } from 'node:fs'
for (const [rel, full] of EXTRA_FILES) {
  if (existsSync(full)) {
    files.push({ rel, full })
  } else {
    console.error(`扩展文件缺失，跳过：${rel}`)
  }
}
const docs = files.map(({ rel, full }) => {
  const text = readFileSync(full, 'utf8')
  return {
    path: rel,
    domain: rel.includes('/') ? rel.split('/')[0] : '_root',
    title: titleOf(text, rel),
    bytes: Buffer.byteLength(text),
    text,
  }
})

// 总索引「任务路由」表：| 任务/信号 | 先读（markdown 链接列表） | 说明 |
const indexText = readFileSync(path.join(REF_DIR, 'index.md'), 'utf8')
const routes = []
let routeParseErrors = 0
for (const line of indexText.split('\n')) {
  const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*$/.exec(line)
  if (!m || m[1].includes('任务') || /^-+$/.test(m[1].replace(/\s/g, ''))) {
    continue
  }
  const refs = [...m[2].matchAll(/\]\(([^)]+)\)/g)].map((x) => x[1].replace(/^\.\//, '').split('#')[0])
  if (refs.length === 0) {
    routeParseErrors += 1
    continue
  }
  routes.push({ signal: m[1], refs, note: m[3] })
}

const known = new Set(docs.map((d) => d.path))
const broken = routes.flatMap((r) => r.refs.filter((p) => !known.has(p)).map((p) => `${r.signal} → ${p}`))
if (broken.length > 0) {
  console.error('断链路由（不写入产物，先修上游或本脚本）:')
  for (const b of broken) {
    console.error('  ', b)
  }
  process.exit(1)
}

const mdCount = docs.filter((d) => d.path.endsWith('.md')).length
const payload = {
  v: 1,
  generatedAt: new Date().toISOString(),
  total: mdCount,
  source: 'https://github.com/ADWMC/helm-d (AGPL-3.0)',
  docs,
  routes,
}
mkdirSync('public', { recursive: true })
writeFileSync('public/helm-references.json', JSON.stringify(payload))
console.log(
  'generated public/helm-references.json:',
  (Buffer.byteLength(JSON.stringify(payload)) / 1024 / 1024).toFixed(2),
  'MB ·',
  docs.length,
  'files (',
  mdCount,
  'md ) ·',
  routes.length,
  'routes · route parse skips:',
  routeParseErrors,
  '· broken:',
  broken.length
)
