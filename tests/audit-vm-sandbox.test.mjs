import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      specifier.endsWith('.js') &&
      context.parentURL?.startsWith('file:')
    ) {
      const ts = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (existsSync(ts)) {
        return nextResolve(ts.href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const { executeNode } = await import('../src/services/nanovm/nodeRuntime.worker.ts')

/** 在 Node 全局上装满「Worker 全局里真实存在」的假对象，记录脚本有没有碰到它们 */
const HIDDEN_GLOBALS = [
  'indexedDB',
  'caches',
  'importScripts',
  'postMessage',
  'BroadcastChannel',
  'XMLHttpRequest',
  'WebSocket',
]

const installHiddenGlobalTraps = (t) => {
  const touched = []
  const saved = new Map()
  for (const name of HIDDEN_GLOBALS) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: new Proxy(function trap() {}, {
        get: (_target, prop) => {
          touched.push(`${name}.${String(prop)}`)
          return undefined
        },
        apply: () => {
          touched.push(`${name}()`)
        },
      }),
    })
  }
  t.after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor)
      } else {
        // 用 Reflect.deleteProperty 而不是 delete 运算符：仓库的 no-dynamic-delete 是 error
        Reflect.deleteProperty(globalThis, name)
      }
    }
  })
  return touched
}

const runScript = async (code) => {
  const out = []
  const err = []
  const outcome = await executeNode({
    code,
    scriptPath: 'index.js',
    argv: [],
    env: {},
    cwd: '/home/user',
    files: {},
    stdin: '',
    timeoutMs: 5_000,
    onStdout: (text) => out.push(text),
    onStderr: (text) => err.push(text),
  })
  return { outcome, stdout: out.join(''), stderr: err.join('') }
}

/**
 * 异步脚本的前导：挂一个会自我续期的定时器，让沙箱等到 jobs 全部 settle 再收尾。
 * jobs 结束必须打印 DONE，没打印说明有请求永远不 settle（测试会以超时失败，而不是悄悄通过）。
 */
const HOLD = `
let __finished = false
const __hold = () => { if (!__finished) { setTimeout(__hold, 20) } }
__hold()
`

const SETTLE = `
Promise.all(jobs).then(
  () => { __finished = true; console.log('DONE') },
  (error) => { __finished = true; console.log('FAILED ' + error) }
)
`

test('sandbox hides storage, messaging and raw network globals from scripts', async (t) => {
  const touched = installHiddenGlobalTraps(t)
  const { outcome, stdout } = await runScript(`
console.log([typeof indexedDB, typeof caches, typeof importScripts, typeof postMessage, typeof BroadcastChannel, typeof XMLHttpRequest, typeof WebSocket].join(','))
console.log([typeof globalThis.indexedDB, typeof globalThis.caches, typeof globalThis.importScripts, typeof globalThis.postMessage, typeof globalThis.BroadcastChannel, typeof globalThis.XMLHttpRequest, typeof globalThis.WebSocket].join(','))
console.log([typeof self.indexedDB, typeof self.postMessage, typeof globalThis.globalThis.indexedDB, typeof globalThis.globalThis.globalThis.postMessage].join(','))
console.log(['indexedDB' in globalThis, 'postMessage' in globalThis, 'fetch' in globalThis, 'self' in globalThis, 'window' in globalThis].join(','))
`)
  const lines = stdout.trim().split('\n')
  assert.equal(outcome.code, 0, stdout)
  assert.equal(lines[0], 'undefined,undefined,undefined,undefined,undefined,undefined,undefined')
  assert.equal(lines[1], 'undefined,undefined,undefined,undefined,undefined,undefined,undefined')
  assert.equal(lines[2], 'undefined,undefined,undefined,undefined')
  assert.equal(lines[3], 'false,false,true,true,false')
  assert.deepEqual(touched, [])
})

test('globalThis view keeps benign globals and sandbox bindings', async () => {
  const { outcome, stdout } = await runScript(`
console.log([
  typeof globalThis.fetch,
  globalThis.globalThis === globalThis,
  globalThis.self === globalThis,
  typeof globalThis.TextEncoder,
  typeof globalThis.URL,
  typeof globalThis.crypto,
  globalThis.console === console,
  globalThis.Buffer === Buffer,
  typeof globalThis.require,
  typeof globalThis.process,
  typeof globalThis.setTimeout,
  typeof window,
  globalThis.leaked = 1,
  globalThis.leaked
].join(','))
`)
  assert.equal(outcome.code, 0, stdout)
  assert.equal(
    stdout.trim(),
    'function,true,true,function,function,object,true,true,function,object,function,undefined,1,1'
  )
  // 脚本写 globalThis.x 只落在沙箱对象上，不污染宿主全局
  assert.equal(globalThis.leaked, undefined)
})

test('main-thread fallback exposes the same view through window', async (t) => {
  const touched = installHiddenGlobalTraps(t)
  // 模拟主线程回落：页面全局上有 window，且 window 就是真实全局
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: globalThis,
  })
  t.after(() => {
    delete globalThis.window
  })
  const { outcome, stdout } = await runScript(`
${HOLD}
const jobs = [
  window.fetch('http://192.168.0.1/').then(
    () => console.log('ALLOW'),
    (error) => console.log('BLOCK ' + error.message)
  ),
]
console.log([
  typeof window,
  typeof window.indexedDB,
  typeof window.postMessage,
  typeof window.fetch,
  window === globalThis,
  window.globalThis === globalThis,
  typeof window.TextEncoder,
  typeof window.top,
].join(','))
${SETTLE}
`)
  assert.equal(outcome.code, 0, stdout)
  const lines = stdout.trim().split('\n')
  assert.equal(lines.at(-1), 'DONE')
  assert.deepEqual(lines.slice(0, -1), [
    'object,undefined,undefined,function,true,true,function,object',
    'BLOCK NanoVM: 禁止访问本地或私有网络地址（SSRF 防御）：http://192.168.0.1/',
  ])
  assert.deepEqual(touched, [])
})

test('script-level declarations that reuse shadowed names still compile', async () => {
  const { outcome, stdout } = await runScript(`
const WebSocket = require('ws')
const { WebSocketServer } = require('ws')
const fetch = 'local fetch'
let indexedDB = 1
console.log([typeof WebSocket, typeof WebSocketServer, fetch, indexedDB].join(','))
`)
  assert.equal(outcome.code, 0, stdout)
  assert.equal(stdout.trim(), 'function,function,local fetch,1')
})

test('guarded fetch rejects loopback, private, metadata and non-http targets before any request', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    calls.push(String(input?.url ?? input))
    return new Response('should never be reached')
  })
  const targets = [
    'http://127.0.0.1:8080/x',
    'http://localhost:3000/',
    'http://[::1]:9/',
    'http://192.168.1.1/',
    'http://10.0.0.5/',
    'http://172.16.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::ffff:127.0.0.1]/',
    'http://metadata.google.internal/',
    'file:///etc/passwd',
    'data:text/plain,hi',
    'ftp://example.com/x',
  ]
  const { outcome, stdout } = await runScript(`
${HOLD}
const targets = ${JSON.stringify(targets)}
const jobs = targets.map((url) =>
  fetch(url).then(
    () => console.log('ALLOW ' + url),
    (error) => console.log('BLOCK ' + url + ' :: ' + error.message)
  )
)
${SETTLE}
`)
  assert.equal(outcome.code, 0, stdout)
  const lines = stdout.trim().split('\n')
  assert.equal(lines.at(-1), 'DONE')
  const verdicts = lines.slice(0, -1)
  assert.equal(verdicts.length, targets.length)
  for (const line of verdicts) {
    assert.match(line, /^BLOCK /, line)
  }
  assert.ok(verdicts.filter((line) => line.includes('SSRF 防御')).length >= 11, stdout)
  assert.equal(verdicts.at(-1).includes('只支持 http / https'), true, stdout)
  assert.deepEqual(calls, [])
})

test('guarded fetch still serves public http(s) requests', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    calls.push(String(input?.url ?? input))
    return new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } })
  })
  const { outcome, stdout } = await runScript(`
${HOLD}
const jobs = [
  fetch('https://example.com/ok').then((response) =>
    response.text().then((text) => console.log('GOT ' + response.status + ' ' + text + ' ' + typeof response.headers.get))
  ),
  fetch(new Request('https://example.com/req', { method: 'POST' })).then((response) =>
    response.text().then((text) => console.log('GOT ' + text))
  ),
]
${SETTLE}
`)
  assert.equal(outcome.code, 0, stdout)
  const lines = stdout.trim().split('\n')
  assert.equal(lines.at(-1), 'DONE')
  assert.deepEqual(lines.slice(0, -1), ['GOT 200 hello function', 'GOT hello'])
  assert.deepEqual(calls, ['https://example.com/ok', 'https://example.com/req'])
})

test('guarded fetch discards responses whose final URL after redirect is internal', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input?.url ?? input)
    calls.push(url)
    // 浏览器跟随 302 后的最终响应：url 是内网地址
    const response = new Response('internal secret', { status: 200 })
    Object.defineProperty(response, 'url', {
      value: 'http://127.0.0.1:8080/admin',
      configurable: true,
    })
    return response
  })
  const { outcome, stdout } = await runScript(`
${HOLD}
const jobs = [
  fetch('https://example.com/redirect').then(
    (response) => response.text().then((text) => console.log('ALLOW ' + text)),
    (error) => console.log('BLOCK ' + error.message)
  ),
]
${SETTLE}
`)
  assert.equal(outcome.code, 0, stdout)
  const lines = stdout.trim().split('\n')
  assert.equal(lines.at(-1), 'DONE')
  assert.equal(lines.length, 2, stdout)
  assert.match(lines[0], /^BLOCK NanoVM: 禁止访问本地或私有网络地址（SSRF 防御）：http:\/\/127\.0\.0\.1:8080\/admin$/)
  assert.ok(!stdout.includes('internal secret'))
  assert.deepEqual(calls, ['https://example.com/redirect'])
})

test('guarded fetch caps response bodies at 8 MB', async (t) => {
  const max = 8 * 1024 * 1024
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input?.url ?? input)
    const response = url.endsWith('/big')
      ? // 流式响应没有 content-length，必须走限流路径
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(max + 10).fill(7))
              controller.close()
            },
          })
        )
      : new Response(new Uint8Array(5).fill(1))
    Object.defineProperty(response, 'url', { value: url, configurable: true })
    return response
  })
  const { outcome, stdout } = await runScript(`
${HOLD}
const jobs = [
  fetch('https://example.com/big').then((response) =>
    response.arrayBuffer().then((buffer) => console.log('BIG ' + buffer.byteLength + ' ' + response.url))
  ),
  fetch('https://example.com/small').then((response) =>
    response.arrayBuffer().then((buffer) => console.log('SMALL ' + buffer.byteLength + ' ' + response.url))
  ),
]
${SETTLE}
`)
  assert.equal(outcome.code, 0, stdout)
  const lines = stdout.trim().split('\n')
  assert.equal(lines.at(-1), 'DONE')
  assert.deepEqual(lines.slice(0, -1), [
    `BIG ${max} https://example.com/big`,
    'SMALL 5 https://example.com/small',
  ])
})
