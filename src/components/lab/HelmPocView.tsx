import { useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { copyText } from '../../utils/clipboard.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import {
  POC_RECIPES,
  recipeById,
  renderPocRequest,
  runPocRecipe,
  type PocRunResult,
} from '../../services/helm/poc.js'
import { deriveNextAction, playbookFor } from '../../services/helm/autonomy.js'
import styles from './HelmPocView.module.css'

/**
 * helm-d PoC 工作台（试验台，2.7.52）：配方是数据不是扫描器——
 * 选配方、填目标 URL、生成可粘贴的 curl 对照命令（正/负各一条），
 * 或在本页直接尝试（浏览器 fetch：跨目标多被 CORS 拦，命中判定按上游三态）。
 * 底部附 autonomy 工作包首行建议（playbook + deriveNextAction）。
 */

const VERDICT_TONE: Record<string, string> = {
  verified: 'ok',
  refuted: 'bad',
  inconclusive: 'warn',
}

function toCurl(url: string, request: { method: string; headers?: Record<string, string>; body?: string }): string {
  const parts = [`curl -i -X ${request.method} ${JSON.stringify(url)}`]
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    parts.push(`-H ${JSON.stringify(`${key}: ${value}`)}`)
  }
  if (request.body !== undefined) {
    parts.push(`--data ${JSON.stringify(request.body)}`)
  }
  return parts.join(' ')
}

export const HelmPocView = () => {
  const t = useTranslate()
  const [recipeId, setRecipeId] = useState(POC_RECIPES[0].id)
  const [url, setUrl] = useState('https://example.com/api/item?id=1')
  const [goal, setGoal] = useState('')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<PocRunResult | null>(null)

  const recipe = useMemo(() => recipeById(recipeId) ?? POC_RECIPES[0], [recipeId])

  const curls = useMemo(() => {
    const positive = renderPocRequest(recipe.positive, {})
    const negative = renderPocRequest(recipe.negative, {})
    return { positive: toCurl(url, positive), negative: toCurl(url, negative) }
  }, [recipe, url])

  const packetLine = useMemo(() => {
    if (goal.trim() === '') {
      return null
    }
    const input = { mode: 'lab', goal, hypotheses: [], findings: [], evidence: [] }
    return { playbook: playbookFor(goal), next: deriveNextAction(input) }
  }, [goal])

  const attempt = async () => {
    setRunning(true)
    setResult(null)
    try {
      setResult(await runPocRecipe(recipe, url))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className={styles.view}>
      <div className={styles.grid}>
        <label className={styles.field}>
          <span className={styles.label}>{t('labHelmPocRecipe')}</span>
          <select
            className={styles.select}
            aria-label={t('labHelmPocRecipe')}
            value={recipeId}
            onChange={(event) => setRecipeId(event.target.value)}
          >
            {POC_RECIPES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id} · {item.vulnClass}
                {item.safe ? '' : ` (${t('labHelmPocUnsafe')})`}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.fieldWide}>
          <span className={styles.label}>{t('labHelmPocTarget')}</span>
          <input
            className={styles.input}
            value={url}
            aria-label={t('labHelmPocTarget')}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
      </div>
      <p className={styles.desc}>{recipe.description}</p>
      <div className={styles.actions}>
        <Button
          size="s"
          variant="outlined"
          onClick={() => {
            void copyText(`${curls.positive}\n${curls.negative}`).then((done) => {
              showToast({ key: done ? 'copied' : 'copyFailed' })
            })
          }}
        >
          {t('labHelmPocCopyCurl')}
        </Button>
        <Button size="s" variant="primary" disabled={running} onClick={() => void attempt()}>
          {running ? t('labHelmPocRunning') : t('labHelmPocRun')}
        </Button>
      </div>
      <pre className={styles.curl} data-helm-poc-curl>
        {`${curls.positive}\n${curls.negative}`}
      </pre>
      {result ? (
        <div className={styles.verdict} data-helm-poc-verdict data-tone={VERDICT_TONE[result.verdict]}>
          <strong>{result.verdict}</strong> · {result.reason}
          {result.positiveStatus !== undefined ? ` · +${result.positiveStatus}/-${result.negativeStatus}` : ''}
        </div>
      ) : null}
      <p className={styles.note}>{t('labHelmPocCorsNote')}</p>
      <div className={styles.packet}>
        <label className={styles.fieldWide}>
          <span className={styles.label}>{t('labHelmPocGoal')}</span>
          <input
            className={styles.input}
            value={goal}
            placeholder={t('labHelmPocGoalPlaceholder')}
            aria-label={t('labHelmPocGoal')}
            onChange={(event) => setGoal(event.target.value)}
          />
        </label>
        {packetLine ? (
          <pre className={styles.packetBody} data-helm-autonomy-packet>
            {`playbook: ${packetLine.playbook}\nnext: ${packetLine.next}`}
          </pre>
        ) : null}
      </div>
    </div>
  )
}
