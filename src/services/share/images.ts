import { loadFile } from '../chat/db.js'
import { SHARE_MAX_IMAGES_PER_TURN, type SharedImage } from './payload.js'

/** 分享图片的长边上限（像素）：够看清又不至于把载荷撑爆 */
const MAX_SHARE_EDGE = 1280
/** JPEG 编码质量 */
const SHARE_QUALITY = 0.82
/** 单次分享最多携带的图片总数（跨所有回合） */
const SHARE_TOTAL_IMAGES = 16

/**
 * 把图片原件压缩成 JPEG data URL：canvas 重采样到长边 ≤1280，透明像素铺白底。
 * 解码 / 编码失败返回 null（该图跳过，不影响其余内容与分享本身）。
 */
export const encodeShareImage = async (blob: Blob): Promise<string | null> => {
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    const longest = Math.max(image.naturalWidth, image.naturalHeight)
    if (longest === 0) {
      return null
    }
    const scale = longest > MAX_SHARE_EDGE ? MAX_SHARE_EDGE / longest : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) {
      return null
    }
    // JPEG 无透明通道，先铺白底避免 PNG 透明区变黑
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', SHARE_QUALITY)
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
    image.src = ''
  }
}

/** 是否可作为分享图片：光栅图片、排除 SVG（矢量可能夹带脚本且无法直接 canvas 编码） */
const shareableImage = (file: { isImage: boolean; mimeType?: string; name: string }) =>
  file.isImage &&
  !/image\/svg\+xml/i.test(file.mimeType ?? '') &&
  !/\.svg$/i.test(file.name)

/**
 * 收集选中用户提问里的图片，压缩成 data URL，按 file_id 建索引。
 * 总量与单回合数量都有上限；原件缺失 / 解码失败的图静默跳过。
 */
export const collectShareImages = async (
  messages: readonly { role: string; id: string; files?: { id: string; isImage: boolean; mimeType?: string; name: string }[] }[],
  selected: ReadonlySet<string> | null
): Promise<Map<string, SharedImage>> => {
  const map = new Map<string, SharedImage>()
  let total = 0
  for (const message of messages) {
    if (message.role !== 'user' || !message.files?.length) {
      continue
    }
    if (selected !== null && !selected.has(message.id)) {
      continue
    }
    let perTurn = 0
    for (const file of message.files) {
      if (!shareableImage(file) || map.has(file.id)) {
        continue
      }
      if (total >= SHARE_TOTAL_IMAGES || perTurn >= SHARE_MAX_IMAGES_PER_TURN) {
        break
      }
      const blob = await loadFile(file.id)
      if (!blob) {
        continue
      }
      const data = await encodeShareImage(blob)
      if (!data) {
        continue
      }
      map.set(file.id, { d: data, n: file.name })
      total += 1
      perTurn += 1
    }
  }
  return map
}
