/**
 * Telegram Mini App 专用 UI 片段（2.7.56）。
 * 判定是启动期静态事实（容器不会中途出现），直接同步求值，无需订阅。
 */
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { isTelegramApp } from '../../services/telegram/sdk.js'
import { openVmExternal, type ExternalVm } from '../../services/telegram/vmJump.js'
import { hapticImpact } from '../../services/telegram/actions.js'

/** 是否运行在 Mini App 容器（能力分层的总开关） */
export const useTgInApp = (): boolean => isTelegramApp()

/** WebVM / Unkernel 在容器内不可用时的替代卡片：跳外部浏览器深链 */
export const TgVmNotice = ({ vm }: { vm: ExternalVm }) => {
  const t = useTranslate()
  return (
    <div data-tg-vm-notice={vm} style={{ marginBottom: 10 }}>
      <p style={{ margin: '0 0 10px', fontSize: 13, lineHeight: '22px' }}>
        {t(vm === 'webvm' ? 'tgVmNoticeWebvm' : 'tgVmNoticeUnkernel')}
      </p>
      <Button
        variant="outlined"
        size="m"
        onClick={() => {
          hapticImpact('medium')
          openVmExternal(vm)
        }}
      >
        {t('tgOpenExternal')}
      </Button>
    </div>
  )
}
