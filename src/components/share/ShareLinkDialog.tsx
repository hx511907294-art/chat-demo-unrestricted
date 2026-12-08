import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { copyText } from '../../utils/clipboard.js'
import type { ShareEncryption } from '../../services/share/crypto.js'
import { ShortlinkError, createShortLink } from '../../services/share/shortlink.js'
import { useSettings } from '../../services/settings.js'
import { SHARE_ENCRYPTION_LABELS } from './labels.js'
import { SignatureIdentity } from './SignatureIdentity.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './ShareLinkDialog.module.css'

/**
 * 分享链接结果弹窗：与官方一致先给出「创建并复制」的结果，再展示链接本身、
 * 复制按钮与「任何获得链接的人都可以查看」的提醒。
 * 2.7.50：签名分享在链接下方展示公钥指纹+色块（与查看端同算法独立渲染，肉眼可比）；
 * 长链接后可一键调用短链 Worker 生成短链。
 */
export const ShareLinkDialog = ({
  link,
  backend,
  sealed,
  sign,
  localOnly,
  onClose,
}: {
  link: string | null
  backend: 'fragment' | 'paste'
  /** 加密分享：算法、是否阅后即焚与是否需要密码 */
  sealed: { algorithm: ShareEncryption; burn: boolean; password: boolean } | null
  /** 本次分享实际使用的签名身份（未签名=null） */
  sign: { algo: string; pk: string } | null
  /** 链接指向本机地址：别人打不开，提示去填分享站点 */
  localOnly: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const shortlinkEndpoint = useSettings((state) => state.shareShortlinkEndpoint)
  const [copied, setCopied] = useState(false)
  const [shortLink, setShortLink] = useState<string | null>(null)
  const [shortBusy, setShortBusy] = useState(false)
  const [shortCopied, setShortCopied] = useState(false)
  if (link === null) {
    return null
  }
  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true)
      showToast({ key: 'shareLinkCopiedToast' })
    } else {
      showToast({ key: 'shareLinkCopyFailed' })
    }
  }
  const copyShort = async () => {
    if (shortLink !== null && (await copyText(shortLink))) {
      setShortCopied(true)
      showToast({ key: 'shareLinkCopiedToast' })
    }
  }
  const generate = async () => {
    setShortBusy(true)
    try {
      setShortLink(await createShortLink(shortlinkEndpoint, link))
      setShortCopied(false)
    } catch (error) {
      const message = error instanceof ShortlinkError ? error.message : 'network'
      showToast({
        key:
          message === 'not-configured'
            ? 'shareShortlinkNotConfigured'
            : message === 'too-long'
              ? 'shareShortlinkTooLong'
              : message === 'forbidden'
                ? 'shareShortlinkForbidden'
                : 'shareShortlinkFailed',
      })
    } finally {
      setShortBusy(false)
    }
  }
  return (
    <Modal
      title={t('shareLinkDialogTitle')}
      closable
      onClose={onClose}
      footer={
        <Button size="m" variant="outlined" onClick={onClose}>
          {t('close')}
        </Button>
      }
    >
      <p className={styles.warning}>{t('shareLinkWarning')}</p>
      <div className={styles.linkRow}>
        <input
          className={styles.link}
          readOnly
          value={link}
          aria-label={t('shareLinkDialogTitle')}
          onFocus={(event) => event.target.select()}
        />
        <Button size="s" variant="outlined" onClick={copy}>
          {copied ? t('copied') : t('copy')}
        </Button>
      </div>
      <div className={styles.shortRow} data-share-shortlink-row>
        <Button size="s" variant="outlined" disabled={shortBusy} onClick={() => void generate()}>
          {shortBusy ? t('shareShortlinkBusy') : t('shareShortlinkButton')}
        </Button>
        {shortLink !== null ? (
          <>
            <input
              className={styles.link}
              readOnly
              value={shortLink}
              data-share-shortlink
              aria-label={t('shareShortlinkButton')}
              onFocus={(event) => event.target.select()}
            />
            <Button size="s" variant="outlined" onClick={() => void copyShort()}>
              {shortCopied ? t('copied') : t('copy')}
            </Button>
          </>
        ) : null}
      </div>
      {sealed !== null ? (
        <p className={styles.sealedNote}>
          {t(sealed.burn ? 'shareSealedNote' : 'shareSealedNoteNoBurn', {
            alg: t(SHARE_ENCRYPTION_LABELS[sealed.algorithm]),
          })}
          {sealed.password ? ` ${t('shareSealedPasswordNote')}` : ''}
        </p>
      ) : null}
      {sign !== null ? (
        <div className={styles.signBlock} data-share-sign-identity>
          <p className={styles.sealedNote}>{t('shareLinkSignedNote', { algo: sign.algo })}</p>
          <SignatureIdentity pk={sign.pk} algo={sign.algo} dense />
        </div>
      ) : null}
      {localOnly ? <p className={styles.localNote}>{t('shareLocalhostNote')}</p> : null}
      <p className={styles.note}>
        {backend === 'paste' ? t('shareLinkPasteNote') : t('shareLinkFragmentNote')}
      </p>
    </Modal>
  )
}
