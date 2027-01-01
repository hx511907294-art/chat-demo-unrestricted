import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { appendIncompletePair } from '../../services/chat/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from '../messages/ReplyEditor.module.css'

export const IncompletePairDialog = ({
  sessionId,
  initialText,
  busy,
  onClose,
}: {
  sessionId: string | null
  initialText: string
  busy: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  // 只在打开时复制草稿；弹窗中的编辑不触发输入预测，也不消费原附件。
  const [user, setUser] = useState(initialText)
  const [assistant, setAssistant] = useState('')
  const [thinking, setThinking] = useState(false)

  return (
    <Modal
      title={t('incompletePair')}
      contentStyle={{ width: 520 }}
      closable
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="m"
            disabled={busy || !user.trim() || !assistant.trim()}
            onClick={() => {
              if (appendIncompletePair(sessionId, user, assistant, thinking)) {
                onClose()
              } else {
                showToast({ key: 'incompleteFailed', type: 'error' })
              }
            }}
          >
            {t('incompleteCreate')}
          </Button>
        </>
      }
    >
      <div className={styles.editor}>
        <span>{t('incompletePairHint')}</span>
        <label className={styles.field}>
          <span className={styles.label}>{t('incompleteUser')}</span>
          <textarea
            className={styles.textarea}
            rows={3}
            value={user}
            onChange={(event) => setUser(event.target.value)}
          />
        </label>
        <div className={styles.actions}>
          {[false, true].map((value) => (
            <Button
              key={String(value)}
              variant={thinking === value ? 'primary' : 'outlined'}
              aria-pressed={thinking === value}
              size="s"
              onClick={() => setThinking(value)}
            >
              {t(value ? 'incompleteThinking' : 'incompleteAnswer')}
            </Button>
          ))}
        </div>
        {thinking && <span role="note">{t('incompleteThinkingHint')}</span>}
        <label className={styles.field}>
          <span className={styles.label}>{t('incompleteAssistant')}</span>
          <textarea
            className={styles.textarea}
            rows={5}
            value={assistant}
            onChange={(event) => setAssistant(event.target.value)}
          />
        </label>
      </div>
    </Modal>
  )
}
