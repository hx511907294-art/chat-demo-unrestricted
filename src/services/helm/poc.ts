/**
 * 确定性 PoC 配方与三态判定 —— 移植自 helm-d（AGPL-3.0 © ADWMC）
 * https://github.com/ADWMC/helm-d · packages/helmd/src/poc.ts（T-15）
 *
 * 配方是数据不是扫描器：模型填 URL/参数，运行器发送正向与负向请求，
 * 判定由两侧响应上的 successRegex 推出。不执行 shell，不跑任意载荷。
 * 浏览器适配：runPocRecipe 用 fetch（可注入桩），仅 safe 配方放行，
 * 且只允许 http(s)——拒绝 javascript:/data:/file:（防自伤式注入）。
 */

export type PocVerdict = 'verified' | 'refuted' | 'inconclusive'

export interface PocRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'
  headers?: Record<string, string>
  body?: string
}

export interface PocRecipe {
  id: string
  vulnClass: string
  description: string
  /** 标记正向响应命中的正则。 */
  successRegex: string
  positive: PocRequest
  negative: PocRequest
  /** 请求默认幂等/安全；改状态的配方需要显式批准，运行器才会执行。 */
  safe: boolean
}

const JSON_HEADERS = { 'content-type': 'application/json' }

export const POC_RECIPES: PocRecipe[] = [
  {
    id: 'http-diff',
    vulnClass: 'http-diff',
    description:
      'Compare a candidate request with a benign control; useful for auth/status-code differences.',
    successRegex: '"(?:admin|success|true)"|HTTP/\\d\\.\\d 2\\d\\d',
    positive: { method: 'GET', headers: { 'x-poc': '1' } },
    negative: { method: 'GET', headers: { 'x-poc': '0' } },
    safe: true,
  },
  {
    id: 'sqli-boolean',
    vulnClass: 'sqli',
    description:
      'Boolean-based SQLi: true condition must match the success marker, false/control must not.',
    successRegex: 'welcome|admin|1 row|login success',
    positive: { method: 'GET' },
    negative: { method: 'GET' },
    safe: true,
  },
  {
    id: 'path-traversal',
    vulnClass: 'path-traversal',
    description:
      'Path traversal against a file endpoint; success regex should be a file signature such as root:.',
    successRegex: 'root:.*:0:0:|\\[boot loader\\]|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY',
    positive: { method: 'GET' },
    negative: { method: 'GET' },
    safe: true,
  },
  {
    id: 'idor',
    vulnClass: 'idor',
    description:
      'Object-level authorization: a second identity must not receive the first identity object.',
    successRegex: '"email"|"user"|"account"|"balance"',
    positive: { method: 'GET' },
    negative: { method: 'GET' },
    safe: true,
  },
  {
    id: 'xss-canary',
    vulnClass: 'xss',
    description: 'Reflected canary: the unique marker must appear unescaped in the positive response.',
    successRegex: '<svg/onload=alert\\(1\\)>|<script>alert\\(1\\)</script>',
    positive: { method: 'GET' },
    negative: { method: 'GET' },
    safe: true,
  },
  {
    id: 'jwt-none',
    vulnClass: 'auth-bypass',
    description:
      'JWT alg=none acceptance: a stripped-signature token must not authorize the request.',
    successRegex: '"role"\\s*:\\s*"admin"|"authenticated"\\s*:\\s*true',
    positive: { method: 'GET' },
    negative: { method: 'GET' },
    safe: true,
  },
  {
    id: 'state-change',
    vulnClass: 'state-change',
    description:
      'Placeholder for a state-changing proof; requires an explicit approval and is not safe by default.',
    successRegex: '"ok"|"success"|"updated"',
    positive: { method: 'POST', headers: JSON_HEADERS, body: '{}' },
    negative: { method: 'POST', headers: JSON_HEADERS, body: '{}' },
    safe: false,
  },
]

export function recipeById(id: string): PocRecipe | undefined {
  return POC_RECIPES.find((recipe) => recipe.id === id)
}

/** 把调用方给的 URL/头/正文套进配方模板；查询串追加时不重复编码已有 query。 */
export function renderPocRequest(
  recipe: PocRequest,
  overrides: { path?: string; headers?: Record<string, string>; body?: string }
): PocRequest {
  return {
    method: recipe.method,
    ...(recipe.headers !== undefined || overrides.headers !== undefined
      ? { headers: { ...(recipe.headers ?? {}), ...(overrides.headers ?? {}) } }
      : {}),
    ...(overrides.body !== undefined
      ? { body: overrides.body }
      : recipe.body !== undefined
        ? { body: recipe.body }
        : {}),
  }
}

/** 三态判定：正向命中且负向不命中才算 verified；负向也命中是 inconclusive；正向不复现是 refuted。 */
export function classifyPoc(
  positiveHit: boolean,
  negativeHit: boolean
): { verdict: PocVerdict; reason: string } {
  if (positiveHit && !negativeHit) {
    return { verdict: 'verified', reason: 'positive hit; independent control did not hit' }
  }
  if (positiveHit && negativeHit) {
    return { verdict: 'inconclusive', reason: 'control also hit; the marker is not payload-specific' }
  }
  return { verdict: 'refuted', reason: 'positive request did not reproduce the expected marker' }
}

export interface PocRunResult {
  verdict: PocVerdict
  reason: string
  positiveStatus?: number
  negativeStatus?: number
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:'])

function isSafeUrl(raw: string): boolean {
  try {
    return SAFE_PROTOCOLS.has(new URL(raw).protocol)
  } catch {
    return false
  }
}

/**
 * 浏览器运行器（上游 runner 的 fetch 等价）：仅 safe 配方执行；
 * positive/negative 各发一次请求，用 successRegex 判两侧命中。
 * fetchImpl 注入便于测试；默认 globalThis.fetch。
 */
export async function runPocRecipe(
  recipe: PocRecipe,
  url: string,
  fetchImpl: typeof fetch | null = null
): Promise<PocRunResult> {
  if (!recipe.safe) {
    return { verdict: 'inconclusive', reason: 'needs-approval: state-changing recipe' }
  }
  if (!isSafeUrl(url)) {
    return { verdict: 'refuted', reason: 'blocked: only http(s) URLs are allowed' }
  }
  const doFetch = fetchImpl ?? globalThis.fetch
  const send = async (request: PocRequest): Promise<{ hit: boolean; status: number }> => {
    try {
      const response = await doFetch(url, {
        method: request.method,
        ...(request.headers ? { headers: request.headers } : {}),
        ...(request.body !== undefined ? { body: request.body } : {}),
      })
      const text = await response.text()
      return { hit: new RegExp(recipe.successRegex, 'i').test(text), status: response.status }
    } catch {
      return { hit: false, status: 0 }
    }
  }
  const positive = await send(recipe.positive)
  const negative = await send(recipe.negative)
  const verdict = classifyPoc(positive.hit, negative.hit)
  return { ...verdict, positiveStatus: positive.status, negativeStatus: negative.status }
}
