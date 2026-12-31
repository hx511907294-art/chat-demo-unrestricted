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

const created = []

/** 注入的假 Worker：记录创建、postMessage 与 terminate 次数，按 plan 脚本回消息 */
class FakeWorker {
  static throwOnPost = false
  static plan = (worker) => {
    worker.onmessage?.({
      data: { type: 'done', code: 0, files: {}, removed: [], timedOut: false, aborted: false },
    })
  }

  constructor(url, options) {
    this.url = String(url)
    this.options = options
    this.terminated = 0
    this.sent = []
    this.onmessage = null
    this.onerror = null
    created.push(this)
  }

  postMessage(message) {
    if (FakeWorker.throwOnPost) {
      throw new DOMException('could not be cloned', 'DataCloneError')
    }
    this.sent.push(message)
    const plan = FakeWorker.plan
    queueMicrotask(() => plan(this, message))
  }

  terminate() {
    this.terminated += 1
  }
}

globalThis.Worker = FakeWorker

const { nodeRuntimeMode, runNode } = await import('../src/services/nanovm/nodeRuntime.ts')

const reset = (t) => {
  created.length = 0
  FakeWorker.throwOnPost = false
  FakeWorker.plan = (worker) => {
    worker.onmessage?.({
      data: { type: 'done', code: 0, files: {}, removed: [], timedOut: false, aborted: false },
    })
  }
  t.after(() => {
    FakeWorker.throwOnPost = false
  })
}

/** 每个 Worker 恰好 terminate 一次，并且不再挂着消息回调 */
const assertNoLeakedWorkers = (expected) => {
  assert.equal(created.length, expected)
  for (const worker of created) {
    assert.equal(worker.terminated, 1, `worker ${worker.url} terminated ${worker.terminated}x`)
    assert.equal(worker.onmessage, null)
    assert.equal(worker.onerror, null)
  }
}

test('mode probe terminates the worker it created', (t) => {
  reset(t)
  assert.equal(nodeRuntimeMode(), 'worker')
  assert.equal(nodeRuntimeMode(), 'worker')
  assertNoLeakedWorkers(1)
})

test('successful runs do not leak workers', async (t) => {
  reset(t)
  // 假 Worker 不执行代码：按真实顺序先推 stdout 再推 done，验证收尾前消息照常转发
  FakeWorker.plan = (worker) => {
    worker.onmessage?.({ data: { type: 'stdout', text: 'from-worker\n' } })
    worker.onmessage?.({
      data: { type: 'done', code: 0, files: {}, removed: [], timedOut: false, aborted: false },
    })
  }
  const out = []
  for (let index = 0; index < 5; index += 1) {
    const result = await runNode({
      code: 'console.log("hi")',
      onStdout: (text) => out.push(text),
    })
    assert.deepEqual(result, { code: 0, files: {}, removed: [], timedOut: false, aborted: false })
  }
  assert.equal(out.join(''), 'from-worker\n'.repeat(5))
  assert.equal(created.every((worker) => worker.sent[0]?.type === 'run'), true)
  assertNoLeakedWorkers(5)
})

test('runtime errors after output still terminate the worker', async (t) => {
  reset(t)
  FakeWorker.plan = (worker) => {
    worker.onmessage?.({ data: { type: 'stdout', text: 'partial\n' } })
    worker.onmessage?.({ data: { type: 'error', message: 'boom' } })
  }
  const out = []
  const err = []
  const result = await runNode({
    code: 'console.log("partial")',
    onStdout: (text) => out.push(text),
    onStderr: (text) => err.push(text),
  })
  assert.equal(result.code, 1)
  assert.equal(out.join(''), 'partial\n')
  assert.match(err.join(''), /运行时错误：boom/)
  assertNoLeakedWorkers(1)
})

test('worker that dies before the first frame falls back and is terminated', async (t) => {
  reset(t)
  FakeWorker.plan = (worker) => {
    worker.onerror?.({ message: 'script load failed' })
  }
  const out = []
  const result = await runNode({ code: 'console.log("main-thread-ok")', onStdout: (text) => out.push(text) })
  assert.equal(result.code, 0)
  assert.equal(out.join(''), 'main-thread-ok\n')
  assertNoLeakedWorkers(1)
})

test('postMessage clone failure falls back and is terminated', async (t) => {
  reset(t)
  FakeWorker.throwOnPost = true
  const out = []
  const result = await runNode({ code: 'console.log("main-thread-ok")', onStdout: (text) => out.push(text) })
  assert.equal(result.code, 0)
  assert.equal(out.join(''), 'main-thread-ok\n')
  assertNoLeakedWorkers(1)
})

test('aborting a run terminates the worker exactly once', async (t) => {
  reset(t)
  FakeWorker.plan = () => undefined
  const controller = new AbortController()
  const pending = runNode({ code: 'console.log("never")', signal: controller.signal })
  controller.abort()
  const result = await pending
  assert.deepEqual(result, { code: 130, files: {}, removed: [], timedOut: false, aborted: true })
  assertNoLeakedWorkers(1)
})
