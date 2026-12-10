// 2.7.56 无 Worker 版加密分享：AES-GCM 往返 + 自包含 URL 编解码 + 深链解析
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const src = new URL('../src/', import.meta.url)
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
})

const { encryptShare, decryptShare, newShareKey, buildEncryptedShareUrl, parseDecryptLink, SHARE_URL_LIMIT } =
  await import('../src/services/telegram/share.ts')

const b64ToBytes = (text) => {
  const pad = text.replace(/-/g, '+').replace(/_/g, '/')
  return new Uint8Array(Buffer.from(pad, 'base64'))
}

test('encryptShare/decryptShare：中文长文往返一致', async () => {
  const key = b64ToBytes(await newShareKey())
  const text = '深度思考结果：\n1. 第一步——`nmap -sV target`\n2. 第二步…' + '尾'.repeat(500)
  const cipher = await encryptShare(text, key)
  assert.ok(!cipher.includes('nmap'))
  assert.equal(await decryptShare(cipher, key), text)
})

test('错误密钥解密抛错（GCM 认证）', async () => {
  const key = b64ToBytes(await newShareKey())
  const wrong = b64ToBytes(await newShareKey())
  const cipher = await encryptShare('secret payload', key)
  await assert.rejects(() => decryptShare(cipher, wrong))
})

test('buildEncryptedShareUrl → parseDecryptLink → 本地还原：全链路零网络', async () => {
  const text = '🔐 自包含分享：密文与密钥都在 # 片段里，任何服务器都看不到。'
  const result = await buildEncryptedShareUrl(text, 'https://chat-unrestricted.fur0.com/')
  assert.equal(result.ok, true)
  assert.ok(result.url.startsWith('https://chat-unrestricted.fur0.com/?tgdec=1#k='))
  assert.ok(result.url.includes('&e='))
  const qIdx = result.url.indexOf('?')
  const hIdx = result.url.indexOf('#')
  const target = parseDecryptLink(result.url.slice(qIdx + 1, hIdx), result.url.slice(hIdx))
  assert.ok(target)
  assert.equal(target.ref, '')
  assert.ok(target.key && target.embedded)
  assert.equal(await decryptShare(target.embedded, b64ToBytes(target.key)), text)
})

test('超长内容拒绝（too-long）', async () => {
  const huge = 'x'.repeat(SHARE_URL_LIMIT)
  const result = await buildEncryptedShareUrl(huge, 'https://example.com/')
  assert.deepEqual(result, { ok: false, reason: 'too-long' })
})

test('parseDecryptLink：新式片段/旧式 ref/非法输入', () => {
  assert.deepEqual(parseDecryptLink('tgdec=1', '#k=K&e=E'), { ref: '', key: 'K', embedded: 'E' })
  assert.deepEqual(parseDecryptLink('tgdec=1&ref=abc', '#k=K'), { ref: 'abc', key: 'K', embedded: null })
  assert.equal(parseDecryptLink('tgdec=1', '#k=K'), null)
  assert.equal(parseDecryptLink('', '#k=K&e=E'), null)
})
