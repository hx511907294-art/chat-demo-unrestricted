/**
 * 加密分享（2.7.56 无 Worker 版）。
 *
 * 上一版走 bot worker（/share 存密文 + savePreparedInlineMessage + shareMessage 转发），
 * 但 Cloudflare 边缘按 TLS 指纹拦死了 Telegram 服务器的 webhook 投递，运维成本大于价值，
 * 遂改为**零服务端自包含链接**（Privnote 终极形态）：
 *
 *   https://<本站>/?tgdec=1#k=<256bit密钥b64url>&e=<iv‖AES-GCM密文b64url>
 *
 * 密文与密钥全部装在 URL 的 #片段里——片段不参与任何 HTTP 请求，链接发到哪
 * （Telegram、微信、邮件都行）内容都只在打开者本机解密还原，**没有任何服务器
 * 见过明文、密文或密钥**。用户一键生成 → 自动复制 → 粘贴即分享。
 *
 * 代价与边界：
 * - URL 很长（base64 膨胀 4/3），超过 SHARE_URL_LIMIT 拒绝并提示（超长内容请导快照）；
 * - 链接即密钥，无法撤回/过期（密文不在服务器上，无从删除）——UI 文案注明；
 * - 解析端兼容旧 worker 深链（?tgdec=1&ref=…#k=…）：无 e 片段时仍尝试 /open 取回，
 *   老链接在 worker 存续期内继续可用。
 */

export const SHARE_URL_LIMIT = 120_000

const b64 = (bytes: Uint8Array): string => {
  let bin = ''
  for (const byte of bytes) {
    bin += String.fromCharCode(byte)
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const unb64 = (text: string): Uint8Array => {
  const pad = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

/** AES-256-GCM 加密：返回 iv(12B)‖ciphertext 的 base64url */
export const encryptShare = async (plaintext: string, key: Uint8Array): Promise<string> => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const subtleKey = await crypto.subtle.importKey('raw', new Uint8Array(key) as BufferSource, 'AES-GCM', false, ['encrypt'])
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) as BufferSource }, subtleKey, new TextEncoder().encode(plaintext))
  const merged = new Uint8Array(12 + sealed.byteLength)
  merged.set(iv, 0)
  merged.set(new Uint8Array(sealed), 12)
  return b64(merged)
}

/** 解密 encryptShare 的产物；认证失败抛错 */
export const decryptShare = async (sealedB64: string, key: Uint8Array): Promise<string> => {
  const merged = unb64(sealedB64)
  const subtleKey = await crypto.subtle.importKey('raw', new Uint8Array(key) as BufferSource, 'AES-GCM', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(merged.slice(0, 12)) as BufferSource },
    subtleKey,
    new Uint8Array(merged.slice(12)) as BufferSource,
  )
  return new TextDecoder().decode(plain)
}

/** 随机分享密钥（256-bit）base64url 形态 */
export const newShareKey = async (): Promise<string> => b64(crypto.getRandomValues(new Uint8Array(32)))

export type ShareLinkResult = { ok: true; url: string; bytes: number } | { ok: false; reason: 'too-long' }

/** 一键生成自包含加密链接（内容过大时拒绝，避免造出不可用的巨型 URL） */
export const buildEncryptedShareUrl = async (text: string, origin?: string): Promise<ShareLinkResult> => {
  const key = await newShareKey()
  const cipher = await encryptShare(text, unb64(key))
  const base = origin ?? (typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`)
  const url = `${base}?tgdec=1#k=${key}&e=${cipher}`
  if (url.length > SHARE_URL_LIMIT) {
    return { ok: false, reason: 'too-long' }
  }
  return { ok: true, url, bytes: cipher.length }
}

export type DecryptTarget = { ref: string; key: string | null; embedded: string | null }

/**
 * 解析解密深链：
 * - 新式：?tgdec=1#k=…&e=…（自包含，无需网络）
 * - 旧式：?tgdec=1&ref=…#k=…（ref 换密文，兼容 worker 时代链接）
 */
export const parseDecryptLink = (search: string, hash: string): DecryptTarget | null => {
  const params = new URLSearchParams(search)
  if (params.get('tgdec') !== '1') {
    return null
  }
  let key: string | null = null
  let embedded: string | null = null
  const frag = hash.replace(/^#/, '')
  for (const part of frag.split('&')) {
    if (part.startsWith('k=')) {
      key = part.slice(2)
    } else if (part.startsWith('e=')) {
      embedded = part.slice(2)
    }
  }
  const ref = params.get('ref') ?? ''
  if (embedded === null && ref === '') {
    return null
  }
  return { ref, key, embedded }
}
