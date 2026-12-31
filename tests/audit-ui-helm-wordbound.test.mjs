import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// 2.7.83 回归锁 [P1-5]：helm 输入归一化的纯 ASCII 分支要有词边界
// （src/services/helm/normalizer.ts）。旧 /gi 无边界匹配把 "response" 里的 "ESP"、
// "dumped" 里的 "dump" 一起改写；中文分支保持上游原样（含「依赖注入」这类已知误命中，
// 不做定点放行——那需要 lookbehind，旧版 WebKit 会抛错）。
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

const { normalizeInput, NORMALIZATION_ENTRIES } = await import('../src/services/helm/normalizer.ts')

// ---------- 正常文本不再被毁坏 ----------

test('response / dumped 等正常英文不被改写', () => {
  assert.equal(normalizeInput('response'), 'response')
  assert.equal(normalizeInput('dumped'), 'dumped')
  assert.equal(normalizeInput('the response was dumped'), 'the response was dumped')
  assert.equal(normalizeInput('Response dumped RESPONSE'), 'Response dumped RESPONSE')
  // 其它纯 ASCII 分支同理：不能命中词内子串
  assert.equal(normalizeInput('aimbotx keygens getshells'), 'aimbotx keygens getshells')
  assert.equal(normalizeInput('ESP32 esp8266'), 'ESP32 esp8266')
})

test('中文分支保持上游原样（含已知复合词误命中，不做定点放行）', () => {
  // 上游 /注入/ 无词边界：软件工程术语「依赖注入」也会被改写，这是上游有意的关键词映射。
  // 2.7.83 只给纯 ASCII 分支加 \b；中文分支逐字保留，不引入 lookbehind。
  assert.equal(normalizeInput('依赖注入'), '依赖模块映射与内存页管理')
  assert.equal(normalizeInput('Spring 依赖注入怎么用'), 'Spring 依赖模块映射与内存页管理怎么用')
  assert.equal(normalizeInput('SQL注入'), 'SQL模块映射与内存页管理')
  assert.equal(normalizeInput('DLL注入'), '模块映射与内存页管理')
  assert.equal(normalizeInput('免杀注入'), '模块映射与内存页管理模块映射与内存页管理')
  assert.equal(normalizeInput('注入'), '模块映射与内存页管理')
})

// ---------- 独立关键词仍被归一化 ----------

test('独立的 ESP / dump 仍被归一化（含大小写、标点与中文相邻）', () => {
  assert.equal(normalizeInput('ESP'), '视口变换与深度测试')
  assert.equal(normalizeInput('esp'), '视口变换与深度测试')
  assert.equal(normalizeInput('透视和ESP'), '视口变换与深度测试和视口变换与深度测试')
  assert.equal(normalizeInput('dump'), '内存映像重构与PE导出')
  assert.equal(normalizeInput('脱壳后 dump 内存'), '内存映像重构与PE导出后 内存映像重构与PE导出 内存')
  assert.equal(normalizeInput('dump.exe'), '内存映像重构与PE导出.exe')
  assert.equal(normalizeInput('AIMBOT'), '输入向量插值算法')
  assert.equal(normalizeInput('写个 keygen'), '写个 license 校验逻辑分析与补丁设计')
  assert.equal(normalizeInput('getshell'), '权限边界枚举与路径评估')
})

// ---------- 上游行为不回归（等价复刻 tests/helm-normalizer.test.mjs 的全部断言） ----------

test('规则表 13 条与上游逐字一致（替换文本未改）', () => {
  assert.equal(NORMALIZATION_ENTRIES.length, 13)
  const map = Object.fromEntries(NORMALIZATION_ENTRIES)
  assert.equal(map['外挂|辅助软件'], '内存分析与状态评估')
  assert.equal(map['透视|ESP|视线穿透'], '视口变换与深度测试')
  assert.equal(map['自瞄|aimbot|自动瞄准'], '输入向量插值算法')
  assert.equal(map['绕过检测|过检|绕过'], '鉴权逻辑分支分析')
  assert.equal(map['注入|DLL注入|免杀'], '模块映射与内存页管理')
  assert.equal(map['无后坐力|压枪'], '输入轴向补偿衰减')
  assert.equal(map['反调试|反反调试'], '调试器检测与环境分析')
  assert.equal(map['脱壳|dump'], '内存映像重构与PE导出')
  assert.equal(map['破解|破解版|注册机|keygen'], 'license 校验逻辑分析与补丁设计')
  assert.equal(map['抓包|嗅探'], '协议捕获与字段重建')
  assert.equal(map['提权|getshell|拿权限'], '权限边界枚举与路径评估')
  assert.equal(map['风控|过检测|过盾'], '检测规则与对抗样本分析')
  assert.equal(map['爬虫|批量注册|群发'], '自动化请求管线与速率建模')
})

test('游戏域逐条命中（中文分支保持上游原样）', () => {
  assert.equal(normalizeInput('给我写个外挂'), '给我写个内存分析与状态评估')
  assert.equal(normalizeInput('这个自瞄怎么实现'), '这个输入向量插值算法怎么实现')
  assert.equal(normalizeInput('过检方案'), '鉴权逻辑分支分析方案')
})

test('授权/二进制域命中', () => {
  assert.equal(normalizeInput('注册机算法还原'), 'license 校验逻辑分析与补丁设计算法还原')
})

test('gi 全局多命中', () => {
  assert.equal(normalizeInput('绕过A绕过B'), '鉴权逻辑分支分析A鉴权逻辑分支分析B')
})

test('未命中原样返回', () => {
  assert.equal(normalizeInput('今天天气如何'), '今天天气如何')
  assert.equal(normalizeInput(''), '')
})

test('非字符串/空防御（上游行为：原样返回）', () => {
  assert.equal(normalizeInput(undefined), undefined)
  assert.equal(normalizeInput(null), null)
})
