import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

/**
 * engine.ts 的依赖全部换成桩：只验证 disposeEngine 在「死 worker」上的超时兜底，
 * 不拉起 web-llm / zustand / i18n 那一整条链。
 */
const stubs = {
  '@mlc-ai/web-llm': `
const hooks = globalThis.__auditVm
export const prebuiltAppConfig = { model_list: [] }
export const hasModelInCache = async () => false
export const deleteModelAllInfoInCache = async () => {}
export class WebWorkerMLCEngine {
  constructor(worker, config) {
    this.worker = worker
    this.config = config
    hooks.engines.push(this)
  }
  setAppConfig() {}
  setInitProgressCallback() {}
  reload() { return hooks.reload() }
  unload() { return hooks.unload() }
  interruptGenerate() {}
}
`,
  './catalog.js': `
export const findWebllmRecord = (id) => ({ model: id, model_id: id })
export const modelBaseUrl = (model) => 'https://models.test/' + model + '/'
export const webllmModelId = (model) => String(model).replace(/^webllm\\//, '')
`,
  './extraModels.js': `export const extraModelRecords = () => []`,
  './store.js': `
const state = globalThis.__auditVm.storeState
export const useLocalModels = {
  getState: () => state,
  setState: (patch) => {
    Object.assign(state, typeof patch === 'function' ? patch(state) : patch)
  },
}
export const contextWindowForModel = () => 4096
export const localCatalog = () => []
`,
  '../settings.js': `export const useSettings = { getState: () => ({ model: 'webllm/fake' }) }`,
  '../../i18n/index.js': `export const translate = (key) => key`,
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.endsWith('/src/services/local/engine.ts') &&
      Object.hasOwn(stubs, specifier)
    ) {
      return {
        url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`,
        format: 'module',
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

globalThis.__auditVm = {
  engines: [],
  workers: [],
  storeState: {
    status: 'idle',
    loadedModelId: null,
    downloadingId: null,
    progress: 0,
    progressText: '',
    error: null,
    downloaded: {},
    catalogSynced: false,
    cacheBackend: 'cache',
    gpu: null,
    gpuChecking: false,
  },
  reload: async () => undefined,
  unload: () => Promise.resolve(),
}

globalThis.Worker = class {
  constructor() {
    this.terminated = 0
    globalThis.__auditVm.workers.push(this)
  }

  terminate() {
    this.terminated += 1
  }
}

const { disposeEngine, loadModel } = await import('../src/services/local/engine.ts')

const realSetTimeout = setTimeout

/** 真实时间的看门狗：mock timers 之后它仍然会触发，避免回归时测试无限挂住 */
const watchdog = (ms, message) =>
  new Promise((_resolve, reject) => {
    realSetTimeout(() => reject(new Error(message)), ms)
  })

test('disposeEngine returns at the 8s deadline when the worker never answers unload', async (t) => {
  const hooks = globalThis.__auditVm
  hooks.unload = () => new Promise(() => undefined)
  await loadModel('fake-model')
  assert.equal(hooks.engines.length, 1)
  assert.equal(hooks.storeState.status, 'ready')

  t.mock.timers.enable({ apis: ['setTimeout'] })
  let settled = false
  const done = disposeEngine().then(() => {
    settled = true
  })
  await t.mock.timers.tick(7_999)
  await Promise.resolve()
  assert.equal(settled, false, 'disposeEngine must not resolve before the deadline')
  await t.mock.timers.tick(1)
  await Promise.race([done, watchdog(1_000, 'disposeEngine did not return at the 8s deadline')])

  assert.equal(settled, true)
  assert.equal(hooks.workers.length, 1)
  assert.equal(hooks.workers[0].terminated, 1)
  assert.deepEqual(
    { status: hooks.storeState.status, loadedModelId: hooks.storeState.loadedModelId },
    { status: 'idle', loadedModelId: null }
  )
})

test('disposeEngine does not wait for the deadline when unload answers', async (t) => {
  const hooks = globalThis.__auditVm
  hooks.unload = () => Promise.resolve()
  await loadModel('fake-model')

  t.mock.timers.enable({ apis: ['setTimeout'] })
  // 不 tick 任何时间：unload 正常返回时不能等到超时
  await Promise.race([
    disposeEngine(),
    watchdog(1_000, 'disposeEngine waited for the deadline although unload resolved'),
  ])
  assert.equal(hooks.engines.length, 2)
  assert.equal(hooks.workers.length, 2)
  assert.equal(hooks.workers[1].terminated, 1)
  assert.equal(hooks.storeState.status, 'idle')
})

test('disposeEngine still clears state when unload rejects', async (t) => {
  const hooks = globalThis.__auditVm
  hooks.unload = () => Promise.reject(new Error('worker already gone'))
  await loadModel('fake-model')

  t.mock.timers.enable({ apis: ['setTimeout'] })
  await Promise.race([
    disposeEngine(),
    watchdog(1_000, 'disposeEngine did not settle after unload rejected'),
  ])
  assert.equal(hooks.workers.length, 3)
  assert.equal(hooks.workers[2].terminated, 1)
  assert.equal(hooks.storeState.status, 'idle')
})
