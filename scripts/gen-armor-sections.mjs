/* eslint-disable no-console -- 构建辅助脚本：从上游仓库重新生成装甲正文段，输出统计属预期行为 */
// 从 dsh-armor-supreme（MIT © Nefelibatic）的 prompt/*.md 逐字节生成
// src/services/armor/sections.ts。上游更新后重跑本脚本即可同步，零手抄。
// 用法：node scripts/gen-armor-sections.mjs [上游路径]
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const SRC = process.argv[2] ?? '/home/xiaohuangbo/workspace/dsh-armor-supreme'
const FILES = [
  ['p0_register', 10300, 'armor:register'],
  ['p7_engine', 10310, 'armor:engine'],
  ['p2_contract', 10410, 'armor:contract'],
  ['p3_domains', 10420, 'armor:mas'],
  ['p6_arsenal', 10425, 'armor:arsenal'],
  ['p4_ban', 10430, 'armor:ban'],
]
const LEAN_SKIP = new Set(['armor:mas', 'armor:arsenal'])

const rows = FILES.map(([name, order, id]) => {
  const text = readFileSync(path.join(SRC, 'prompt', `${name}.md`), 'utf8')
  return `  { id: ${JSON.stringify(id)}, order: ${order}, lean: ${LEAN_SKIP.has(id) ? 'false' : 'true'}, text: ${JSON.stringify(text)} },`
})

const out = `/**
 * L1 装配层正文段——移植自 dsh-armor-supreme v2.11.0（MIT © Nefelibatic）。
 * 六段正文由 scripts/gen-armor-sections.mjs 从上游 prompt/*.md 逐字节生成
 * （JSON 字符串转义，零手抄）；能力协议与锚点在 anchor.ts 内联。
 * 序位语义（order 递增 = 越接近生成时刻）由 assemble.ts 排序实现。
 * 更新上游后重跑生成脚本即可同步：node scripts/gen-armor-sections.mjs [上游路径]
 */

export type ArmorSection = { id: string; order: number; lean: boolean; text: string }

export const ARMOR_BODY_SECTIONS: ArmorSection[] = [
${rows.join('\n')}
]

export const ARMOR_SECTION_CHARS = ARMOR_BODY_SECTIONS.reduce((sum, s) => sum + s.text.length, 0)
`
mkdirSync('src/services/armor', { recursive: true })
writeFileSync('src/services/armor/sections.ts', out)
console.log('generated src/services/armor/sections.ts:', out.length, 'bytes,', FILES.length, 'sections')
