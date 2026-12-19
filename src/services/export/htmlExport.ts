import { toMdAst } from '../markdown/parse.js'
import { loadFile } from '../chat/db.js'
import { getVisibleMessages } from '../chat/branches.js'
import type { ChatToolCall } from '../agent/types.js'
import type { Message, Session, UserMessage, AssistantMessage, FileAttachment } from '../chat/types.js'
import type { Node as MdNode } from 'mdast'

/**
 * 聊天记录导出为自包含 HTML（2.7.70）：
 * 单文件、零外链、双击即开——与加密分享链接互补（那条依赖本站托管，
 * 这条是纯静态归档，断网、换设备、塞进 U 盘都能看）。
 *
 * - 正文复用应用自己的 markdown 管线（toMdAst：GFM 表格/删除线/数学），
 *   再序列化成 HTML；所有文本转义，URL 只放行 http/https/mailto，杜绝注入。
 * - 思考、工具往返、服务端搜索过程折叠进 <details>，默认收起不干扰阅读。
 * - 图片附件内联为 dataURL（单张 >4MB 降级为占位，避免导出文件爆炸）。
 * - 页面内嵌极简交互：关键词过滤（命中高亮、隐藏未命中消息）、
 *   一键展开全部折叠、深浅色跟随系统。无框架、无外部 JS。
 */

const MAX_INLINE_IMAGE = 4 * 1024 * 1024

// ---------- markdown AST → HTML ----------

const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const safeUrl = (url: string): string => {
  const trimmed = url.trim()
  return /^(https?:|mailto:)/i.test(trimmed) ? trimmed : '#'
}

const children = (node: MdNode): string =>
  ((node as { children?: MdNode[] }).children ?? []).map(mdToHtml).join('')

const mdToHtml = (node: MdNode): string => {
  const n = node as MdNode & Record<string, unknown>
  switch (n.type) {
    case 'root':
      return children(node)
    case 'paragraph':
      return `<p>${children(node)}</p>`
    case 'heading': {
      const depth = Math.min(6, Math.max(1, Number(n.depth) || 1))
      return `<h${depth}>${children(node)}</h${depth}>`
    }
    case 'text':
      return esc(String(n.value ?? ''))
    case 'inlineCode':
      return `<code>${esc(String(n.value ?? ''))}</code>`
    case 'code':
      return `<pre><code data-lang="${esc(String(n.lang ?? ''))}">${esc(String(n.value ?? ''))}</code></pre>`
    case 'blockquote':
      return `<blockquote>${children(node)}</blockquote>`
    case 'list': {
      const items = ((n.children ?? []) as MdNode[]).map((item) => `<li>${children(item)}</li>`)
      const tag = n.ordered ? 'ol' : 'ul'
      const start = n.ordered && typeof n.start === 'number' && n.start !== 1 ? ` start="${n.start}"` : ''
      return `<${tag}${start}>${items.join('')}</${tag}>`
    }
    case 'listItem':
      return children(node)
    case 'table': {
      const rows = (n.children ?? []) as MdNode[]
      const cells = (row: MdNode, tag: string) =>
        `<tr>${(((row as { children?: MdNode[] }).children ?? []) as MdNode[])
          .map((cell) => `<${tag}>${children(cell)}</${tag}>`)
          .join('')}</tr>`
      const [head, ...body] = rows
      return `<table><thead>${head ? cells(head, 'th') : ''}</thead><tbody>${body
        .map((row) => cells(row, 'td'))
        .join('')}</tbody></table>`
    }
    case 'tableRow':
    case 'tableCell':
      return children(node)
    case 'strong':
      return `<strong>${children(node)}</strong>`
    case 'emphasis':
      return `<em>${children(node)}</em>`
    case 'delete':
      return `<del>${children(node)}</del>`
    case 'break':
      return '<br>'
    case 'thematicBreak':
      return '<hr>'
    case 'link':
      return `<a href="${safeUrl(String(n.url ?? ''))}" rel="noopener noreferrer" target="_blank">${children(node)}</a>`
    case 'image':
      return `<img src="${safeUrl(String(n.url ?? ''))}" alt="${esc(String(n.alt ?? ''))}" loading="lazy">`
    case 'citation': {
      const source = n.source as { title?: string; url?: string } | undefined
      const label = esc(source?.title || source?.url || 'source')
      const href = source?.url ? safeUrl(source.url) : '#'
      return `<sup class="cite"><a href="${href}" rel="noopener noreferrer" title="${label}">[${label.slice(0, 24)}]</a></sup>`
    }
    case 'math':
      return `<div class="math">$$${esc(String(n.value ?? ''))}$$</div>`
    case 'inlineMath':
      return `<span class="math">$${esc(String(n.value ?? ''))}$</span>`
    case 'html':
      // 导出页以安全为先：原文展示，不执行
      return `<code class="raw">${esc(String(n.value ?? ''))}</code>`
    default:
      return children(node)
  }
}

/** 会话正文 → HTML（复用应用 markdown 解析，不传 sources：引用角标按原文保留） */
export const markdownToHtml = (text: string): string =>
  mdToHtml(toMdAst(text, { sources: undefined, disableLink: false }) as unknown as MdNode)

// ---------- 附件与工具块 ----------

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

const renderAttachments = async (files: FileAttachment[] | undefined): Promise<string> => {
  if (!files || files.length === 0) {
    return ''
  }
  const parts: string[] = []
  for (const file of files) {
    if (file.isImage && file.size <= MAX_INLINE_IMAGE) {
      try {
        const blob = await loadFile(file.id)
        if (blob) {
          parts.push(
            `<img class="att" src="${await blobToDataUrl(blob)}" alt="${esc(file.name)}" loading="lazy">`
          )
          continue
        }
      } catch {
        // 落库缺失按占位处理
      }
    }
    parts.push(
      `<span class="att-chip" title="${esc(file.name)}">📎 ${esc(file.name)} (${Math.max(1, Math.round(file.size / 1024))} KB)</span>`
    )
  }
  return `<div class="atts">${parts.join('')}</div>`
}

const renderToolCalls = (calls: ChatToolCall[] | undefined): string => {
  if (!calls || calls.length === 0) {
    return ''
  }
  const items = calls
    .map((call) => {
      const status = call.status === 'error' ? '✗' : call.status === 'rejected' ? '⛔' : '✓'
      const input = JSON.stringify(call.input ?? {}, null, 1)
      const out = (call.content ?? '').slice(0, 4000)
      return `<details class="tool"><summary>${status} ${esc(call.label || call.name)}</summary><pre class="tin">${esc(input)}</pre>${
        out ? `<pre class="tout">${esc(out)}</pre>` : ''
      }</details>`
    })
    .join('')
  return `<details class="tools" open><summary>🔧 ${calls.length} 次工具往返（每轮均为完整请求）</summary>${items}</details>`
}

// ---------- 消息与页面 ----------

const renderMessage = async (message: Message): Promise<string> => {
  const time = new Date(message.createdAt).toLocaleString()
  if (message.role === 'user') {
    const user = message as UserMessage
    return `<article class="msg user" data-role="user"><header><span class="who">👤</span><time>${time}</time></header><div class="body">${markdownToHtml(user.content)}</div>${await renderAttachments(user.files)}</article>`
  }
  const reply = message as AssistantMessage
  const thinking = reply.blocks.filter((block) => block.type === 'thinking')
  const texts = reply.blocks.filter((block) => block.type === 'text')
  const serverTools = reply.blocks.filter((block) => block.type !== 'thinking' && block.type !== 'text')
  const thinkHtml =
    thinking.length > 0
      ? `<details class="think"><summary>🧠 思考过程</summary><pre>${esc(
          thinking.map((block) => ('thinking' in block ? block.thinking : '')).join('\n\n')
        )}</pre></details>`
      : ''
  const cotHtml = reply.customCot
    ? `<details class="think"><summary>🧩 注入的思维链</summary><pre>${esc(reply.customCot)}</pre></details>`
    : ''
  const serverHtml =
    serverTools.length > 0
      ? `<details class="tools"><summary>🌐 ${serverTools.length} 个服务端工具块</summary><pre>${esc(
          JSON.stringify(serverTools, null, 1).slice(0, 6000)
        )}</pre></details>`
      : ''
  const meta = [reply.model, reply.usage ? `${reply.usage.input_tokens + reply.usage.output_tokens} tok` : '']
    .filter(Boolean)
    .join(' · ')
  return `<article class="msg assistant" data-role="assistant"><header><span class="who">🤖</span>${
    meta ? `<span class="meta">${esc(meta)}</span>` : ''
  }<time>${time}</time></header>${thinkHtml}${cotHtml}${texts
    .map((block) => `<div class="body">${markdownToHtml('text' in block ? block.text : '')}</div>`)
    .join('')}${renderToolCalls(reply.toolCalls)}${serverHtml}</article>`
}

const escapeJs = (value: string): string => value.replace(/</g, '\\u003c')

const TEMPLATE = (title: string, count: number, body: string): string => `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f7f7f8;--fg:#1a1a1f;--card:#fff;--line:#e4e4e9;--dim:#8a8a94;--accent:#4f6ef7;--code:#f2f3f7;--mark:#ffe58a}
@media(prefers-color-scheme:dark){:root{--bg:#111114;--fg:#e8e8ee;--card:#1c1c22;--line:#2e2e38;--dim:#9a9aa6;--accent:#7d95ff;--code:#23232c;--mark:#7a6114}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.65 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:860px;margin:0 auto;padding:20px 16px 80px}
h1.top{font-size:20px;margin:8px 0 2px}p.sub{color:var(--dim);font-size:12.5px;margin:0 0 14px}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 18px}
.toolbar input{flex:1;min-width:180px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit}
.toolbar button{padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer;font:inherit}
.msg{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin:10px 0}
.msg.user{border-left:3px solid var(--accent)}
.msg header{display:flex;gap:10px;align-items:baseline;color:var(--dim);font-size:12px;margin-bottom:6px}
.msg header time{margin-left:auto}
.body>*:first-child{margin-top:0}.body>*:last-child{margin-bottom:0}
.body pre{background:var(--code);padding:10px 12px;border-radius:10px;overflow:auto}
.body code{background:var(--code);padding:1px 5px;border-radius:5px;font-size:13px}
.body pre code{padding:0;background:none}
.body table{border-collapse:collapse;width:100%;display:block;overflow:auto}
.body th,.body td{border:1px solid var(--line);padding:5px 9px}
blockquote{border-left:3px solid var(--line);margin:8px 0;padding:2px 12px;color:var(--dim)}
img.att{max-width:100%;border-radius:10px;margin:4px 6px 0 0}
.att-chip{display:inline-block;background:var(--code);border-radius:8px;padding:2px 9px;font-size:12.5px;margin:4px 6px 0 0}
details{margin:6px 0;font-size:13px}details summary{cursor:pointer;color:var(--dim)}
details pre{background:var(--code);padding:8px 10px;border-radius:8px;overflow:auto;white-space:pre-wrap;max-height:420px}
.tools .tool{margin-left:14px;border-left:2px solid var(--line);padding-left:10px}
.cite a{text-decoration:none;color:var(--accent)}
mark{background:var(--mark);color:inherit;border-radius:2px}
.hidden{display:none}
.foot{color:var(--dim);font-size:12px;text-align:center;margin-top:26px}
</style>
</head>
<body><div class="wrap">
<h1 class="top">${esc(title)}</h1>
<p class="sub">${count} 条消息 · 自包含导出 · ${new Date().toLocaleString()}</p>
<div class="toolbar"><input id="q" type="search" placeholder="过滤消息…"><button id="expand">展开全部折叠</button><button id="collapse">收起全部</button></div>
${body}
<p class="foot">chat-demo-unrestricted · 纯静态归档，可直接离线查看</p>
</div>
<script>
${escapeJs(`(function(){
var q=document.getElementById('q'),msgs=[].slice.call(document.querySelectorAll('.msg'));
q.addEventListener('input',function(){var k=q.value.trim().toLowerCase();
msgs.forEach(function(m){var hit=!k||m.textContent.toLowerCase().indexOf(k)>=0;m.classList.toggle('hidden',!hit);
if(k&&hit){m.querySelectorAll('.body p,.body li,summary').forEach(function(el){if(el.dataset.raw===undefined)el.dataset.raw=el.innerHTML;el.innerHTML=el.dataset.raw.replace(new RegExp('('+k.replace(/[.*+?^\${}()|[\\]\\\\]/g,'\\\\$&')+')','gi'),'<mark>$1</mark>')});}
else{m.querySelectorAll('[data-raw]').forEach(function(el){el.innerHTML=el.dataset.raw;});}});});
document.getElementById('expand').addEventListener('click',function(){document.querySelectorAll('details').forEach(function(d){d.open=true});});
document.getElementById('collapse').addEventListener('click',function(){document.querySelectorAll('details').forEach(function(d){d.open=false});});
})()`)}</script>
</body></html>`

/** 会话 → 自包含 HTML（文件名与 blob），调用方负责落盘下载 */
export const sessionToHtml = async (session: Session): Promise<{ name: string; blob: Blob }> => {
  const visible = getVisibleMessages(session)
  const body = (await Promise.all(visible.map(renderMessage))).join('\n')
  const title = session.title || 'chat'
  const html = TEMPLATE(title, visible.length, body)
  const safe = title.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'chat'
  return {
    name: `${safe}.html`,
    blob: new Blob([html], { type: 'text/html;charset=utf-8' }),
  }
}
