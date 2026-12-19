// 2.7.70 四功能回归锁：摘要重生成回环 / 工具费用前置 / 自包含 HTML 导出 / RAG 知识库摄取
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const src = new URL('../src/', import.meta.url)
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

const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size
  },
}
globalThis.window = globalThis
globalThis.window.location = { origin: 'https://chat-unrestricted.fur0.com', pathname: '/' }
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const read = (rel) => readFileSync(new URL(rel, src), 'utf8')

// ---------- ① 摘要编辑→重生成回环 ----------

test('compressSession 接受 previousSummary 覆盖（草稿直接参与增量重摘要）', () => {
  const s = read('services/chat/compression.ts')
  assert.match(s, /previousSummary\?: string/, '签名新增第 5 参')
  assert.match(s, /previousSummary && previousSummary\.trim\(\) !== ''/, '非空草稿优先')
})

test('CompressionBanner 编辑态有「按草稿重新生成」并传草稿', () => {
  const s = read('components/session/CompressionBanner.tsx')
  assert.match(s, /data-compression-regen-draft/, '编辑态按钮存在（测试锚点）')
  assert.match(s, /onClick=\{\(\) => regenerate\(draft\)\}/, '点击把当前草稿作为上一版摘要')
  assert.match(s, /disabled=\{busy \|\| draft\.trim\(\) === ''\}/, '空草稿不可回炉')
})

// ---------- ② 工具往返费用前置 ----------

test('ModePicker：PTC/创造菜单项带成本行，切换 toast 带轮次上限', () => {
  const s = read('components/chatInput/ModePicker.tsx')
  assert.match(s, /data-mode-cost/, '菜单成本行锚点')
  assert.match(s, /chatModeCostNote/, '菜单项文案键')
  assert.match(s, /chatModeCostToast/, '切换 toast 换成成本版')
  assert.match(s, /item === 'ptc' \|\| item === 'creator'/, '只对高轮次模式前置')
})

test('ToolCallCards：≥2 次往返显示计费说明', () => {
  const s = read('components/agent/ToolCallCards.tsx')
  assert.match(s, /data-tool-cost-note/)
  assert.match(s, /calls\.length >= 2/)
  assert.match(s, /toolRoundsCostNote/)
})

test('成本键三语齐全', () => {
  for (const key of ['chatModeCostNote', 'chatModeCostToast', 'toolRoundsCostNote']) {
    for (const file of ['i18n/zh.ts', 'i18n/en.ts', 'i18n/zhTW.ts']) {
      assert.ok(read(file).includes(`${key}:`), `${key} 缺于 ${file}`)
    }
  }
})

// ---------- ④ 自包含 HTML 导出 ----------

const { markdownToHtml, sessionToHtml } = await import('../src/services/export/htmlExport.ts')

test('markdownToHtml：转义、URL 白名单、GFM 表格、代码块', () => {
  assert.ok(markdownToHtml('<script>alert(1)</script>').includes('&lt;script&gt;'), 'HTML 注入被转义')
  assert.ok(markdownToHtml('[x](javascript:alert(1))').includes('href="#"'), '危险协议降为 #')
  assert.ok(markdownToHtml('[ok](https://a.dev)').includes('href="https://a.dev"'), 'https 放行')
  const table = markdownToHtml('| a | b |\n| - | - |\n| 1 | 2 |')
  assert.ok(table.includes('<table>') && table.includes('<th>a</th>'), 'GFM 表格')
  assert.ok(markdownToHtml('`<b>`').includes('<code>&lt;b&gt;</code>'), '行内代码转义')
  assert.ok(markdownToHtml('a\nb').includes('<p>a<br>b</p>') || markdownToHtml('a  \nb').includes('<br>'), '换行')
})

test('sessionToHtml：自包含单文件（无外链资源、消息结构完整）', async () => {
  const session = {
    id: 's1',
    title: '测试 <导出>',
    createdAt: 1,
    updatedAt: 2,
    messages: [
      { id: 'm1', role: 'user', content: '# 标题\n正文 & 特殊字符', files: [], createdAt: 1 },
      {
        id: 'm2',
        role: 'assistant',
        model: 'deepseek-flash',
        prefix: false,
        status: 'done',
        createdAt: 2,
        blocks: [
          { type: 'thinking', thinking: '思考秘密' },
          { type: 'text', text: '回答**加粗**' },
        ],
        toolCalls: [
          {
            id: 't1',
            name: 'get_time',
            label: '时间日期',
            input: {},
            status: 'done',
            content: '2026-12-19',
            startedAt: 1,
          },
          {
            id: 't2',
            name: 'fetch_url',
            label: '抓取网页',
            input: { url: 'https://a.dev' },
            status: 'done',
            content: 'ok',
            startedAt: 2,
          },
        ],
      },
    ],
  }
  const { name, blob } = await sessionToHtml(session)
  assert.ok(name.endsWith('.html') && !/[<>]/.test(name), '文件名安全化')
  const html = await blob.text()
  assert.ok(html.startsWith('<!doctype html>'), '完整文档')
  assert.ok(html.includes('data-role="user"') && html.includes('data-role="assistant"'), '消息结构')
  assert.ok(html.includes('测试 &lt;导出&gt;'), '标题转义')
  assert.ok(html.includes('<strong>加粗</strong>'), 'markdown 渲染')
  assert.ok(html.includes('思考秘密') && html.includes('<details class="think"'), '思考折叠')
  assert.ok(html.includes('时间日期') && html.includes('data-tool-cost-note') === false, '工具卡片进导出')
  assert.ok(html.includes('2 次工具往返'), '往返计数说明内嵌')
  assert.ok(!/<script src=/.test(html) && !/<link rel="stylesheet"/.test(html), '零外部资源引用（自包含）')
})

// ---------- ③ RAG 知识库摄取 ----------

test('ingest：PDF 走抽文本边车、文本走 uploads、落盘后触发重建', () => {
  const s = read('services/rag/ingest.ts')
  assert.match(s, /uploads\/.*pdf\.md|\.pdf\.md/, 'PDF 落 uploads/*.pdf.md 边车')
  assert.match(s, /uploads\/\$\{sanitize\(name\)\}/, '文本/代码按相对路径落 uploads')
  assert.match(s, /await buildIndex\(\)/, '入库即增量重建')
  assert.match(s, /no extractable text/, '扫描件 PDF 明确跳过原因')
})

test('RagExplorer：上传入口与状态行挂载', () => {
  const s = read('components/settings/MemorySettings.tsx')
  assert.match(s, /data-rag-ingest/, '入口锚点')
  assert.match(s, /webkitdirectory/, '目录上传')
  assert.match(s, /ragIngestNeedWorkspace/, '工作区未启用时前置拦截')
})

test('pdfjs-dist 进入依赖且 worker 用 ?url 懒加载', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg.dependencies['pdfjs-dist'], '依赖已加')
  const s = read('services/rag/pdfText.ts')
  assert.match(s, /pdf\.worker\.min\.mjs\?url/, 'worker 独立 chunk')
  assert.match(s, /await import\('pdfjs-dist'\)/, '主库懒加载（首屏零成本）')
  assert.match(read('env.d.ts'), /\*\?url/, '?url 类型声明')
})

test('摄取键三语齐全', () => {
  for (const key of ['ragIngestFiles', 'ragIngestDone', 'ragIngestNeedWorkspace', 'exportHtmlEntry']) {
    for (const file of ['i18n/zh.ts', 'i18n/en.ts', 'i18n/zhTW.ts']) {
      assert.ok(read(file).includes(`${key}:`), `${key} 缺于 ${file}`)
    }
  }
})
