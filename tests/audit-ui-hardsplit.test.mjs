import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.83 回归锁 [P1-3]：单行大文本硬切不能是 O(n·log n) 次子串物化
// （src/services/attachmentLargeText.ts 的 hardSplitLine）。
// 修法：权重按字符可加 → 前缀和 + 二分，不物化子串；不变量：每片 token ≤ limit、
// 不产生空片、分片文件名规则不变，且输出与旧算法逐片一致。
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

const { splitTextAttachment, textTokenWeight, splitPartName, LARGE_TEXT_TOKEN_LIMIT } =
  await import('../src/services/attachmentLargeText.ts')

const CHUNK_HEADROOM_TOKENS = 1_024

/** 去掉分片说明头，还原纯正文（头只有一行，自身不含换行） */
const bodyOf = async (file) => {
  const text = await file.text()
  return text.slice(text.indexOf('\n') + 1)
}

const chunksOf = async (files) => Promise.all(files.map((file) => bodyOf(file)))

// ---------- 旧算法（修复前实现，作为输出等价的基准） ----------

const referenceWeight = (text) => {
  let tokens = 0
  for (const char of text) {
    tokens += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(char) ? 1 : 0.25
  }
  return tokens
}

const referenceHardSplitLine = (line, limit) => {
  const chars = [...line]
  const parts = []
  let start = 0
  while (start < chars.length) {
    let low = start + 1
    let high = chars.length
    let end = Math.min(chars.length, start + 1)
    while (low <= high) {
      const mid = (low + high) >> 1
      if (referenceWeight(chars.slice(start, mid).join('')) <= limit) {
        end = mid
        low = mid + 1
      } else {
        high = mid - 1
      }
    }
    parts.push(chars.slice(start, end).join(''))
    start = end
  }
  return parts
}

const referenceSplit = (text, limit = LARGE_TEXT_TOKEN_LIMIT) => {
  const target = Math.max(1_024, limit - CHUNK_HEADROOM_TOKENS)
  const lines = text.split(/(?<=\n)/)
  const chunks = []
  let current = []
  let tokens = 0
  const flush = () => {
    if (current.length > 0) {
      chunks.push(current.join(''))
      current = []
      tokens = 0
    }
  }
  for (const line of lines) {
    if (line === '') {
      continue
    }
    const lineTokens = referenceWeight(line)
    if (lineTokens > target) {
      flush()
      for (const piece of referenceHardSplitLine(line, target)) {
        chunks.push(piece)
      }
      continue
    }
    if (tokens + lineTokens > target) {
      flush()
    }
    current.push(line)
    tokens += lineTokens
  }
  flush()
  return chunks
}

// ---------- 确定性随机 ----------

const mulberry32 = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const ALPHABET = ['a', 'b', 'z', '0', ' ', ',', '.', '中', '文', '，', '。', '　', '😀', 'é', '\t']

const randomText = (rng, length) => {
  const chars = []
  for (let index = 0; index < length; index += 1) {
    chars.push(ALPHABET[Math.floor(rng() * ALPHABET.length)])
  }
  return chars.join('')
}

// ---------- 不变量 ----------

const assertInvariants = async (files, { text, limit, name }) => {
  const target = Math.max(1_024, limit - CHUNK_HEADROOM_TOKENS)
  assert.ok(files.length > 0, '至少产出一个分片')
  assert.deepEqual(
    files.map((file) => file.name),
    files.map((_, index) => splitPartName(name, index + 1)),
    '分片文件名规则不变'
  )
  const chunks = await chunksOf(files)
  for (const [index, chunk] of chunks.entries()) {
    assert.notEqual(chunk, '', `第 ${index + 1} 片不能为空`)
    assert.ok(
      textTokenWeight(chunk) <= target,
      `第 ${index + 1} 片 token ${textTokenWeight(chunk)} 超过目标 ${target}`
    )
    assert.ok(
      textTokenWeight(await files[index].text()) <= limit,
      `第 ${index + 1} 片（含说明头）token 超过 limit ${limit}`
    )
    assert.equal(chunk.isWellFormed(), true, `第 ${index + 1} 片不能把代理对切开`)
  }
  assert.equal(chunks.join(''), text, '分片拼接后必须与原文逐字一致')
  return chunks
}

test('1 行 1M 字符（ASCII）能完成，每片 token ≤ 目标', async (t) => {
  const text = 'a'.repeat(1_000_000)
  const started = performance.now()
  const files = splitTextAttachment('big.txt', text)
  const chunks = await assertInvariants(files, { text, limit: LARGE_TEXT_TOKEN_LIMIT, name: 'big.txt' })
  const elapsed = performance.now() - started
  t.diagnostic(`1M ASCII 单行：${files.length} 片，${elapsed.toFixed(0)} ms`)
  // 目标 31744 token、每字符 0.25 token → 每片 126976 字符，1M 字符 8 片
  assert.equal(files.length, 8)
  assert.equal(chunks[0].length, 126_976)
  assert.ok(files.length <= Math.ceil(textTokenWeight(text) / 31_744) + 1, '片数上界')
})

test('1 行 1M 字符（中文，每字 1 token）能完成，每片 token ≤ 目标', async (t) => {
  const text = '中'.repeat(1_000_000)
  const started = performance.now()
  const files = splitTextAttachment('big.txt', text)
  await assertInvariants(files, { text, limit: LARGE_TEXT_TOKEN_LIMIT, name: 'big.txt' })
  t.diagnostic(`1M 中文单行：${files.length} 片，${(performance.now() - started).toFixed(0)} ms`)
  // 目标 31744 token、每字 1 token → 每片 31744 字，1M 字 32 片
  assert.equal(files.length, 32)
  assert.ok(files.length <= Math.ceil(textTokenWeight(text) / 31_744) + 1, '片数上界')
})

test('含代理对（emoji）的单行按码点切，不产生空片也不切碎字符', async () => {
  const text = '😀'.repeat(60_000) + '中'.repeat(60_000)
  const files = splitTextAttachment('emoji.txt', text)
  await assertInvariants(files, { text, limit: LARGE_TEXT_TOKEN_LIMIT, name: 'emoji.txt' })
})

test('小 limit：目标回落到 1024 token，仍然每片 ≤ limit', async () => {
  const text = 'x'.repeat(50_000)
  const files = splitTextAttachment('small.txt', text, 1_500)
  const chunks = await assertInvariants(files, { text, limit: 1_500, name: 'small.txt' })
  assert.equal(chunks[0].length, 4_096, '1024 token ÷ 0.25 = 4096 字符')
})

test('空文本与普通多行文本行为不变', async () => {
  assert.deepEqual(splitTextAttachment('empty.txt', ''), [])
  const lines = Array.from({ length: 500 }, (_, index) => `第 ${index} 行：lorem ipsum\n`)
  const text = lines.join('')
  const files = splitTextAttachment('lines.txt', text)
  assert.equal(files.length, 1, '总量远低于目标时只有一片')
  assert.equal((await bodyOf(files[0])), text)
})

test('输出与旧算法逐片一致（随机 ASCII / 中文 / emoji 混合，多种 limit）', async () => {
  const rng = mulberry32(20260831)
  for (const limit of [LARGE_TEXT_TOKEN_LIMIT, 8_192, 2_048, 1_500]) {
    for (const length of [1, 7, 300, 4_096, 20_000]) {
      const text = randomText(rng, length)
      const files = splitTextAttachment('r.txt', text, limit)
      const chunks = await chunksOf(files)
      assert.deepEqual(
        chunks,
        referenceSplit(text, limit),
        `limit=${limit} length=${length} 的分片与旧算法不一致`
      )
      await assertInvariants(files, { text, limit, name: 'r.txt' })
    }
  }
})

test('输出与旧算法逐片一致（多行 + 超长单行混合）', async () => {
  const rng = mulberry32(7)
  for (let round = 0; round < 6; round += 1) {
    const parts = []
    for (let index = 0; index < 40; index += 1) {
      const long = rng() < 0.2
      parts.push(randomText(rng, long ? 20_000 : 200))
      parts.push('\n')
    }
    const text = parts.join('')
    const limit = round % 2 === 0 ? LARGE_TEXT_TOKEN_LIMIT : 4_096
    const files = splitTextAttachment('mix.txt', text, limit)
    assert.deepEqual(await chunksOf(files), referenceSplit(text, limit), `第 ${round} 轮不一致`)
  }
})
