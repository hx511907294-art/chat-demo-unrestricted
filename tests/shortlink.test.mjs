import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.50 短链：客户端 createShortLink + workers-shortlink.js 白名单行为。
// Worker 是纯 ESM 默认导出 { fetch(request, env) }，Node 有 Request/Response/crypto，直接测。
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

const { normalizeShortlinkEndpoint, createShortLink, ShortlinkError } = await import(
  '../src/services/share/shortlink.ts'
)
const worker = (await import('../workers-shortlink.js')).default

const makeKV = () => {
  const map = new Map()
  return {
    map,
    async get(key) {
      return map.get(key) ?? null
    },
    async put(key, value) {
      map.set(key, value)
    },
  }
}

const ALLOWED_ORIGIN = 'https://chat-unrestricted.fur0.com'
const SHARE_URL = 'https://chat-unrestricted.fur0.com/#/share/abc?k=1'
const pasteRequest = (url, origin = ALLOWED_ORIGIN) =>
  new Request('https://short.test/api/short', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })

/* ---------- 客户端 ---------- */

test('normalizeShortlinkEndpoint：https 根地址放行，杂七杂八归空', () => {
  assert.equal(normalizeShortlinkEndpoint('https://x.workers.dev///'), 'https://x.workers.dev')
  assert.equal(normalizeShortlinkEndpoint('http://127.0.0.1:8787'), 'http://127.0.0.1:8787')
  assert.equal(normalizeShortlinkEndpoint('http://localhost:8787'), 'http://localhost:8787')
  assert.equal(normalizeShortlinkEndpoint('javascript:alert(1)'), '')
  assert.equal(normalizeShortlinkEndpoint('https://x.workers.dev/path'), '')
  assert.equal(normalizeShortlinkEndpoint(undefined), '')
})

test('createShortLink：成功拼出短链；错误映射到 ShortlinkError.message', async () => {
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ code: 'k7m2xq9' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    const short = await createShortLink('https://x.workers.dev', SHARE_URL)
    assert.equal(short, 'https://x.workers.dev/s/k7m2xq9')

    globalThis.fetch = async () => new Response('Forbidden', { status: 403 })
    await assert.rejects(
      () => createShortLink('https://x.workers.dev', SHARE_URL),
      (error) => error instanceof ShortlinkError && error.message === 'forbidden'
    )

    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'bad code!' }))
    await assert.rejects(
      () => createShortLink('https://x.workers.dev', SHARE_URL),
      (error) => error.message === 'bad-response'
    )

    await assert.rejects(
      () => createShortLink('', SHARE_URL),
      (error) => error.message === 'not-configured'
    )
    await assert.rejects(
      () => createShortLink('https://x.workers.dev', 'x'.repeat(100_001)),
      (error) => error.message === 'too-long'
    )
    globalThis.fetch = async () => {
      throw new TypeError('down')
    }
    await assert.rejects(
      () => createShortLink('https://x.workers.dev', SHARE_URL),
      (error) => error.message === 'network'
    )
  } finally {
    globalThis.fetch = realFetch
  }
})

/* ---------- Worker 白名单 ---------- */

test('worker：Origin 不在白名单的写请求 403，且不回 CORS 头', async () => {
  const response = await worker.fetch(pasteRequest(SHARE_URL, 'https://evil.example'), {
    LINKS: makeKV(),
  })
  assert.equal(response.status, 403)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null)
})

test('worker：预检 204 + 回显 Origin', async () => {
  const response = await worker.fetch(
    new Request('https://short.test/api/short', {
      method: 'OPTIONS',
      headers: { Origin: ALLOWED_ORIGIN },
    }),
    { LINKS: makeKV() }
  )
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN)
})

test('worker：白名单长链生成短码并写入 KV；GET /s 无需 Origin 直接 302', async () => {
  const kv = makeKV()
  const created = await worker.fetch(pasteRequest(SHARE_URL), { LINKS: kv })
  assert.ok(created.status === 200 || created.status === 201, `status=${created.status}`)
  const { code } = await created.json()
  assert.match(code, /^[A-Za-z0-9]{7}$/)
  assert.equal(kv.map.get(code), SHARE_URL)
  // 浏览器导航不带 Origin——必须放行
  const redirect = await worker.fetch(new Request(`https://short.test/s/${code}`), { LINKS: kv })
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('Location'), SHARE_URL)
})

test('worker：白名单外的长链一律 400（开放重定向防护）', async () => {
  const kv = makeKV()
  for (const url of [
    'https://phishing.example/chat-unrestricted.fur0.com',
    'http://chat-unrestricted.fur0.com/plain-http',
    'https://other-fur0.com/',
    `https://someone.test/s/abc1234`,
    '',
  ]) {
    const response = await worker.fetch(pasteRequest(url), { LINKS: kv })
    assert.equal(response.status, 400, url)
  }
  assert.equal(kv.map.size, 0)
})

test('worker：路径白名单——除 /api/short 与 /s/<code> 外 404；未知短码 404', async () => {
  const kv = makeKV()
  const paths = ['/', '/api/notes', '/admin', '/s/toolongcode999', '/s/ok']
  for (const path of paths) {
    const response = await worker.fetch(new Request(`https://short.test${path}`), { LINKS: kv })
    assert.equal(response.status, 404, path)
  }
})

test('worker：缺 KV 绑定报 500 而不是静默成功', async () => {
  const created = await worker.fetch(pasteRequest(SHARE_URL), {})
  assert.equal(created.status, 500)
  const read = await worker.fetch(new Request('https://short.test/s/abc1234'), {})
  assert.equal(read.status, 500)
})

test('worker：坏 JSON / 超长体拒掉', async () => {
  const kv = makeKV()
  const bad = await worker.fetch(
    new Request('https://short.test/api/short', {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN },
      body: 'not json',
    }),
    { LINKS: kv }
  )
  assert.equal(bad.status, 400)
  const huge = await worker.fetch(
    new Request('https://short.test/api/short', {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN },
      body: JSON.stringify({ url: `https://enclosed.cc/${'a'.repeat(102_000)}` }),
    }),
    { LINKS: kv }
  )
  assert.equal(huge.status, 413)
})
