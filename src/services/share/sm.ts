/**
 * 国密原语：SM3 哈希（GB/T 32905-2016）+ HMAC-SM3 / HKDF-SM3 + SM2 曲线签名与密钥交换
 * （GB/T 32918 / GM/T 0003）。WebCrypto 无 SM 系列支持，按标准文本自写实现（同 sm4.ts）。
 * 曲线参数与交叉验证向量提取自本机 OpenSSL 4.1.1（`ecparam -param_enc explicit`、
 * `dgst -sm3`、`dgst -sm3 -sign`），正确性锁死在 tests/sm3-share.test.mjs。
 */

const rotl = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0

/** T_j：0≤j<16 为 79cc4519，16≤j<64 为 7a879d8a（GB/T 32905 第 4.2 节） */
const tConstant = (j: number): number => (j < 16 ? 0x79cc4519 : 0x7a879d8a) >>> 0

const ff = (j: number, x: number, y: number, z: number): number =>
  j < 16 ? (x ^ y ^ z) >>> 0 : ((x & y) | (x & z) | (y & z)) >>> 0

const gg = (j: number, x: number, y: number, z: number): number =>
  j < 16 ? (x ^ y ^ z) >>> 0 : ((x & y) | (~x & z)) >>> 0

/** P_0(X) = X ⊕ X<<<9 ⊕ X<<<17；P_1(X) = X ⊕ X<<<15 ⊕ X<<<23 */
const p0 = (x: number): number => (x ^ rotl(x, 9) ^ rotl(x, 17)) >>> 0
const p1 = (x: number): number => (x ^ rotl(x, 15) ^ rotl(x, 23)) >>> 0

/** IV（GB/T 32905 第 4.4 节） */
const IV = [
  0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600, 0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e,
]

const compress = (v: number[], block: Uint8Array): void => {
  const w = new Array<number>(68)
  for (let i = 0; i < 16; i += 1) {
    const p = i * 4
    w[i] = ((block[p] << 24) | (block[p + 1] << 16) | (block[p + 2] << 8) | block[p + 3]) >>> 0
  }
  for (let j = 16; j < 68; j += 1) {
    w[j] = (p1((w[j - 16] ^ w[j - 9] ^ rotl(w[j - 3], 15)) >>> 0) ^ rotl(w[j - 13], 7) ^ w[j - 6]) >>> 0
  }
  let [a, b, c, d, e, f, g, h] = v
  for (let j = 0; j < 64; j += 1) {
    const ss1 = rotl((rotl(a, 12) + e + rotl(tConstant(j), j % 32)) >>> 0, 7)
    const ss2 = (ss1 ^ rotl(a, 12)) >>> 0
    const tt1 = (ff(j, a, b, c) + d + ss2 + (w[j] ^ w[j + 4])) >>> 0
    const tt2 = (gg(j, e, f, g) + h + ss1 + w[j]) >>> 0
    d = c
    c = rotl(b, 9)
    b = a
    a = tt1
    h = g
    g = rotl(f, 19)
    f = e
    e = p0(tt2)
  }
  v[0] = (v[0] ^ a) >>> 0
  v[1] = (v[1] ^ b) >>> 0
  v[2] = (v[2] ^ c) >>> 0
  v[3] = (v[3] ^ d) >>> 0
  v[4] = (v[4] ^ e) >>> 0
  v[5] = (v[5] ^ f) >>> 0
  v[6] = (v[6] ^ g) >>> 0
  v[7] = (v[7] ^ h) >>> 0
}

/** GB/T 32905 第 5.2 节填充：0x80、补零、8 字节大端比特长度；逐 64 字节块压缩 */
export const sm3 = (message: Uint8Array): Uint8Array => {
  const bitLen = message.length * 8
  const pad = (56 - ((message.length + 1) % 64)) % 64
  const total = message.length + 1 + pad + 8
  const padded = new Uint8Array(total)
  padded.set(message)
  padded[message.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(total - 8, Math.floor(bitLen / 0x1_0000_0000))
  view.setUint32(total - 4, bitLen >>> 0)
  const v = IV.slice()
  for (let offset = 0; offset < total; offset += 64) {
    compress(v, padded.subarray(offset, offset + 64))
  }
  const out = new Uint8Array(32)
  const oview = new DataView(out.buffer)
  for (let i = 0; i < 8; i += 1) {
    oview.setUint32(i * 4, v[i])
  }
  return out
}

export const sm3Hex = (message: Uint8Array): string =>
  [...sm3(message)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** HMAC-SM3（RFC 2104 结构、分组 64 字节） */
export const hmacSm3 = (key: Uint8Array, data: Uint8Array): Uint8Array => {
  const blockSize = 64
  let k = key
  if (k.length > blockSize) {
    k = sm3(k)
  }
  const ipad = new Uint8Array(blockSize)
  const opad = new Uint8Array(blockSize)
  for (let i = 0; i < blockSize; i += 1) {
    const byte = i < k.length ? k[i] : 0
    ipad[i] = byte ^ 0x36
    opad[i] = byte ^ 0x5c
  }
  const inner = new Uint8Array(ipad.length + data.length)
  inner.set(ipad)
  inner.set(data, ipad.length)
  const outer = new Uint8Array(opad.length + 32)
  outer.set(opad)
  outer.set(sm3(inner), opad.length)
  return sm3(outer)
}

/** HKDF（RFC 5869）换 SM3 原语：空盐 extract + info/counter expand */
export const hkdfSm3 = (ikm: Uint8Array, info: string, lengthBytes = 32): Uint8Array => {
  const prk = hmacSm3(new Uint8Array(32), ikm)
  const infoBytes = new TextEncoder().encode(info)
  const out = new Uint8Array(lengthBytes)
  let offset = 0
  let previous: Uint8Array = new Uint8Array(0)
  for (let counter = 1; offset < lengthBytes; counter += 1) {
    const input = new Uint8Array(previous.length + infoBytes.length + 1)
    input.set(previous)
    input.set(infoBytes, previous.length)
    input[input.length - 1] = counter
    previous = hmacSm3(prk, input)
    const take = Math.min(previous.length, lengthBytes - offset)
    out.set(previous.subarray(0, take), offset)
    offset += take
  }
  return out
}

/* ---------------- SM2 曲线（sm2p256v1，参数提取自 OpenSSL explicit 输出） ---------------- */

export const SM2_P = 0xfffffffeffffffffffffffffffffffffffffffff00000000ffffffffffffffffn
export const SM2_A = 0xfffffffeffffffffffffffffffffffffffffffff00000000fffffffffffffffcn
export const SM2_B = 0x28e9fa9e9d9f5e344d5a9e4bcf6509a7f39789f515ab8f92ddbcbd414d940e93n
export const SM2_N = 0xfffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123n
export const SM2_GX = 0x32c4ae2c1f1981195f9904466a39c9948fe30bbff2660be1715a4589334c74c7n
export const SM2_GY = 0xbc3736a2f4f6779c59bdcee36b692153d0a9877cc62a474002df32e52139f0a0n

export type Sm2Point = { x: bigint; y: bigint } | null

const mod = (value: bigint, m: bigint): bigint => {
  const r = value % m
  return r >= 0n ? r : r + m
}

const invMod = (value: bigint, m: bigint): bigint => {
  let [oldR, r] = [mod(value, m), m]
  let [oldS, s] = [1n, 0n]
  while (r !== 0n) {
    const quotient = oldR / r
    ;[oldR, r] = [r, oldR - quotient * r]
    ;[oldS, s] = [s, oldS - quotient * s]
  }
  if (oldR !== 1n) {
    throw new Error('not invertible')
  }
  return mod(oldS, m)
}

const addPoint = (p1p: Sm2Point, p2p: Sm2Point): Sm2Point => {
  if (p1p === null) {
    return p2p
  }
  if (p2p === null) {
    return p1p
  }
  let lambda: bigint
  if (p1p.x === p2p.x) {
    if (mod(p1p.y + p2p.y, SM2_P) === 0n) {
      return null
    }
    lambda = mod((3n * p1p.x * p1p.x + SM2_A) * invMod(2n * p1p.y, SM2_P), SM2_P)
  } else {
    lambda = mod((p2p.y - p1p.y) * invMod(p2p.x - p1p.x, SM2_P), SM2_P)
  }
  const x = mod(lambda * lambda - p1p.x - p2p.x, SM2_P)
  return { x, y: mod(lambda * (p1p.x - x) - p1p.y, SM2_P) }
}

const multiply = (point: Sm2Point, scalar: bigint): Sm2Point => {
  let result: Sm2Point = null
  let addend = point
  let k = mod(scalar, SM2_N)
  while (k > 0n) {
    if (k & 1n) {
      result = addPoint(result, addend)
    }
    addend = addPoint(addend, addend)
    k >>= 1n
  }
  return result
}

const G: Sm2Point = { x: SM2_GX, y: SM2_GY }

const toBytes32 = (value: bigint): Uint8Array => {
  const out = new Uint8Array(32)
  let v = value
  for (let i = 31; i >= 0; i -= 1) {
    out[i] = Number(v & 0xffn)
    v >>= 8n
  }
  return out
}

const fromBytes = (bytes: Uint8Array): bigint => {
  let v = 0n
  for (const byte of bytes) {
    v = (v << 8n) | BigInt(byte)
  }
  return v
}

const concatBytes = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** 默认签名实体 ID（GM/T 0003 约定 "1234567812345678"，OpenSSL 同值） */
export const SM2_DEFAULT_ID = '1234567812345678'

/** Z_A = SM3(ENTL‖ID‖a‖b‖Gx‖Gy‖Px‖Py)（GB/T 32918.2 第 5.5 节） */
export const sm2Z = (publicKey: Sm2Point, id: string = SM2_DEFAULT_ID): Uint8Array => {
  if (publicKey === null) {
    throw new Error('invalid public key')
  }
  const idBytes = new TextEncoder().encode(id)
  const entl = new Uint8Array(2)
  const bits = idBytes.length * 8
  entl[0] = (bits >>> 8) & 0xff
  entl[1] = bits & 0xff
  return sm3(
    concatBytes(
      entl,
      idBytes,
      toBytes32(SM2_A),
      toBytes32(SM2_B),
      toBytes32(SM2_GX),
      toBytes32(SM2_GY),
      toBytes32(publicKey.x),
      toBytes32(publicKey.y)
    )
  )
}

export type Sm2KeyPair = { secret: Uint8Array; public: Uint8Array; point: Sm2Point }

export const sm2GenerateKeyPair = (): Sm2KeyPair => {
  for (;;) {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    const scalar = fromBytes(bytes)
    if (scalar > 0n && scalar < SM2_N - 1n) {
      const point = multiply(G, scalar)
      if (point !== null) {
        const publicBytes = new Uint8Array(65)
        publicBytes[0] = 4
        publicBytes.set(toBytes32(point.x), 1)
        publicBytes.set(toBytes32(point.y), 33)
        return { secret: toBytes32(scalar), public: publicBytes, point }
      }
    }
  }
}

export const sm2PublicKeyToPoint = (bytes: Uint8Array): Sm2Point => {
  if (bytes.length !== 65 || bytes[0] !== 4) {
    throw new Error('invalid sm2 public key')
  }
  const point: Sm2Point = { x: fromBytes(bytes.subarray(1, 33)), y: fromBytes(bytes.subarray(33, 65)) }
  // 点必须在曲线上（防无效曲线攻击的最低门槛检查）
  const lhs = mod(point.y * point.y, SM2_P)
  const rhs = mod(point.x * point.x * point.x + SM2_A * point.x + SM2_B, SM2_P)
  if (lhs !== rhs) {
    throw new Error('point not on curve')
  }
  return point
}

/** 私钥字节 → 标量（签名套件只持有 secretKey 字节时用） */
export const sm2ScalarFromSecret = (secret: Uint8Array): bigint => fromBytes(secret)

/** 由私钥标量重算公钥点（签名套件只有 secretKey 时用；d·G 与生成时一致） */
export const sm2PublicFromSecret = (secret: Uint8Array): Sm2Point => {
  const point = multiply(G, fromBytes(secret))
  if (point === null) {
    throw new Error('invalid sm2 secret')
  }
  return point
}

/* ---------- DER(r,s)：与 OpenSSL `dgst -sm3 -sign` 同格式，可互验 ---------- */

const derEncode = (r: bigint, s: bigint): Uint8Array => {
  const trim = (value: bigint): Uint8Array => {
    const full = toBytes32(value)
    let start = 0
    while (start < 31 && full[start] === 0 && (full[start + 1] & 0x80) === 0) {
      start += 1
    }
    const bytes = full.subarray(start)
    return bytes[0] & 0x80 ? concatBytes(new Uint8Array([0]), bytes) : bytes
  }
  const rb = trim(r)
  const sb = trim(s)
  return concatBytes(
    new Uint8Array([0x30, 4 + rb.length + sb.length, 0x02, rb.length]),
    rb,
    new Uint8Array([0x02, sb.length]),
    sb
  )
}

const derDecode = (der: Uint8Array): { r: bigint; s: bigint } => {
  if (der.length < 8 || der[0] !== 0x30) {
    throw new Error('bad der')
  }
  const readInt = (offset: number): { value: bigint; next: number } => {
    if (der[offset] !== 0x02) {
      throw new Error('bad der')
    }
    const len = der[offset + 1]
    return { value: fromBytes(der.subarray(offset + 2, offset + 2 + len)), next: offset + 2 + len }
  }
  const first = readInt(2)
  const second = readInt(first.next)
  return { r: first.value, s: second.value }
}

/**
 * SM2 签名（GB/T 32918.2 第 6.1 节）：e=SM3(Z_A‖M)；随机 k，r=(e+x1) mod n，
 * s=(1+d)^-1·(k−r·d) mod n——由验签式 sG+(r+s)P=kG 反推，逆元在私钥 d 而非 k。
 * deterministicK 供测试复现；默认 CSPRNG。
 */
export const sm2Sign = (
  message: Uint8Array,
  secretScalar: bigint,
  publicKey: Sm2Point,
  options: { deterministicK?: bigint; id?: string } = {}
): Uint8Array => {
  const z = sm2Z(publicKey, options.id)
  const e = fromBytes(sm3(concatBytes(z, message)))
  const attempt = (): { r: bigint; s: bigint } | null => {
    let k: bigint
    if (options.deterministicK !== undefined) {
      k = mod(options.deterministicK, SM2_N - 1n) + 1n
    } else {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      k = mod(fromBytes(bytes), SM2_N - 1n) + 1n
    }
    const point = multiply(G, k)
    if (point === null) {
      return null
    }
    const r = mod(e + point.x, SM2_N)
    if (r === 0n || mod(r + k, SM2_N) === 0n) {
      return null
    }
    const s = mod(invMod(1n + secretScalar, SM2_N) * mod(k - mod(r * secretScalar, SM2_N), SM2_N), SM2_N)
    if (s === 0n) {
      return null
    }
    return { r, s }
  }
  for (;;) {
    const result = attempt()
    if (result) {
      return derEncode(result.r, result.s)
    }
    if (options.deterministicK !== undefined) {
      throw new Error('degenerate deterministic k')
    }
  }
}

export const sm2Verify = (
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Sm2Point,
  id?: string
): boolean => {
  try {
    const { r, s } = derDecode(signature)
    if (r <= 0n || r >= SM2_N || s <= 0n || s >= SM2_N) {
      return false
    }
    const z = sm2Z(publicKey, id)
    const e = fromBytes(sm3(concatBytes(z, message)))
    const t = mod(r + s, SM2_N)
    if (t === 0n) {
      return false
    }
    const point = addPoint(multiply(G, s), multiply(publicKey, t))
    if (point === null) {
      return false
    }
    return mod(e + point.x, SM2_N) === r
  } catch {
    return false
  }
}

/**
 * SM2 密钥交换（对齐 GM/T 0003.4 骨架的临时密钥对变体，与仓库 ecdh-p256 同型）：
 * 临时密钥对 → 共享点 (x2,y2) → 内容密钥 = HKDF-SM3(x2‖y2)；
 * 临时公钥（65B 非压缩点）进密文体 epk，私钥标量进链接片段。
 */
export const sm2DeriveShared = (
  ephemeralSecret: Uint8Array,
  recipientPoint: Sm2Point
): Uint8Array => {
  const shared = multiply(recipientPoint, fromBytes(ephemeralSecret))
  if (shared === null) {
    throw new Error('sm2 derive failed')
  }
  return hkdfSm3(concatBytes(toBytes32(shared.x), toBytes32(shared.y)), 'chat-demo-share/sm2-kem/v1', 32)
}
