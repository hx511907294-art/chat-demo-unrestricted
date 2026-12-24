// 2.7.74 回归锁：issue #25——酒馆工具轮正文去重 + write_workspace_file 追加模式
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const src = new URL('src/', root)
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src.href) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const target = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith(src.href) && url.endsWith('.txt')) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}` }
    }
    return next(url, context)
  },
})
const storage = new Map()
globalThis.localStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() { return storage.size },
}
globalThis.window = globalThis
globalThis.window.location = { origin: 'https://x.dev', pathname: '/' }
globalThis.__API_ORIGIN__ = 'https://api.deepseek.com'

const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const replyMod = await import('../src/services/chat/reply.ts')
const wsStore = await import('../src/services/workspace/store.ts')
const wsTools = await import('../src/services/agent/workspaceTools.ts')

const { countAnswerChars, dropTavernDraftPrefix } = replyMod
const writeTool = wsTools.WORKSPACE_TOOLS.find((t) => t.id === 'write_workspace_file')

const mkReply = (blocks) => ({ id: 'r1', role: 'assistant', blocks, status: 'done', stopReason: 'end_turn', prefix: true, model: null, createdAt: 0 })
const texts = (r) => r.blocks.filter((b) => b.type === 'text' && !b.isTemplate).map((b) => b.text)

test('countAnswerChars 只计正文块：模板提示不计入', () => {
  const r = mkReply([
    { type: 'thinking', thinking: '思考' },
    { type: 'text', text: '一二三' },
    { type: 'text', isTemplate: true, text: '服务端提示文案' },
    { type: 'text', text: '四五' },
  ])
  assert.equal(countAnswerChars(r), 5)
})

test('工具轮重复正文：剥掉草稿前缀，只留工具后的最终版', () => {
  const draft = '她推开木门，烛火摇曳。'
  const final = '她推开木门，烛火摇曳。屋里没有人。'
  const r = mkReply([
    { type: 'thinking', thinking: '要不要记笔记' },
    { type: 'text', text: draft },
    { type: 'text', text: final },
  ])
  const out = dropTavernDraftPrefix(r, draft.length)
  assert.notEqual(out, r, '应产生新对象（确有裁剪）')
  assert.deepEqual(texts(out), [final], '两份粘一起 → 只留最后一版')
  assert.equal(out.blocks[0].type, 'thinking', '思考块不动')
})

test('工具后续写没有新正文：保留草稿原样，绝不裁空', () => {
  const draft = '完整的角色扮演回复。'
  const r = mkReply([{ type: 'text', text: draft }])
  const out = dropTavernDraftPrefix(r, draft.length)
  assert.equal(out, r, '无新增内容时原样返回同一对象')
})

test('裁剪跨块：切断点落在块中间，剩余块与元数据保持', () => {
  const r = mkReply([
    { type: 'text', text: 'AAAA' },
    { type: 'text', text: 'BBBB', citations: [{ url: 'https://x.dev' }] },
    { type: 'text', text: 'CCC' },
  ])
  const out = dropTavernDraftPrefix(r, 6) // 前 6 字符 = 'AAAA' + 'BB'
  assert.deepEqual(texts(out), ['BB', 'CCC'])
  assert.equal(out.blocks[0].citations, undefined, '被切块的旧引用偏移失效，不带走')
})

test('模板提示块不参与裁剪，即使前缀全是模板', () => {
  const r = mkReply([
    { type: 'text', isTemplate: true, text: '提示' },
    { type: 'text', text: '正文A' },
    { type: 'text', text: '正文B' },
  ])
  const out = dropTavernDraftPrefix(r, 3)
  assert.deepEqual(texts(out), ['正文B'])
  assert.equal(out.blocks[0].isTemplate, true, '模板块原样保留')
})

test('draftChars<=0 时直接原样返回', () => {
  const r = mkReply([{ type: 'text', text: 'x' }])
  assert.equal(dropTavernDraftPrefix(r, 0), r)
})

test('write_workspace_file schema：mode 枚举 overwrite/append 且非必填', () => {
  const mode = writeTool.inputSchema.properties.mode
  assert.ok(mode, 'schema 应新增 mode 字段')
  assert.deepEqual(mode.enum, ['overwrite', 'append'])
  assert.ok(!writeTool.inputSchema.required.includes('mode'), '缺省仍是覆盖写入')
})

test('append：文件不存在时新建，存在时原样拼接不插换行', async () => {
  const r1 = await writeTool.run({ path: 'notes/log.md', content: '# log\n', mode: 'append' })
  assert.equal(r1.isError, undefined)
  assert.match(r1.content, /已创建/)
  const r2 = await writeTool.run({ path: 'notes/log.md', content: '- 事件一\n', mode: 'append' })
  assert.match(r2.content, /追加 6 字符/)
  const r3 = await writeTool.run({ path: 'notes/log.md', content: '- 事件二\n', mode: 'append' })
  assert.match(r3.content, /现共 18 字符/)
  const file = wsStore.readWorkspaceFile('notes/log.md')
  assert.equal(file.content, '# log\n- 事件一\n- 事件二\n', '顺序拼接，工具不擅自插分隔符')
})

test('缺省与 overwrite 保持覆盖语义；二进制拒绝追加', async () => {
  await writeTool.run({ path: 'notes/log.md', content: '覆盖后的全部内容' })
  assert.equal(wsStore.readWorkspaceFile('notes/log.md').content, '覆盖后的全部内容')
  const bin = wsStore.saveWorkspaceFile('img/logo.bin', { bytes: new Uint8Array([0, 1, 2, 0, 255]), mime: 'application/octet-stream' })
  assert.equal(bin.ok, true)
  const r = await writeTool.run({ path: 'img/logo.bin', content: '追加文本', mode: 'append' })
  assert.equal(r.isError, true, '二进制文件追加应报错')
  assert.match(r.content, /二进制/)
})

test('store.ts 接线：草稿长度在工具轮入口记录，去重先于 response 正则', () => {
  const store = read('src/services/chat/store.ts')
  const recordAt = store.indexOf('tavernDraftChars = countAnswerChars(reply)')
  const toolBranch = store.indexOf('const originalContent = continuation.content()')
  const trimAt = store.indexOf('dropTavernDraftPrefix(reply, tavernDraftChars)')
  const regexAt = store.indexOf('reply = transformTavernReply(')
  assert.ok(recordAt > toolBranch && toolBranch > 0, '入口处记录草稿长度')
  assert.ok(trimAt > 0 && trimAt < regexAt, '去重必须在 response 正则之前')
})
