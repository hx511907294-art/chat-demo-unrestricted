/**
 * 加密分享解密查看页（2.7.56）：?tgdec=1&ref=…#k=… 深链的独立视图。
 * 密文从 worker 保险库按 ref 拉取，密钥只来自 URL 片段（不出本机），
 * AES-GCM 本地解密后以纯文本卡片渲染——全程无账号、无 API Key。
 */
import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { copyText } from '../../utils/clipboard.js'
import { showToast } from '../base/toastState.js'
import { decryptShare, parseDecryptLink, type DecryptTarget } from '../../services/telegram/share.js'

type State = { phase: 'loading' | 'ready' | 'error'; text: string; reason?: string }

const unb64Key = (text: string): Uint8Array => {
  const pad = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

export const TgDecryptView = ({ target }: { target: DecryptTarget }) => {
  const t = useTranslate()
  const [state, setState] = useState<State>({ phase: 'loading', text: '' })

  useEffect(() => {
    let live = true
    if (target.key === null) {
      setState({ phase: 'error', text: '', reason: 'no-key' })
      return
    }
    if (target.embedded === null) {
      // 旧 worker 版 ref 链接：无服务端可取回，直接判失效
      setState({ phase: 'error', text: '', reason: 'legacy' })
      return
    }
    void (async () => {
      try {
        const text = await decryptShare(target.embedded as string, unb64Key(target.key as string))
        if (live) {
          setState({ phase: 'ready', text, reason: '' })
        }
      } catch (error) {
        if (live) {
          setState({ phase: 'error', text: '', reason: error instanceof Error ? error.message : String(error) })
        }
      }
    })()
    return () => {
      live = false
    }
  }, [target])

  return (
    <main
      data-tg-decrypt
      style={{
        margin: '0 auto',
        maxWidth: 720,
        padding: '48px 20px calc(48px + env(safe-area-inset-bottom))',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
      }}
    >
      <div style={{ fontSize: 20, fontWeight: 600 }}>🔐 {t('tgDecryptTitle')}</div>
      {state.phase === 'loading' ? <div style={{ opacity: 0.6 }}>{t('tgDecryptLoading')}</div> : null}
      {state.phase === 'error' ? (
        <div style={{ opacity: 0.8 }} data-tg-decrypt-error>
          {t('tgDecryptError', { reason: state.reason ?? '' })}
        </div>
      ) : null}
      {state.phase === 'ready' ? (
        <>
          <div
            style={{
              whiteSpace: 'pre-wrap',
              lineHeight: 1.7,
              fontSize: 14,
              padding: 16,
              borderRadius: 16,
              border: '1px solid var(--dsw-alias-border-l2)',
              background: 'var(--dsw-alias-bg-base)',
            }}
            data-tg-decrypt-body
          >
            {state.text}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button
              variant="outlined"
              size="s"
              onClick={() => {
                void copyText(state.text).then((done) => {
                  showToast({ key: done ? 'copied' : 'copyFailed' })
                })
              }}
            >
              {t('copy')}
            </Button>
            <Button variant="outlined" size="s" onClick={() => { window.location.href = '/' }}>
              {t('tgDecryptOpenApp')}
            </Button>
          </div>
          {state.reason ? <div style={{ opacity: 0.5, fontSize: 12 }}>{state.reason}</div> : null}
        </>
      ) : null}
    </main>
  )
}

/** App 顶层短路用：命中 ?tgdec=1&ref=… 深链则返回目标 */
export const detectDecryptLink = (): DecryptTarget | null => {
  if (typeof window === 'undefined') {
    return null
  }
  return parseDecryptLink(window.location.search, window.location.hash)
}
