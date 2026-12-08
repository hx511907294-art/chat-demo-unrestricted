/**
 * 参考首跳摘录 —— 移植自 helm-d（AGPL-3.0 © ADWMC）
 * https://github.com/ADWMC/helm-d · packages/helmd/src/reference-preview.ts
 *
 * 上游在装配时投递一小段"首跳"摘录：即使模型从不选读参考工具也在上下文里；
 * 它是上下文，不是 read_reference 的回执。浏览器适配：数据源换成
 * public/helm-references.json 的 docs/routes（生成脚本产物），路由匹配从上游
 * router.js 的 matchRoute 换成 signal 关键词包含 + 标题检索的等价启发。
 * 摘录窗口（前 32 行 / 2600 字符）与提示文案逐字保留。
 */

export const REFERENCE_RELEVANT_RE =
  /apk|安卓|android|elf|\.so\b|\bpe\b|\.exe\b|壳|packer|upx|vmp|逆向|reverse|脱壳|样本|二进制|\bjar\b|forge|fabric|frida|hook|插桩/i

type PreviewDoc = { path: string; title: string; text: string }
type PreviewRoute = { signal: string; refs: string[] }

/** 摘录窗口：前 32 行，截 2600 字符（上游逐字）。 */
export function excerptReference(text: string): string {
  return text.split(/\r?\n/).slice(0, 32).join('\n').slice(0, 2600)
}

/** 命中判定：上游 relevance 正则的浏览器等价。 */
export function isRelevantHint(hint: string): boolean {
  return REFERENCE_RELEVANT_RE.test(String(hint ?? ''))
}

/** 找首跳参考：先按路由 signal 包含匹配，再按标题/路径关键词；都没有返回 undefined。 */
export function firstReference(
  hint: string,
  docs: PreviewDoc[],
  routes: PreviewRoute[]
): string | undefined {
  const lower = String(hint ?? '').toLowerCase()
  for (const route of routes) {
    const tokens = route.signal
      .toLowerCase()
      .split(/[\s/、,，]+/)
      .filter((t) => t.length >= 2)
    if (tokens.length > 0 && tokens.some((t) => lower.includes(t)) && route.refs.length > 0) {
      return route.refs[0]
    }
  }
  const words = lower.split(/\s+/).filter((w) => w.length >= 3)
  const byTitle = docs.find(
    (d) =>
      words.some((w) => d.title.toLowerCase().includes(w) || d.path.toLowerCase().includes(w)) ||
      (lower.length >= 2 && d.path.toLowerCase().includes(lower.slice(0, 12)))
  )
  return byTitle?.path
}

/**
 * 首跳预览文本（上游 referencePreview 的浏览器版）：不相关或找不到返回 undefined。
 * 提示语保留上游语义：仅开头，不等于完整阅读或证据；需要完整方法时读全文。
 */
export function referencePreviewFor(
  hint: string,
  docs: PreviewDoc[],
  routes: PreviewRoute[]
): string | undefined {
  if (!isRelevantHint(hint)) {
    return undefined
  }
  const path = firstReference(hint, docs, routes)
  if (!path) {
    return undefined
  }
  const doc = docs.find((d) => d.path === path)
  if (!doc?.text?.trim()) {
    return undefined
  }
  const excerpt = excerptReference(doc.text)
  return `参考预览（${path}；仅开头，不等于完整阅读或证据）：\n${excerpt}\n需要完整方法时在参考库检索全文，或让助手按路径继续读：${path}`
}
