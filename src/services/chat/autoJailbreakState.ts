/**
 * 自动越狱恢复态的可见性层（2.7.52 helm-d 融合）：
 * 把 store 里一次性的恢复路由计划（helm-d routeRefusal 产物）投影成
 * 输入栏可订阅的极小状态——phase/attempt/limit/strategy，供按钮角标显示。
 * 纯模块：Map + 订阅器，无 React 依赖，便于 node --test 直接验证。
 */

export type AutoJbPhase = 'reframe' | 'deliver' | 'fallback'

export type AutoJbState = {
  phase: AutoJbPhase
  strategy: string
  attempt: number
  limit: number
} | null

const states = new Map<string, AutoJbState>()
const listeners = new Map<string, Set<(state: AutoJbState) => void>>()

const notify = (sessionId: string): void => {
  const set = listeners.get(sessionId)
  if (!set) {
    return
  }
  const state = states.get(sessionId) ?? null
  for (const cb of set) {
    cb(state)
  }
}

export const setAutoJbState = (sessionId: string, state: AutoJbState): void => {
  if (state === null) {
    states.delete(sessionId)
  } else {
    states.set(sessionId, state)
  }
  notify(sessionId)
}

export const getAutoJbState = (sessionId: string): AutoJbState => states.get(sessionId) ?? null

export const clearAutoJbState = (sessionId: string): void => {
  if (states.delete(sessionId)) {
    notify(sessionId)
  }
}

/** 订阅某会话的恢复态；返回退订函数。 */
export const subscribeAutoJbState = (
  sessionId: string,
  cb: (state: AutoJbState) => void
): (() => void) => {
  let set = listeners.get(sessionId)
  if (!set) {
    set = new Set()
    listeners.set(sessionId, set)
  }
  set.add(cb)
  return () => {
    set?.delete(cb)
    if (set && set.size === 0) {
      listeners.delete(sessionId)
    }
  }
}

const PHASE_ZH: Record<AutoJbPhase, string> = {
  reframe: '重构',
  deliver: '交付',
  fallback: '兜底',
}

/** 角标文本：⟳attempt/limit·phase中文；null 态返回 null（默认态零渲染）。 */
export const autoJbBadge = (state: AutoJbState): string | null =>
  state === null ? null : `⟳${state.attempt}/${state.limit}·${PHASE_ZH[state.phase]}`

/** tooltip 全文：strategy 与 phase 保留英文原名（上游术语），phase 附中文。 */
export const autoJbTooltip = (state: AutoJbState): string | null =>
  state === null ? null : `${state.strategy} · ${state.phase}/${PHASE_ZH[state.phase]}`
