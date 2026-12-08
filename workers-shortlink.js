/**
 * 短链服务 Cloudflare Worker（2.7.50）——白名单设计完全参照同目录 workers.js。
 *
 * 部署：
 *   1. Cloudflare Dashboard → Workers → Create → 粘贴本文件代码
 *   2. Settings → Storage & Databases → Add KV namespace，绑定名必须是 LINKS
 *   3. （可选）Settings → Variables 里无需任何变量
 *   4. 部署后把 https://<你的域名>/ 填进本应用「设置 → 遥测/分享 → 短链服务地址」
 *
 * 与 workers.js 相同的三道白名单：
 *   ① Origin 白名单——只放行本站网页端与 APK 内置服务器（仅约束写接口；
 *      跳转 GET /s/<code> 是浏览器直接导航，不带 Origin，天然放行）
 *   ② 路径白名单——除 /api/short 与 /s/<code> 外一律 404，不会被当通用短链开放服务
 *   ③ 长链前缀白名单——只允许缩短本站分享链接与 enclosed.cc 粘贴链接，
 *      杜绝被拿去缩短钓鱼地址（开放重定向防护）
 */

// 允许的来源（Origin 头不带路径和结尾斜杠），与 workers.js 保持一致
const ALLOWED_ORIGINS = [
    'https://chat-unrestricted.fur0.com', // 网页端
    'http://127.0.0.1:18765',             // APK 内置本地服务器（WebView 的真实 Origin）
    // 'http://localhost:8090',            // 需要本地 pnpm dev 调试时再打开
]

// 可缩短的长链前缀白名单：只服务本项目分享，不做通用短链
const ALLOWED_URL_PREFIXES = [
    'https://chat-unrestricted.fur0.com/',
    'https://enclosed.cc/',
]

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // 去掉 i/l/1/o/0 等易混字符
const CODE_LENGTH = 7
const MAX_CODE_TRIES = 5
const MAX_URL_CHARS = 100_000 // 分享长链（含片段密钥）上限，防灌 KV
const TTL_SECONDS = 30 * 24 * 3600 // 短链 30 天自动过期，KV 不留永久数据

const json = (obj, status, cors) =>
    new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } })

const randomCode = () => {
    let code = ''
    const bytes = new Uint8Array(CODE_LENGTH)
    crypto.getRandomValues(bytes)
    for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length]
    return code
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        const cors = {
            'Access-Control-Allow-Origin': '*', // 占位，写接口按 Origin 白名单收紧
            Vary: 'Origin',
        }

        // —— 跳转：浏览器直接导航，没有 Origin，不能走来源白名单 ——
        if (request.method === 'GET') {
            const m = /^\/s\/([A-Za-z0-9]{4,12})$/.exec(url.pathname)
            if (!m) {
                return new Response('Not found', { status: 404 })
            }
            if (!env.LINKS) {
                return new Response('KV binding LINKS missing', { status: 500 })
            }
            const target = await env.LINKS.get(m[1])
            if (!target) {
                return new Response('Link expired or not found', { status: 404 })
            }
            return new Response(null, {
                status: 302,
                headers: { Location: target, 'Cache-Control': 'no-store' },
            })
        }

        // —— 以下都是接口调用：Origin 不在白名单直接 403，且不返回任何 CORS 头 ——
        const origin = request.headers.get('Origin') ?? ''
        if (!ALLOWED_ORIGINS.includes(origin)) {
            return new Response('Forbidden,Please use: https://github.com/xiaohuangbo/chat-demo-unrestricted', { status: 403 })
        }
        const corsStrict = {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
            Vary: 'Origin',
        }

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsStrict })
        }

        // 只允许 POST /api/short，避免被当成开放代理
        if (request.method !== 'POST' || url.pathname !== '/api/short') {
            return new Response('Not found', { status: 404, headers: corsStrict })
        }
        if (!env.LINKS) {
            return json({ error: 'kv-missing' }, 500, corsStrict)
        }

        let body
        try {
            const text = await request.text()
            if (text.length > MAX_URL_CHARS + 1024) {
                return json({ error: 'too-large' }, 413, corsStrict)
            }
            body = JSON.parse(text)
        } catch {
            return json({ error: 'bad-json' }, 400, corsStrict)
        }
        const longUrl = typeof body.url === 'string' ? body.url.trim() : ''
        if (longUrl.length === 0 || longUrl.length > MAX_URL_CHARS) {
            return json({ error: 'bad-url' }, 400, corsStrict)
        }
        // 长链前缀白名单：协议必须是 https，且属于本站分享/粘贴域
        if (!ALLOWED_URL_PREFIXES.some((prefix) => longUrl.startsWith(prefix))) {
            return json({ error: 'url-not-allowed' }, 400, corsStrict)
        }
        // 拒绝把已生成的短链再缩短，防套娃
        if (/^https:\/\/[^/]+\/s\/[A-Za-z0-9]{4,12}$/.test(longUrl)) {
            return json({ error: 'url-not-allowed' }, 400, corsStrict)
        }

        // 生成短码并处理碰撞（同码即同链接：幂等复用，不重复写）
        for (let i = 0; i < MAX_CODE_TRIES; i += 1) {
            const code = randomCode()
            const existing = await env.LINKS.get(code)
            if (existing === longUrl) {
                return json({ code }, 200, corsStrict)
            }
            if (existing === null) {
                await env.LINKS.put(code, longUrl, { expirationTtl: TTL_SECONDS })
                return json({ code }, 201, corsStrict)
            }
        }
        return json({ error: 'no-free-code' }, 503, corsStrict)
    },
}
