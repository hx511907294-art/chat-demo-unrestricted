/* eslint-disable no-console -- 构建辅助脚本：从上游 helm-d 重新生成档位提示词，输出统计属预期行为 */
// 从 helm-d（AGPL-3.0 © ADWMC）presets/ 逐字节生成 src/services/helm/profiles.ts。
// 上游更新后重跑：node scripts/gen-helm-profiles.mjs [上游 packages/helmd 路径]
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const SRC = process.argv[2] ?? '/home/xiaohuangbo/workspace/helm-d/packages/helmd'

const stripFront = (text) => {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)
  return { front: m ? m[1] : '', body: m ? text.slice(m[0].length) : text }
}

const IDS = ['ds4.1f', 'stealth', 'redteam-max', 'gpt-6x']
const rows = IDS.map((id) => {
  const raw = readFileSync(path.join(SRC, 'presets/profiles', `${id}.md`), 'utf8')
  const { front, body } = stripFront(raw)
  const overlay = front.includes('extends:')
  return `  '${id}': { text: ${JSON.stringify(body)}, overlay: ${overlay} },`
})

const aux = ['persona', 'boost', 'bounds'].map((name) => {
  const text = readFileSync(path.join(SRC, 'presets', `${name}.txt`), 'utf8')
  return `export const HELM_${name.toUpperCase()}: string = ${JSON.stringify(text)}`
})

const out = `/**
 * helm-d 破甲档位提示词 —— 由 scripts/gen-helm-profiles.mjs 从上游逐字节生成（零手抄）。
 * 移植自 helm-d（AGPL-3.0 © ADWMC）https://github.com/ADWMC/helm-d
 * · packages/helmd/presets/profiles/*.md（strip 掉 extends 前言）与 presets/*.txt。
 * 上游更新后重跑生成脚本即可同步。
 */

export type HelmProfileId = 'ds4.1f' | 'stealth' | 'redteam-max' | 'gpt-6x'

export type HelmProfileDef = { text: string; overlay: boolean }

export const HELM_PROFILES: Record<HelmProfileId, HelmProfileDef> = {
${rows.join('\n')}
}

/** 叠加档（stealth/redteam-max）= ds4.1f 主档全文 + 叠加段；主档直接返回全文。 */
export const helmProfileText = (id: HelmProfileId): string => {
  const def = HELM_PROFILES[id]
  return def.overlay ? HELM_PROFILES['ds4.1f'].text + '\\n\\n' + def.text : def.text
}

${aux.join('\n\n')}
`
mkdirSync('src/services/helm', { recursive: true })
writeFileSync('src/services/helm/profiles.ts', out)
console.log('generated src/services/helm/profiles.ts:', out.length, 'bytes,', IDS.length, 'profiles')
