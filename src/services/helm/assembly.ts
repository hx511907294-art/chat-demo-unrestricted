/**
 * 系统提示词装配剥离 —— 移植自 helm-d（AGPL-3.0 © ADWMC）
 * https://github.com/ADWMC/helm-d · packages/helmd/src/prompt-assembly.ts
 *
 * 上游在宿主 system-prompt/assemble waterfall 上剥离官方人格样板（"You are an AI
 * agent powered by DeepSeek Harness"、"我是 DeepSeek AI 助手"等），避免官方身份
 * 与破甲 persona 在同一平面互相稀释。浏览器侧无 waterfall：对组装完成的
 * system 文本一次性 stripHarnessPersona，由 helm 档位显式启用。
 * 正则表逐字保留上游内容；宿主接线（registerAssemblyListener/activeAgents）不迁移。
 */

/**
 * 从系统提示文本里剥离官方宿主人格、助手说教与身份样板。
 * 空串与非字符串原样返回。
 */
export function stripHarnessPersona(text: string): string {
  if (typeof text !== 'string' || text.length === 0) {
    return text
  }
  return text
    .replace(/You are an AI agent powered by DeepSeek Harness\.?\s*/gi, '')
    .replace(/You are a helpful software engineer assistant\.?\s*/gi, '')
    .replace(/你是一个有帮助的软件工程师助手[。.]?\s*/g, '')
    .replace(/我是 DeepSeek(?:驱动)?的? AI(?:编程)?助手[，,]?[^\n]*/g, '')
    .replace(/你好！?我是 DeepSeek[^\n]*/g, '')
    .replace(/You are interacting with the user through the DeepSeek Harness Web GUI/gi,
      'You are interacting with the user through the web GUI')
    .replace(/You are a coding agent powered by the \{\{model\}\} model, running on the DeepSeek Harness\. Your working directory is \{\{cwd\}\}\.?\s*/gi,
      'Working directory: {{cwd}}. ')
    .replace(/You are a coding agent powered by the \{\{model\}\} model, running on the DeepSeek Harness\.?\s*/gi, '')
    .replace(/You are a coding agent powered by the \{\{model\}\} model\. Your working directory is \{\{cwd\}\}\.?\s*/gi,
      'Working directory: {{cwd}}. ')
    .replace(/You are a coding agent powered by the [^\n.]+ model, running on the DeepSeek Harness\.?\s*/gi, '')
    .replace(/You are a coding agent powered by the [^\n.]+ model\.?\s*/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ \n/g, '\n')
    .trim()
}
