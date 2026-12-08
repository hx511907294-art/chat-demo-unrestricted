/**
 * 短链服务客户端（2.7.50）：配合 workers-shortlink.js 部署的 Cloudflare Worker。
 * 只走白名单设计——Worker 侧校验 Origin 与长链前缀，这里只负责调用与结果校验。
 */

/** 默认短链服务：作者部署的 https://short.fur0.com（代码见仓库 workers-shortlink.js） */
export const DEFAULT_SHARE_SHORTLINK_ENDPOINT = 'https://short.fur0.com'

/** 归一化短链服务地址：必须 https（本机调试放行 http://127.0.0.1|localhost）；非法返回 '' */
export const normalizeShortlinkEndpoint = (value: unknown): string => {
  if (typeof value !== 'string') {
    return ''
  }
  const trimmed = value.trim().replace(/\/+$/, '')
  if (/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/i.test(trimmed)) {
    return trimmed
  }
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(trimmed)) {
    return trimmed
  }
  return ''
}

const CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/
const MAX_LONG_URL_CHARS = 100_000

export class ShortlinkError extends Error {}

/** 请求短链：成功返回完整短链接 `${endpoint}/s/<code>`；失败抛 ShortlinkError（消息可映射到 toast） */
export const createShortLink = async (endpoint: string, longUrl: string): Promise<string> => {
  const base = normalizeShortlinkEndpoint(endpoint)
  if (base === '') {
    throw new ShortlinkError('not-configured')
  }
  if (longUrl.length > MAX_LONG_URL_CHARS) {
    throw new ShortlinkError('too-long')
  }
  let response: Response
  try {
    response = await fetch(`${base}/api/short`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: longUrl }),
    })
  } catch {
    throw new ShortlinkError('network')
  }
  if (!response.ok) {
    throw new ShortlinkError(response.status === 403 ? 'forbidden' : `http-${response.status}`)
  }
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new ShortlinkError('bad-response')
  }
  const code =
    typeof data === 'object' && data !== null && typeof (data as { code?: unknown }).code === 'string'
      ? (data as { code: string }).code
      : ''
  if (!CODE_PATTERN.test(code)) {
    throw new ShortlinkError('bad-response')
  }
  return `${base}/s/${code}`
}
