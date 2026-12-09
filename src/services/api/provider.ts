/** Custom providers use their own credentials and versioned API base URL. */
import type { TranslationKey } from '../../i18n/index.js'
export type ApiProvider = 'deepseek' | 'other'
export type ApiProtocol = 'chat-completions' | 'responses' | 'anthropic' | 'gemini'
export type ProviderConfig = { protocol: ApiProtocol; baseUrl: string }
export const defaultProviderConfig: ProviderConfig = { protocol: 'chat-completions', baseUrl: '' }

/**
 * 一键预设（2.7.54）：把「其他提供商」里最常手填的四家协议+基础地址+默认模型打包，
 * 点一下即填好，省去切类型、敲 /v1beta 这类易错步骤。baseUrl 为空表示需要用户自填
 * （如 OpenRouter 兼容层各家不同）。默认模型仅在用户尚未选模型时填入，不覆盖已有选择。
 */
export type ProviderPreset = {
  id: string
  labelKey: TranslationKey
  protocol: ApiProtocol
  baseUrl: string
  defaultModel: string
}
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gemini',
    labelKey: 'apiPresetGemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    id: 'openai',
    labelKey: 'apiPresetOpenai',
    protocol: 'responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5-mini',
  },
  {
    id: 'anthropic',
    labelKey: 'apiPresetAnthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
  },
  {
    id: 'openrouter',
    labelKey: 'apiPresetOpenrouter',
    protocol: 'chat-completions',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
  },
]
export const normalizeProviderUrl = (input: string): string => {
  const url = new URL(input.trim())
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Use an HTTP(S) API base URL without credentials, query or fragment')
  }
  // Accept a base URL or a pasted protocol endpoint, without duplicating its suffix.
  url.pathname = url.pathname
    .replace(/\/(chat\/completions|responses|messages|models)(\/)?$/, '')
    .replace(/\/$/, '')
  return url.toString().replace(/\/$/, '')
}
export const providerIdentity = (config: ProviderConfig): string =>
  `${config.protocol}:${config.baseUrl}`
export const providerHeaders = (config: ProviderConfig, apiKey: string): Record<string, string> => {
  switch (config.protocol) {
    case 'anthropic':
      return {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      }
    case 'gemini':
      return { 'x-goog-api-key': apiKey }
    default:
      return { Authorization: `Bearer ${apiKey}` }
  }
}
export const providerModelsUrl = (config: ProviderConfig): string =>
  `${normalizeProviderUrl(config.baseUrl)}/models`
export const readProviderConfig = (raw: string | null): ProviderConfig => {
  try {
    const value = JSON.parse(raw ?? 'null')
    if (
      value &&
      ['chat-completions', 'responses', 'anthropic', 'gemini'].includes(value.protocol) &&
      typeof value.baseUrl === 'string'
    ) {
      return {
        protocol: value.protocol,
        baseUrl: value.baseUrl ? normalizeProviderUrl(value.baseUrl) : '',
      }
    }
  } catch {
    /* malformed storage falls back safely */
  }
  return { ...defaultProviderConfig }
}
