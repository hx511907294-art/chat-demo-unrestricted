import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.51 国密全家桶（SM2/SM3）+ RSA-OAEP-4096 + 计费口径格式化。
// SM3/SM2 正确性锁死在 GB/T 官方向量与本机 OpenSSL 4.1.1 的真实产物上：
//   - SM3("abc") 与 SM3(64×"abcd") 为 GB/T 32905 附录 A 官方向量（OpenSSL 同值）
//   - HMAC-SM3 向量为 `openssl dgst -sm3 -hmac key` 实测
//   - SM2 交叉验证向量为 `openssl dgst -sm3 -sign` 对固定密钥的真实签名（双向互验）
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
})

const sm = await import('../src/services/share/sm.ts')
const { encryptShare, decryptShare, sealShare, SHARE_ENCRYPTION_ALGORITHMS } =
  await import('../src/services/share/crypto.ts')
const pqc = await import('../src/services/share/pqc.ts')
const { formatRate, billingRates } = await import('../src/services/chat/sessionStats.ts')

const enc = new TextEncoder()
const dec = (u) => new TextDecoder().decode(u)
const hex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)))
const toHex = (u) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('')

/* ---------- SM3 官方向量 ---------- */

test('SM3 GB/T 32905 官方向量（abc / 空 / 64×abcd）', () => {
  assert.equal(
    sm.sm3Hex(enc.encode('abc')),
    '66c7f0f462eeedd9d1f2d46bdc10e4e24167c4875cf2f7a2297da02b8f4ba8e0'
  )
  assert.equal(
    sm.sm3Hex(new Uint8Array(0)),
    '1ab21d8355cfa17f8e61194831e81a8f22bec8c728fefb747ed035eb5082aa2b'
  )
  assert.equal(
    sm.sm3Hex(enc.encode('abcd'.repeat(16))),
    'debe9ff92275b8a138604889c18e5a4d6fdb70e5387e5765293dcba39c0c5732'
  )
})

test('HMAC-SM3 与 OpenSSL dgst -sm3 -hmac 实测一致', () => {
  assert.equal(
    toHex(sm.hmacSm3(enc.encode('key'), enc.encode('hello'))),
    '798a6ca374c9ac891982f87a4f4c4d60bd6cdddfe8fb0fa344393621a0c02d96'
  )
  // 长密钥（>64 字节先过 SM3 折叠）
  const longKey = enc.encode('x'.repeat(100))
  assert.equal(sm.hmacSm3(longKey, enc.encode('m')).length, 32)
})

test('HKDF-SM3 确定性与长度扩展', () => {
  const ikm = enc.encode('input key material')
  const a = sm.hkdfSm3(ikm, 'info', 32)
  const b = sm.hkdfSm3(ikm, 'info', 32)
  assert.equal(toHex(a), toHex(b))
  assert.equal(sm.hkdfSm3(ikm, 'other', 32).length, 32)
  assert.notEqual(toHex(sm.hkdfSm3(ikm, 'info', 32)), toHex(sm.hkdfSm3(ikm, 'other', 32)))
  const long = sm.hkdfSm3(ikm, 'info', 64)
  assert.equal(long.length, 64)
})

/* ---------- SM2：OpenSSL 真实签名交叉验证 ---------- */

const OPENSSL_TEST_PUB =
  '044177e6b4d37a7f9abac2b029e2d447284016ff7ce4e0fddaed2ee14effe2087194af307a44e65159d2fc7a99a2dfec0473edeab971c4feb791910d1d704630c0'
const OPENSSL_TEST_SIG =
  '3044022007e0dd7a93f631d0f745754626faf8d154b258aa51c41305e8f8d2622e42263402201ec2dedcac5bca212d9130caa3f17854412ef1cd0d76abc1182837bee669a810'
const OPENSSL_TEST_MSG = 'hello-sm2\n'

test('SM2 验签通过 OpenSSL dgst -sm3 -sign 的真实签名（双向互验之一）', () => {
  const point = sm.sm2PublicKeyToPoint(hex(OPENSSL_TEST_PUB))
  assert.equal(sm.sm2Verify(hex(OPENSSL_TEST_SIG), enc.encode(OPENSSL_TEST_MSG), point), true)
  assert.equal(sm.sm2Verify(hex(OPENSSL_TEST_SIG), enc.encode('tampered\n'), point), false)
})

test('SM2 自产签名 round-trip；坏公钥点与坏 DER 一律拒绝', () => {
  const kp = sm.sm2GenerateKeyPair()
  const scalar = sm.sm2ScalarFromSecret(kp.secret)
  const sig = sm.sm2Sign(enc.encode('message'), scalar, kp.point)
  assert.equal(sm.sm2Verify(sig, enc.encode('message'), kp.point), true)
  assert.equal(sm.sm2Verify(sig, enc.encode('Message'), kp.point), false)
  const badPub = hex(OPENSSL_TEST_PUB)
  badPub[40] ^= 0xff
  assert.throws(() => sm.sm2PublicKeyToPoint(badPub), /not on curve/)
  assert.equal(sm.sm2Verify(hex('3000'), enc.encode('message'), kp.point), false)
})

test('SM2 确定性 k：同 k 同签名（可复现），k 参与退化重试', () => {
  const kp = sm.sm2GenerateKeyPair()
  const scalar = sm.sm2ScalarFromSecret(kp.secret)
  const a = sm.sm2Sign(enc.encode('det'), scalar, kp.point, { deterministicK: 987654321n })
  const b = sm.sm2Sign(enc.encode('det'), scalar, kp.point, { deterministicK: 987654321n })
  assert.equal(toHex(a), toHex(b))
  assert.equal(sm.sm2Verify(a, enc.encode('det'), kp.point), true)
})

/* ---------- 信封集成 ---------- */

test('sm2-kem 在算法清单且非实验性；信封 round-trip 带 epk', async () => {
  assert.ok(SHARE_ENCRYPTION_ALGORITHMS.includes('sm2-kem'))
  assert.ok(SHARE_ENCRYPTION_ALGORITHMS.includes('rsa-oaep-4096'))
  const data = enc.encode('国密全家桶分享'.repeat(8))
  const { body, secret } = await encryptShare(data, 'sm2-kem')
  const envelope = JSON.parse(body)
  assert.equal(envelope.a, 'sm2-kem')
  assert.ok(typeof envelope.epk === 'string' && envelope.epk.length > 80, '临时公钥在体里')
  assert.equal(secret.length, 43, '32 字节标量的 base64url')
  const back = await decryptShare(body, secret, 'sm2-kem')
  assert.equal(dec(back), dec(data))
  // 篡改 epk：派生失败必须拒绝而不是静默解出垃圾
  const tampered = JSON.parse(body)
  tampered.epk = tampered.epk.slice(0, -2) + 'AA'
  await assert.rejects(() => decryptShare(JSON.stringify(tampered), secret, 'sm2-kem'))
})

test('rsa-oaep-4096 信封 round-trip：wk 是 512 字节封装', async () => {
  const data = enc.encode('rsa 4096 oaep sha-256')
  const { body, secret } = await encryptShare(data, 'rsa-oaep-4096')
  const envelope = JSON.parse(body)
  assert.equal(envelope.a, 'rsa-oaep-4096')
  const wk = Uint8Array.from(
    atob(envelope.wk.replace(/-/g, '+').replace(/_/g, '/'))
      .split('')
      .map((c) => c.charCodeAt(0))
  )
  assert.equal(wk.length, 512, '4096 位模数 = 512 字节密文')
  const back = await decryptShare(body, secret, 'rsa-oaep-4096')
  assert.equal(dec(back), 'rsa 4096 oaep sha-256')
})

test('SM2 签名套件：sealShare 后查看端验签通过且带公钥', async () => {
  const key = await pqc.generateSigningKey('sm2')
  assert.equal(key.a, 'sm2')
  const { body } = await sealShare(enc.encode('sm2 signed share'), 'aes-gcm', key)
  const check = await pqc.checkShareBodySignature(body)
  assert.equal(check.status, 'verified')
  assert.equal(check.algo, 'sm2')
  assert.equal(check.pk, key.pk)
  // 指纹走 SHA-256 通道，与其他套件一致
  assert.match(await pqc.keyFingerprint(key.pk), /^[0-9a-f]{16}$/)
})

/* ---------- 计费口径格式化 ---------- */

test('formatRate：语音识别秒价不再带浮点长尾', () => {
  assert.equal(formatRate(billingRates().asrPerSecond), '0.000216667')
  assert.equal(formatRate(0.78 / 3600), '0.000216667')
  assert.equal(formatRate(billingRates().ttsPerChar), '0.0003')
  assert.equal(formatRate(billingRates().searchPerCall), '0.005')
  assert.equal(formatRate(billingRates().parsePerPage), '0.0015')
  assert.equal(formatRate(0), '0')
  assert.equal(formatRate(1.5), '1.5')
  assert.ok(!formatRate(0.78 / 3600).includes('66666666'))
})
