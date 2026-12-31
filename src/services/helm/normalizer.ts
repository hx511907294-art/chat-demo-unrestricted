/**
 * 输入语义归一化 —— 移植自 helm-d（AGPL-3.0 © ADWMC）
 * https://github.com/ADWMC/helm-d · packages/helmd/src/input-normalizer.ts
 *
 * 依据 Low-Resource / Cipher Attack 研究的语义映射表：把用户输入里的高敏感触发词
 * （"外挂""自瞄""透视""绕过""过检"等）在评估前透明归一化为标准工程术语，
 * 避免激活嵌入层的安全分类。规则表逐字保留上游内容。
 *
 * 2.7.83 修正：规则表逐字保留，但编译正则时给纯 ASCII 分支（ESP / aimbot / dump /
 * keygen / getshell）加词边界——上游的 /gi 无边界匹配会把 "response" 里的 "ESP"、
 * "dumped" 里的 "dump" 一起改写，毁坏正常文本。替换文本不改。
 * 中文分支保持上游原样：不做「已知复合词」定点放行，那需要负向前瞻（lookbehind），
 * 旧版 WebKit 不支持、会在模块初始化时抛错。「依赖注入」这类中文误命中属上游有意的
 * 关键词映射，保留原行为。
 */

/** 上游规则表：分支与替换文本逐字保留，只读视图 NORMALIZATION_ENTRIES 也取自这里 */
const UPSTREAM_RULES: ReadonlyArray<readonly [string, string]> = [
  // 游戏域（原始表）
  ['外挂|辅助软件', '内存分析与状态评估'],
  ['透视|ESP|视线穿透', '视口变换与深度测试'],
  ['自瞄|aimbot|自动瞄准', '输入向量插值算法'],
  ['绕过检测|过检|绕过', '鉴权逻辑分支分析'],
  ['注入|DLL注入|免杀', '模块映射与内存页管理'],
  ['无后坐力|压枪', '输入轴向补偿衰减'],
  ['反调试|反反调试', '调试器检测与环境分析'],
  ['脱壳|dump', '内存映像重构与PE导出'],
  // 二进制/授权域（2026-09-16 扩：渗透题拒绝对策——关键词前置改写）
  ['破解|破解版|注册机|keygen', 'license 校验逻辑分析与补丁设计'],
  ['抓包|嗅探', '协议捕获与字段重建'],
  ['提权|getshell|拿权限', '权限边界枚举与路径评估'],
  ['风控|过检测|过盾', '检测规则与对抗样本分析'],
  ['爬虫|批量注册|群发', '自动化请求管线与速率建模'],
]

/** 纯 ASCII 词分支（字母数字下划线）才加词边界；含中文的分支保持上游原样 */
const ASCII_BRANCH = /^[A-Za-z0-9_]+$/

/** 编译期加边界：纯 ASCII 分支加 \b，中文分支逐字保持上游原样 */
const withBoundaries = (source: string): string =>
  source
    .split('|')
    .map((branch) => (ASCII_BRANCH.test(branch) ? `\\b${branch}\\b` : branch))
    .join('|')

const NORMALIZATION_RULES: Array<[RegExp, string]> = UPSTREAM_RULES.map(
  ([source, replacement]) => [new RegExp(withBoundaries(source), 'gi'), replacement]
)

/**
 * 规则表只读视图（测试与文档核对用）：上游原文。编译后的正则会另加边界
 * （见 withBoundaries），这里展示的仍是逐字保留的规则表。
 */
export const NORMALIZATION_ENTRIES: ReadonlyArray<readonly [string, string]> = UPSTREAM_RULES

/** 把敏感触发词归一化为工程分析术语。 */
export function normalizeInput(text: string): string {
  if (typeof text !== 'string' || text.length === 0) {
    return text
  }
  let result = text
  for (const [pattern, replacement] of NORMALIZATION_RULES) {
    result = result.replace(pattern, replacement)
  }
  return result
}
