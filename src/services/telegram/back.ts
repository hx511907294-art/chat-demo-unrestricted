/**
 * Telegram BackButton ↔ 本站返回手势栈（2.7.56）。
 *
 * APK 的系统返回键走 window.__dshNativeBack()（nativeBack.ts 的处理器栈：
 * 弹窗/抽屉/分享模式等按激活顺序倒序消费）。Mini App 的返回按钮只是事件源，
 * 复用同一个栈即可——有层可弹就 show()，点击即 fireNativeBack()，栈空即 hide()。
 */
import { fireNativeBack, subscribeBackStack, backStackDepth } from '../nativeBack.js'
import { tg } from './sdk.js'

/** 接线一次；返回清理函数（非 TMA 或无 BackButton 时为空操作） */
export const setupTelegramBackButton = (): (() => void) => {
  const app = tg()
  const backButton = app?.BackButton
  if (!app || !backButton) {
    return () => {}
  }
  const sync = () => {
    if (backStackDepth() > 0) {
      backButton.show()
    } else {
      backButton.hide()
    }
  }
  const onClick = () => {
    fireNativeBack()
    sync()
  }
  const offStack = subscribeBackStack(sync)
  app.onEvent('backButtonClicked', onClick)
  sync()
  return () => {
    offStack()
    app.offEvent('backButtonClicked', onClick)
    backButton.hide()
  }
}
