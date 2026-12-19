/**
 * PDF 抽文本（2.7.70 RAG 增强）：pdf.js 懒加载——worker 与主包都只在
 * 用户真正上传 PDF 时进入网络/内存，首屏零成本。
 * 提取按页拼接，行尾用 hasEOL 还原换行，供 chunkText 按行分块。
 */
let workerReady = false

const ensureWorker = async (): Promise<typeof import('pdfjs-dist')> => {
  const pdfjs = await import('pdfjs-dist')
  if (!workerReady) {
    const url = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    pdfjs.GlobalWorkerOptions.workerSrc = url
    workerReady = true
  }
  return pdfjs
}

/** 单个 PDF 的纯文本；空文档返回空串（调用方按跳过处理） */
export const pdfToText = async (data: ArrayBuffer): Promise<string> => {
  const pdfjs = await ensureWorker()
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  try {
    const pages: string[] = []
    for (let page = 1; page <= doc.numPages; page += 1) {
      const content = await (await doc.getPage(page)).getTextContent()
      let line = ''
      const lines: string[] = []
      for (const item of content.items) {
        if (!('str' in item)) {
          continue
        }
        line += item.str
        if (item.hasEOL) {
          lines.push(line)
          line = ''
        }
      }
      if (line !== '') {
        lines.push(line)
      }
      pages.push(lines.join('\n'))
    }
    return pages.join('\n\n').trim()
  } finally {
    await task.destroy()
  }
}
