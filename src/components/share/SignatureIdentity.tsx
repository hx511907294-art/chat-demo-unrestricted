import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { fingerprintColorBlocks, keyFingerprint } from '../../services/share/pqc.js'
import styles from './SignatureIdentity.module.css'

/**
 * 端对端身份卡：公钥指纹 + 高对比色块 + 可展开完整公钥。
 * 分享页（生成端）与查看页（接收端）各自独立渲染同一算法的产物——
 * 两边指纹与色块序列一致，才说明公钥没被中间环节替换。
 */
export const SignatureIdentity = ({
  pk,
  algo,
  dense = false,
}: {
  pk: string
  algo?: string
  dense?: boolean
}) => {
  const t = useTranslate()
  const [fp, setFp] = useState('')
  useEffect(() => {
    let alive = true
    setFp('')
    void keyFingerprint(pk).then((value) => {
      if (alive) {
        setFp(value)
      }
    })
    return () => {
      alive = false
    }
  }, [pk])
  const blocks = useMemo(() => (fp ? fingerprintColorBlocks(fp) : []), [fp])
  return (
    <div className={styles.identity} data-sign-identity={dense ? 'dense' : 'full'}>
      <div className={styles.head}>
        <span className={styles.fp} data-sign-fp>
          {fp
            ? t('signIdentityFingerprint', { fp: fp.replace(/(.{4})/g, '$1 ').trim() })
            : t('signIdentityComputing')}
        </span>
        {algo ? <span className={styles.algo}>{algo}</span> : null}
      </div>
      <div className={styles.blocks} aria-hidden="true">
        {blocks.map((color, index) => (
          <span
            key={index}
            className={styles.block}
            data-sign-block={index}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      {dense ? null : (
        <details className={styles.fullKey}>
          <summary>{t('signIdentityFullKey')}</summary>
          <code className={styles.keyText}>{pk}</code>
        </details>
      )}
      <p className={styles.hint}>{t('signIdentityHint')}</p>
    </div>
  )
}
