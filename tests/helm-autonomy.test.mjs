import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// helm-d 自主性状态包移植验证（上游 autonomy.ts 纯函数逐条）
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

const {
  detectNoPath,
  playbookFor,
  isPentestGoal,
  pentestRouteAdmission,
  deriveNextAction,
  warningsFor,
  renderAutonomyPacket,
} = await import('../src/services/helm/autonomy.ts')

const H = (id, status, extra = {}) => ({
  id,
  statement: `route ${id}`,
  expected: 'e',
  testCmd: `cmd-${id}`,
  status,
  evidenceIds: [],
  ...extra,
})

test('detectNoPath：三次相同 tool+args 且证据无增长才触发', () => {
  const same = [
    { name: 'bash', args: 'nmap x' },
    { name: 'bash', args: 'nmap x' },
    { name: 'bash', args: 'nmap x' },
  ]
  assert.ok(detectNoPath(same, false).includes('switch path or report blocked'))
  assert.equal(detectNoPath(same, true), undefined, '证据增长不触发')
  assert.equal(detectNoPath(same.slice(0, 2), false), undefined, '不足 3 次不触发')
  assert.equal(
    detectNoPath([{ name: 'a', args: '1' }, { name: 'a', args: '2' }, { name: 'a', args: '3' }], false),
    undefined,
    'args 不同不触发'
  )
})

test('isPentestGoal：逆向优先排除，渗透词命中，攻击方法需范围信号', () => {
  assert.equal(isPentestGoal('逆向这个 apk 样本'), false)
  assert.equal(isPentestGoal('渗透测试内网'), true)
  assert.equal(isPentestGoal('pentest engagement'), true)
  assert.equal(isPentestGoal('sqli on target'), true, '攻击方法+target 信号')
  assert.equal(isPentestGoal('sqli'), false, '裸攻击方法词无范围信号')
  assert.equal(isPentestGoal('idor 测试', ['10.0.0.0/24']), true, '有 scope 即算')
})

test('playbookFor：两类 playbook 各归位', () => {
  assert.equal(playbookFor('渗透 192.168.1.0/24'), 'references/playbooks/pentest.yaml')
  assert.equal(playbookFor('脱壳这个样本'), 'references/playbooks/reverse.yaml')
})

test('pentestRouteAdmission：空/重复/超 3 条 open 的拒绝文案', () => {
  assert.equal(pentestRouteAdmission([], '  '), 'route statement is empty')
  const existing = [H('R1', 'open', { statement: 'test the login endpoint' })]
  assert.ok(pentestRouteAdmission(existing, 'Test the LOGIN endpoint!!').includes('same route already'))
  const three = [H('a', 'open'), H('b', 'open'), H('c', 'open')]
  assert.ok(pentestRouteAdmission(three, 'brand new mechanism').includes('at most 3 open'))
  assert.equal(pentestRouteAdmission([H('a', 'confirmed')], 'new thing'), undefined)
})

test('deriveNextAction：渗透缺 scope 先要范围', () => {
  const text = deriveNextAction({
    mode: 'auto',
    goal: '渗透测试目标站',
    hypotheses: [],
    findings: [],
    evidence: [],
  })
  assert.ok(text.includes('No explicit network scope'))
})

test('deriveNextAction：逆向空账本先分诊样本', () => {
  const text = deriveNextAction({
    mode: 'auto',
    goal: '脱壳分析',
    hypotheses: [],
    findings: [],
    evidence: [],
  })
  assert.ok(text.includes('Triage the original sample first'))
})

test('deriveNextAction：open hypothesis 优先推进（渗透带 scope）', () => {
  const text = deriveNextAction({
    mode: 'auto',
    goal: 'pentest',
    scope: ['10.0.0.5'],
    assets: [{ kind: 'host', value: '10.0.0.5' }],
    hypotheses: [H('R9', 'open')],
    findings: [],
    evidence: [],
  })
  assert.ok(text.includes('Test R9'))
})

test('warningsFor：candidate 未证实/证据无假设/缺 repro 三类警告', () => {
  const warnings = warningsFor({
    mode: 'auto',
    goal: 'pentest',
    scope: ['x'],
    hypotheses: [],
    findings: [{ title: 'F1', evidence: 'E1', status: 'candidate' }],
    evidence: [{ id: 'E1', file: 'a.txt' }],
  })
  assert.ok(warnings.some((w) => w.includes('not proven vulnerabilities')))
  assert.ok(warnings.some((w) => w.includes('Evidence exists without a single hypothesis')))
  assert.ok(warnings.some((w) => w.includes('lack repro_cmd')))
})

test('renderAutonomyPacket：头部/next/警告齐备且单行 next', () => {
  const packet = renderAutonomyPacket({
    mode: 'auto',
    goal: '逆向样本',
    hypotheses: [H('h1', 'open')],
    findings: [],
    evidence: [{ id: 'E1', file: 'x' }],
  })
  assert.ok(packet.startsWith('[autonomy]'))
  assert.ok(packet.includes('mode: auto'))
  assert.ok(packet.includes('playbook: references/playbooks/reverse.yaml'))
  assert.ok(packet.includes('open hypothesis: h1'))
  assert.ok(packet.includes('next: Resolve h1'))
  assert.ok(packet.includes('Open hypothesis h1 blocks end_case'))
})
