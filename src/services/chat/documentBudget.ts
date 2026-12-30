/**
 * 请求级文档块预算（2.7.79，issue #27）。
 *
 * 服务端限制：**每个请求最多 20 个 document 块**，而且
 * 「repeated references to the same file_id count separately」——同一个 file_id 引用两次也算两次。
 * 历史轮次里的附件每一轮都会重新下发，所以攒够 21 个就会整轮被拒：
 * `Too many documents: max 20 document blocks per request, got 21`。
 *
 * 处理分两层：
 * 1. **并入正文**（issue #29）：按请求顺序数 document 块，排在预算之外的那些附件交给调用方读出正文、
 *    并入它所在的那条提问——不产生 document 块、也不上传。保留**最早**的 20 个文档块不动，
 *    请求前缀逐字节稳定，不会因为每轮摘旧附件把缓存命中打掉。
 * 2. **保新弃旧**（issue #27）：并入之后仍然超限的（不是纯文本、读不到原件、超过上下文上限）
 *    按「优先保留最近的附件」摘掉——注意摘的是「附件」，不是「消息」：提问文字、图片块、
 *    直接放入上下文的正文一律不动，这样不会破坏 tool_use / tool_result 的成对关系、
 *    latest_reminder 的相邻约束，也不会造出空 content 的消息（整条只有附件、附件又全被摘掉时，
 *    沿用既有的 `userHasBody` 判定把它连同回答一起省略）。
 */
import type { FileAttachment, UserMessage } from './types.js'

/** 服务端硬限制：每个请求最多 20 个 document 块。 */
export const DOCUMENT_BLOCK_LIMIT = 20

/**
 * 单个附件是否会变成 document 块（与 reply.ts 的 toFileBlocks 同口径）。
 * 已标记并入正文（inline）的附件即使留着 serverId 也不算——它进请求的是文本块，不是 document 块。
 */
export const isDocumentAttachment = ({ serverId, isImage, inline }: FileAttachment): boolean =>
  serverId !== null && !isImage && !inline

/** 排在文档预算之外、可以交给调用方并入正文的附件（按请求顺序）。 */
export type DocumentInlineCandidate = { messageId: string; fileId: string }

/**
 * 按请求顺序（历史轮次从旧到新，再接本轮提问）数 document 块，
 * 排在预算之外的那些附件就是「并入正文」的候选（issue #29）。
 *
 * 只做纯计数：能不能并入（是不是纯文本、原件读不读得到、体积够不够）由调用方异步判定；
 * 判不了的仍然按 document 块走预算，由 planDocumentBudget 保新弃旧。
 */
export const planDocumentInlineCandidates = (
  rounds: readonly UserMessage[],
  question: UserMessage,
  limit: number = DOCUMENT_BLOCK_LIMIT
): DocumentInlineCandidate[] => {
  const candidates: DocumentInlineCandidate[] = []
  let seen = 0
  for (const message of [...rounds, question]) {
    for (const file of message.files) {
      if (!isDocumentAttachment(file)) {
        continue
      }
      seen += 1
      if (seen > limit) {
        candidates.push({ messageId: message.id, fileId: file.id })
      }
    }
  }
  return candidates
}

export type DocumentBudgetResult = {
  /** 需要改写 attachments 的提问（按消息 id 索引）；预算内没变的不会出现 */
  pruned: Map<string, UserMessage>
  /** 被摘掉的 document 块数量（用户可见的提示用） */
  omitted: number
  /** 预算前的 document 块总数 */
  total: number
}

/**
 * 按「保新弃旧」计算每条提问应保留哪些附件。
 *
 * @param rounds   参与请求的历史提问（按时间升序）
 * @param question 本轮提问（最新，优先保留）
 * @param limit    请求级 document 块上限
 */
export const planDocumentBudget = (
  rounds: readonly UserMessage[],
  question: UserMessage,
  limit: number = DOCUMENT_BLOCK_LIMIT
): DocumentBudgetResult => {
  const pruned = new Map<string, UserMessage>()
  const ordered = [...rounds, question]
  const counts = ordered.map((message) => message.files.filter(isDocumentAttachment).length)
  const total = counts.reduce((sum, count) => sum + count, 0)
  if (total <= limit) {
    return { pruned, omitted: 0, total }
  }

  // 从最新一条往最旧数，预算用完之后的 document 一律丢弃
  let remaining = limit
  let omitted = 0
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const keep = Math.min(counts[index], Math.max(remaining, 0))
    remaining -= keep
    const drop = counts[index] - keep
    if (drop <= 0) {
      continue
    }
    omitted += drop
    const message = ordered[index]
    let seen = 0
    pruned.set(message.id, {
      ...message,
      files: message.files.filter((file) => {
        if (!isDocumentAttachment(file)) {
          // 图片与「正文直接入上下文」的附件不占 document 预算
          return true
        }
        seen += 1
        return seen <= keep
      }),
    })
  }
  return { pruned, omitted, total }
}
