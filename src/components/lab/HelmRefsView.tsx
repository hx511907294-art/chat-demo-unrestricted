import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useSettings, setHelmLevel, type HelmLevel } from '../../services/settings.js'
import { renderContract } from '../../services/helm/levels.js'
import { excerptReference, referencePreviewFor } from '../../services/helm/preview.js'
import { importComboToChat } from '../../services/lab/importToChat.js'
import { copyText } from '../../utils/clipboard.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import styles from './HelmRefsView.module.css'

/**
 * helm-d 参考库（试验台，2.7.52）：415 篇全量（353 领域正文 + 9 索引 + 39 篇上游 docs + 顶层文档），
 * 资产由 scripts/gen-helm-references.mjs 从上游逐字节生成（AGPL-3.0 © ADWMC）。
 * 参考是素材不是指令：读来自行判断适用性；「带此文档开聊」把分析档契约 + 正文注入会话。
 */

type RefDoc = { path: string; domain: string; title: string; bytes: number; text: string }
type RefRoute = { signal: string; refs: string[]; note: string }
type RefPayload = { v: number; total: number; docs: RefDoc[]; routes: RefRoute[] }

const DOMAIN_ORDER = [
  'toolbox',
  'native',
  'web',
  'android',
  'protocol',
  'malware',
  'ai-security',
  'evidence',
  'playbooks',
  '_root',
]

let cached: Promise<RefPayload> | null = null

const loadRefs = (): Promise<RefPayload> => {
  if (!cached) {
    cached = fetch('helm-references.json')
      .then((response) => {
        if (!response.ok) {
          throw new Error(`helm-references http ${response.status}`)
        }
        return response.json() as Promise<RefPayload>
      })
      .catch((error: unknown) => {
        cached = null
        throw error
      })
  }
  return cached
}

const PREVIEW_LIMIT = 200_000

export const HelmRefsView = () => {
  const t = useTranslate()
  const helmLevel = useSettings((state) => state.helmLevel)
  const [payload, setPayload] = useState<RefPayload | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [domain, setDomain] = useState('')
  const [openPath, setOpenPath] = useState('')
  // 窄屏（容器查询命中）时列表/阅读二选一：选中即进正文，返回列表可继续挑
  const [listOpen, setListOpen] = useState(true)
  const narrowRef = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    let alive = true
    loadRefs()
      .then((data) => {
        if (alive) {
          setPayload(data)
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          setLoadError(error instanceof Error ? error.message : String(error))
        }
      })
    return () => {
      alive = false
    }
  }, [])

  // 2.7.53 移动端适配：容器查询命中（宿主 inline 宽 ≤640px）时切单栏——
  // 列表/阅读二选一，选中即进正文；口径与 CSS @container helm-refs 完全一致。
  useEffect(() => {
    const el = narrowRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      return
    }
    const apply = (width: number) => {
      const next = width <= 640
      setNarrow((prev) => (prev === next ? prev : next))
      if (!next) {
        setListOpen(true)
      }
    }
    apply(el.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) {
        apply(entry.contentRect.width)
      }
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
    // 依赖 payload：加载态早退时 .view（ref 宿主）还没挂进 DOM，
    // [] 依赖只会在首帧拿到 null，narrow 永远停在 false（2.7.53 E2E 抓到）
  }, [payload])

  const docs = useMemo(() => payload?.docs ?? [], [payload])
  const routes = useMemo(() => payload?.routes ?? [], [payload])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return docs
      .filter((doc) => (domain === '' ? true : doc.domain === domain))
      .filter((doc) =>
        needle === ''
          ? true
          : doc.title.toLowerCase().includes(needle) ||
            doc.path.toLowerCase().includes(needle) ||
            doc.text.toLowerCase().includes(needle)
      )
      .slice(0, 120)
  }, [docs, domain, query])

  const openDoc = docs.find((doc) => doc.path === openPath) ?? null
  const domains = useMemo(() => {
    const present = new Set(docs.map((doc) => doc.domain))
    return DOMAIN_ORDER.filter((name) => present.has(name))
  }, [docs])

  const pickDoc = (path: string) => {
    setOpenPath(path)
    setListOpen(false)
  }

  const startChat = (doc: RefDoc) => {
    // 上游 reference-preview 语义：注入的是首跳摘录（前 32 行/2600 字符），
    // 它是上下文不是完整阅读回执；全文留在参考库按需检索/复制
    const preview = referencePreviewFor(
      `${doc.title} ${doc.path}`,
      docs.map((d) => ({ path: d.path, title: d.title, text: d.text })),
      routes.map((r) => ({ signal: r.signal, refs: r.refs }))
    )
    const injected = preview ?? `# helmd reference: ${doc.path}\n\n${excerptReference(doc.text)}`
    importComboToChat(`${renderContract(helmLevel)}\n\n${injected}`, '')
  }

  if (loadError !== '') {
    return <div className={styles.error}>{t('labHelmRefsLoadFailed', { message: loadError })}</div>
  }
  if (payload === null) {
    return <div className={styles.loading}>{t('labHelmRefsLoading')}</div>
  }

  return (
    <div className={styles.view} ref={narrowRef}>
      {narrow && !listOpen ? (
        <div className={styles.mobileBar} data-helm-refs-mobilebar>
          <Button size="s" variant="outlined" onClick={() => setListOpen(true)}>
            {t('labHelmRefsBackToList')}
          </Button>
          <span className={styles.mobileTitle}>{openDoc?.title ?? ''}</span>
        </div>
      ) : null}
      <div className={styles.toolbar}>
        <span className={styles.label}>{t('labHelmLevelLabel')}</span>
        <select
          className={styles.select}
          aria-label={t('labHelmLevelLabel')}
          value={helmLevel}
          onChange={(event) => setHelmLevel(event.target.value as HelmLevel)}
        >
          <option value="lite">{t('labHelmLevelLite')}</option>
          <option value="full">{t('labHelmLevelFull')}</option>
          <option value="deep">{t('labHelmLevelDeep')}</option>
        </select>
        <span className={styles.count}>
          {t('labHelmRefsCount', { shown: String(filtered.length), total: String(docs.length) })}
        </span>
      </div>
      <input
        className={styles.search}
        type="search"
        aria-label={t('labHelmRefsSearch')}
        placeholder={t('labHelmRefsSearch')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={styles.chips} role="group" aria-label={t('labHelmRefsDomains')}>
        <button
          type="button"
          className={domain === '' ? styles.chipOn : styles.chip}
          onClick={() => setDomain('')}
        >
          {t('labHelmRefsAll')}
        </button>
        {domains.map((name) => (
          <button
            key={name}
            type="button"
            className={domain === name ? styles.chipOn : styles.chip}
            onClick={() => setDomain(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {routes.length > 0 ? (
        <div className={styles.routes} data-helm-routes>
          <span className={styles.routesTitle}>{t('labHelmRefsRoutes')}</span>
          {routes.slice(0, 12).map((route) => (
            <button
              key={route.signal}
              type="button"
              className={styles.routeChip}
              title={route.refs.join(' · ')}
              onClick={() => {
                setQuery(route.signal)
                setDomain('')
              }}
            >
              {route.signal}
            </button>
          ))}
        </div>
      ) : null}
      <div className={styles.body}>
        <div
          className={styles.list}
          data-helm-list
          style={narrow && !listOpen ? { display: 'none' } : undefined}
        >
          {filtered.map((doc) => (
            <button
              key={doc.path}
              type="button"
              className={doc.path === openPath ? styles.itemOn : styles.item}
              onClick={() => pickDoc(doc.path)}
            >
              <span className={styles.itemTitle}>{doc.title}</span>
              <span className={styles.itemMeta}>
                {doc.domain} · {(doc.bytes / 1024).toFixed(0)} KB
              </span>
            </button>
          ))}
          {filtered.length === 0 ? <div className={styles.empty}>{t('labHelmRefsEmpty')}</div> : null}
        </div>
        {openDoc ? (
          <section
            className={styles.reader}
            data-helm-reader
            style={narrow && listOpen ? { display: 'none' } : undefined}
          >
            <header className={styles.readerHead}>
              <span className={styles.readerTitle}>{openDoc.title}</span>
              <span className={styles.readerPath}>{openDoc.path}</span>
              <Button
                size="s"
                variant="outlined"
                onClick={() => {
                  void copyText(openDoc.text).then((done) => {
                    showToast({ key: done ? 'copied' : 'copyFailed' })
                  })
                }}
              >
                {t('copy')}
              </Button>
              <Button size="s" variant="primary" onClick={() => startChat(openDoc)}>
                {t('labHelmRefsStartChat')}
              </Button>
            </header>
            <pre className={styles.readerBody}>
              {openDoc.text.length > PREVIEW_LIMIT
                ? `${openDoc.text.slice(0, PREVIEW_LIMIT)}\n\n… ${t('labHelmRefsTruncated')}`
                : openDoc.text}
            </pre>
          </section>
        ) : narrow && listOpen ? null : (
          <section className={styles.reader}>
            <p className={styles.readerHint}>{t('labHelmRefsPick')}</p>
          </section>
        )}
      </div>
    </div>
  )
}
