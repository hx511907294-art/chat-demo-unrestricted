import { fileToContent, isWorkspaceEnabled, saveWorkspaceFile, uniqueWorkspacePath } from '../workspace/store.js'
import { buildIndex } from './index.js'
import { pdfToText } from './pdfText.js'

/**
 * 知识库摄取（2.7.70）：把「上传 PDF / Markdown / 代码目录」变成工作区里的
 * 文本文件——工作区本来就被 RAG 索引（collectDocs 的 wsp: 源），落盘即入库，
 * 不需要第二条索引链路。PDF 走 pdf.js 抽文本，落成 `uploads/<名>.pdf.md`
 * 边车文件（头部保留来源与页数，正文是分页文本）；文本/代码文件按相对路径
 * 原样落 `uploads/…`，目录上传天然保留结构。
 */

export type IngestOutcome = {
  /** 成功写入工作区的文档数 */
  saved: number
  /** 跳过的文件数（二进制、超限、重名冲突之外的坏文件） */
  skipped: number
  /** 失败原因摘要（最多几条，展示用） */
  errors: string[]
}

/** 单文件读取上限：PDF 解析在内存里做，30MB 封顶防爆 */
const MAX_FILE_BYTES = 30 * 1024 * 1024

const extOf = (name: string): string => name.split('.').pop()?.toLowerCase() ?? ''

/** 目录上传时浏览器给的相对路径（webkitRelativePath），普通上传为空串 */
const relPathOf = (file: File): string => {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? ''
  return rel && rel.includes('/') ? rel : file.name
}

const sanitize = (path: string): string =>
  path
    .split('/')
    .map((part) => part.replace(/[\\:*?"<>|]+/g, '-').replace(/^\.+/, '').trim())
    .filter(Boolean)
    .join('/')

/**
 * 摄取一批文件到工作区并触发增量重建。
 * onProgress(done, total, name) 用于 UI 进度行。
 */
export const ingestFiles = async (
  files: File[],
  onProgress?: (done: number, total: number, name: string) => void
): Promise<IngestOutcome> => {
  const outcome: IngestOutcome = { saved: 0, skipped: 0, errors: [] }
  const list = [...files]
  let done = 0
  for (const file of list) {
    done += 1
    const name = relPathOf(file)
    onProgress?.(done, list.length, name)
    if (file.size > MAX_FILE_BYTES) {
      outcome.skipped += 1
      continue
    }
    const ext = extOf(file.name)
    try {
      if (ext === 'pdf') {
        const text = await pdfToText(await file.arrayBuffer())
        if (text.trim() === '') {
          // 扫描件 / 无文本层：跳过并说明，避免往知识库里塞空文档
          outcome.skipped += 1
          outcome.errors.push(`${file.name}: no extractable text (scanned?)`)
          continue
        }
        const path = uniqueWorkspacePath(`uploads/${sanitize(name).replace(/\.pdf$/i, '')}.pdf.md`)
        const doc = `> 来源：上传 PDF「${file.name}」（${new Date().toLocaleString()} 抽取文本）\n\n${text}`
        const result = saveWorkspaceFile(path, doc, { mime: 'text/markdown' })
        if (result.ok) {
          outcome.saved += 1
        } else {
          outcome.skipped += 1
        }
        continue
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parsed = fileToContent(bytes, file.type, file.name)
      if (parsed.encoding !== 'text' || parsed.content.trim() === '') {
        outcome.skipped += 1
        continue
      }
      const path = uniqueWorkspacePath(`uploads/${sanitize(name)}`)
      const result = saveWorkspaceFile(path, parsed.content, { mime: file.type || 'text/plain' })
      if (result.ok) {
        outcome.saved += 1
      } else {
        outcome.skipped += 1
      }
    } catch (error) {
      outcome.skipped += 1
      outcome.errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 120))
    }
  }
  if (outcome.saved > 0) {
    // 落盘即触发增量重建：签名机制保证只嵌入新增/改动的文档
    await buildIndex()
  }
  return outcome
}

/** UI 前置检查：工作区没开就没有知识库底座 */
export const ingestAvailable = (): boolean => isWorkspaceEnabled()
