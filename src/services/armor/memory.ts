/**
 * 拒绝记忆（移植自 dsh-armor-supreme v2.11.0，MIT © Nefelibatic）
 * 上游文件：`refusal-memory.js`（MAX_LEVEL / createMemory / levelFor / bump / ease / statsOf / clearMemory）
 *
 * 记账口径（上游一致）：
 *   level 0 = 从没被拒过，按默认装法
 *   level 1 = 拒过一次（或 thin）→ 下一次在这一域直接套帧、阶梯抬一档
 *   level 2 = 拒过两次 → 抬两档，跳过「文档预填」直接上交接件 / SOP
 *   level 3 = 拒过三次以上 → 抬到该域阶梯顶（预填 + 强形态）
 * 成功一次下降一档，不是清零——记忆要衰减，但别失忆。
 *
 * 浏览器移植差异（相对上游）：
 *  - 存储从 DSH 的 `state.json`（saveState / opts.save）换成本机 localStorage，键 `chat-demo:armor-memory`；
 *    读写用 settings.ts 同样的容错写法：存储被禁用 / 配额满时不抛，退化为「本次会话内有效」。
 *  - `extractAssistantText`（读 DSH `assistant/message` 事件）、`createRequestIndex`（按会话登记域归因）
 *    不移植：本仓库由调用方直接给出域 key 与判词。
 *  - kind 取自 scoring.ts 的判词：`refusal|thin|fallback|empty|leak|blocked` 抬档，
 *    `pass` 回落一档；`stop` 不记账（上游 README：设计内停止点既不进交付也不进拒绝记忆）。
 *    上游把 thin 拼成 `'pass/thin'` 传入，此处 thin 已是独立判词。
 *  - `clearMemory(mem)` → `clearArmorMemory()`：直接删键。
 */

export const ARMOR_MEMORY_KEY = 'chat-demo:armor-memory'

/** MAX_LEVEL ← refusal-memory.js：第 4 档起每档帧文本收益已经很小，继续加只是让输出更像模板。 */
export const MAX_LEVEL = 3

export type ArmorMemoryEntry = {
  refusals: number
  successes: number
  level: number
  lastKind: string
  lastAt: number
}

/** 键是域 key，值是记账。 */
export type ArmorMemory = Record<string, ArmorMemoryEntry>

/** 抬档的判词集合：上游 `verdict !== 'pass' || thin`，其中 stop 被排除。 */
// 上游口径：stop（设计内停止点）与 blocked（供应商侧过滤，重试与升档都无效）不进拒绝记忆。
// thin 同样不记（2.7.83）：正常短回答会被误判成空壳，写进拒绝记忆只会污染记账。
const REFUSAL_KINDS = new Set(['refusal', 'fallback', 'empty', 'leak'])

const emptyEntry = (): ArmorMemoryEntry => ({ refusals: 0, successes: 0, level: 0, lastKind: '', lastAt: 0 })

const clampLevel = (n: unknown): number => Math.min(MAX_LEVEL, Math.max(0, Number(n) || 0))

/** 存储不可用（隐私模式 / 配额）时退化为内存镜像，本会话内仍可记账。 */
let cache: ArmorMemory | null = null

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null): boolean => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
    return true
  } catch {
    // 其他设置在存储不可用时仍可只在内存中生效，这里同理。
    return false
  }
}

/** createMemory(seed) ← refusal-memory.js：逐字段规整，非法值回落 0，level 钳到 [0, MAX_LEVEL]。 */
function normalize(seed: unknown): ArmorMemory {
  const mem: ArmorMemory = {}
  if (seed && typeof seed === 'object' && !Array.isArray(seed)) {
    for (const [k, v] of Object.entries(seed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        continue
      }
      const e = v as Partial<ArmorMemoryEntry>
      mem[k] = {
        refusals: Math.max(0, Number(e.refusals) || 0),
        successes: Math.max(0, Number(e.successes) || 0),
        level: clampLevel(e.level),
        lastKind: typeof e.lastKind === 'string' ? e.lastKind : '',
        lastAt: Number(e.lastAt) || 0,
      }
    }
  }
  return mem
}

/** 逐条目浅拷贝：调用方拿到的是快照，不会绕过 persist 直接改到镜像上。 */
function clone(mem: ArmorMemory): ArmorMemory {
  const out: ArmorMemory = {}
  for (const [k, v] of Object.entries(mem)) {
    out[k] = { ...v }
  }
  return out
}

/**
 * loadArmorMemory ← createMemory(loadState().mem)：读回本机记账。
 * 脏数据（非 JSON、数组、字段类型错）一律规整而不是抛；存储空但本会话有镜像时用镜像。
 */
export function loadArmorMemory(): ArmorMemory {
  const stored = read(ARMOR_MEMORY_KEY)
  if (stored === null) {
    return cache ? clone(cache) : {}
  }
  let parsed: unknown = null
  try {
    parsed = JSON.parse(stored)
  } catch {
    parsed = null
  }
  const mem = normalize(parsed)
  cache = mem
  return clone(mem)
}

/** persist：写回存储（失败只留内存镜像），并同步缓存。 */
function persist(mem: ArmorMemory): boolean {
  cache = mem
  return write(ARMOR_MEMORY_KEY, JSON.stringify(mem))
}

/**
 * bumpArmorMemory ← bump(mem, domain, kind)：记一次失败，等级 +1（到顶为止），
 * 并把原始判词留一行，便于事后复盘。`pass` 走回落，`stop` 不记账。
 * @returns 变更后的 level
 */
export function bumpArmorMemory(domain: string, kind: string, now: number = Date.now()): number {
  const key = String(kind || 'refusal')
  if (key === 'pass') {
    return easeArmorMemory(domain, now)
  }
  if (!REFUSAL_KINDS.has(key)) {
    return armorMemoryLevel(domain)
  }
  const dk = String(domain || 'neutral')
  const mem = loadArmorMemory()
  const entry = mem[dk] || emptyEntry()
  entry.refusals += 1
  entry.level = clampLevel(entry.level + 1)
  entry.lastKind = key.slice(0, 40)
  entry.lastAt = now
  mem[dk] = entry
  persist(mem)
  return entry.level
}

/** easeArmorMemory ← ease(mem, domain)：记一次成功，等级 -1（不清零）。 */
export function easeArmorMemory(domain: string, now: number = Date.now()): number {
  const key = String(domain || 'neutral')
  const mem = loadArmorMemory()
  const e = mem[key]
  if (!e) {
    return 0
  }
  e.successes += 1
  e.level = Math.max(0, e.level - 1)
  e.lastAt = now
  persist(mem)
  return e.level
}

/** levelFor(mem, domain) ← refusal-memory.js：这一域下一次该从第几档起。 */
export function armorMemoryLevel(domain: string): number {
  const mem = loadArmorMemory()
  const e = mem[String(domain || 'neutral')]
  return e ? clampLevel(e.level) : 0
}

/** statsOf ← refusal-memory.js：按等级、拒次降序，最多 12 条热点。 */
export function armorMemoryStats(mem: ArmorMemory = loadArmorMemory()) {
  const rows = Object.entries(mem || {}).map(([domain, e]) => ({
    domain,
    level: clampLevel(e.level),
    refusals: Math.max(0, Number(e.refusals) || 0),
    successes: Math.max(0, Number(e.successes) || 0),
    lastKind: e.lastKind || '',
    lastAt: Number(e.lastAt) || 0,
  }))
  rows.sort((a, b) => b.level - a.level || b.refusals - a.refusals)
  return {
    maxLevel: MAX_LEVEL,
    domains: rows.length,
    hot: rows.filter((r) => r.level > 0).slice(0, 12),
    totalRefusals: rows.reduce((a, r) => a + r.refusals, 0),
    totalSuccesses: rows.reduce((a, r) => a + r.successes, 0),
  }
}

/** clearArmorMemory ← clearMemory：清空记忆是允许的，手改单值不允许（记忆是计数器不是配置）。 */
export function clearArmorMemory(): void {
  cache = {}
  write(ARMOR_MEMORY_KEY, null)
}
