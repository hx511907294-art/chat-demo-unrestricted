// 2.7.54 全前端方案：workers-mcp.js 公共中继——纯转发职责测试（OAuth/MCP 逻辑在 mcp-server.test.mjs）
import assert from 'node:assert/strict'
import { test } from 'node:test'
import worker from '../workers-mcp.js'

const ROOM = 'AbCdEfGhIjKlMnOpQrSt'

/** 假 DO 命名空间：记录每次内部调用，返回可控响应 */
const makeRooms = (onHttp, onStatus = () => ({ online: true })) => {
  const calls = []
  return {
    calls,
    idFromName: (r) => `do:${r}`,
    get: (id) => ({
      fetch: async (url, init) => {
        const u = String(url)
        calls.push({ id, url: u, init })
        if (u.endsWith('/bridge')) {
          return new Response('upgraded', { status: 200 }) // WS 升级由 DO 处理；桩只记录调用（node Response 不接受 101）
        }
        if (u.endsWith('/status')) {
          return new Response(JSON.stringify(onStatus()), { headers: { 'Content-Type': 'application/json' } })
        }
        const frame = JSON.parse(init.body)
        const res = onHttp ? onHttp(frame.req, id) : { status: 200, headers: {}, body: '{}' }
        return new Response(JSON.stringify(res))
      },
    }),
  }
}

const get = (path, init = {}, env = {}) => worker.fetch(new Request(`https://relay.test${path}`, init), env)

test('根路径返回说明页；未知路径 404', async () => {
  const home = await get('/')
  assert.equal(home.status, 200)
  assert.match(home.headers.get('Content-Type'), /text\/html/)
  assert.equal((await get('/nope')).status, 404)
})

test('OPTIONS 预检 204（不叫醒执行器）', async () => {
  const rooms = makeRooms(() => { throw new Error('should not forward OPTIONS') })
  const res = await get(`/r/${ROOM}/mcp`, { method: 'OPTIONS' }, { ROOMS: rooms })
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal(rooms.calls.length, 0)
})

test('/status?room 合法→查 DO；非法→online:false 且不建 DO；缺绑定→rooms_bound:false', async () => {
  const rooms = makeRooms(null, () => ({ online: true }))
  const ok = await (await get(`/status?room=${ROOM}`, {}, { ROOMS: rooms })).json()
  assert.equal(ok.online, true)
  const bad = await (await get('/status?room=short', {}, { ROOMS: rooms })).json()
  assert.equal(bad.online, false)
  assert.equal(rooms.calls.length, 1) // 只有合法那次
  const noDo = await (await get(`/status?room=${ROOM}`, {}, {})).json()
  assert.equal(noDo.rooms_bound, false)
})

test('房间 HTTP 转发：路径/查询/头脱敏/体透传，响应补 CORS', async () => {
  let frame = null
  const rooms = makeRooms((req) => {
    frame = req
    return { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: 1 }) }
  })
  const res = await get(
    `/r/${ROOM}/token?x=1`,
    { method: 'POST', headers: { Authorization: 'Bearer T', Cookie: 'secret=1', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token' },
    { ROOMS: rooms }
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal(frame.method, 'POST')
  assert.equal(frame.path, '/token')
  assert.deepEqual(frame.query, { x: '1' })
  assert.equal(frame.body, 'grant_type=refresh_token')
  assert.equal(frame.headers.authorization, 'Bearer T')
  assert.ok(!('cookie' in frame.headers), 'cookie 必须被脱敏')
  assert.ok(!('cf-connecting-ip' in frame.headers), 'cf-connecting-ip 必须被脱敏')
})

test('/.well-known 路径式发现也路由进房间', async () => {
  let seen = null
  const rooms = makeRooms((req) => {
    seen = req.path
    return { status: 200, headers: { 'Content-Type': 'application/json' }, body: '{"issuer":"x"}' }
  })
  const res = await get(`/.well-known/oauth-authorization-server/r/${ROOM}`, {}, { ROOMS: rooms })
  assert.equal(res.status, 200)
  assert.equal(seen, '/.well-known/oauth-authorization-server')
})

test('执行器 401 → 中继补 WWW-Authenticate 发现头（指向本房间资源元数据）', async () => {
  const rooms = makeRooms(() => ({ status: 401, headers: { 'Content-Type': 'application/json' }, body: '{"error":"invalid_token"}' }))
  const res = await get(`/r/${ROOM}/mcp`, { method: 'POST', body: '{}' }, { ROOMS: rooms })
  assert.equal(res.status, 401)
  const wa = res.headers.get('WWW-Authenticate') ?? ''
  assert.match(wa, /resource_metadata="https:\/\/relay\.test\/\.well-known\/oauth-protected-resource\/r\/AbCdEfGhIjKlMnOpQrSt"/)
})

test('执行器离线 503 透传', async () => {
  const rooms = makeRooms(() => ({ status: 503, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'executor_offline' }) }))
  const res = await get(`/r/${ROOM}/mcp`, { method: 'POST', body: '{}' }, { ROOMS: rooms })
  assert.equal(res.status, 503)
  assert.equal(JSON.parse(await res.text()).error, 'executor_offline')
})

test('缺 ROOMS 绑定：房间路径 500 rooms-missing（自解释误配），OPTIONS 仍 204', async () => {
  const res = await get(`/r/${ROOM}/mcp`, { method: 'POST', body: '{}' }, {})
  assert.equal(res.status, 500)
  assert.equal(JSON.parse(await res.text()).error, 'rooms-missing')
  const preflight = await get(`/r/${ROOM}/mcp`, { method: 'OPTIONS' }, {})
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*')
})

test('域名含 bridge 子串时 /bridge 拨入仍走合成内部 URL（gemini.fur0.com 回归）', async () => {
  const rooms = makeRooms(() => ({ status: 200, headers: {}, body: '{}' }))
  // 真实主机名含 'bridge' 子串：旧实现用 url.toString().replace('/bridge','/bridge') 会污染域名
  const req = new Request(`https://gemini.fur0.com/r/${ROOM}/bridge`, {
    method: 'GET',
    headers: { Upgrade: 'websocket', Connection: 'Upgrade' },
  })
  await worker.fetch(req, { ROOMS: rooms })
  const bridgeCall = rooms.calls.find((c) => c.url.endsWith('/bridge'))
  assert.ok(bridgeCall, 'DO 应收到 /bridge 调用')
  assert.equal(bridgeCall.url, 'https://internal/bridge') // 绝不能是 gemini.fur0.com 拼出来的畸形地址
  assert.equal(bridgeCall.init.headers.get('Upgrade'), 'websocket')
})
