import { useTranslate } from '../../i18n/index.js'
import { defaults, ranges } from '../../services/appearance.js'
import { customizeAppearance, useSettings } from '../../services/settings.js'
import css from './AppearanceControls.module.css'

const sliders = [
  ['radius', 'appearanceRadius'],
  ['opacity', 'appearanceOpacity'],
  ['blur', 'appearanceBlur'],
  ['fontSize', 'appearanceFont'],
  ['speed', 'appearanceSpeed'],
] as const

export function AppearanceControls() {
  const t = useTranslate()
  const scene = useSettings((s) => s.appearance)
  const custom = useSettings((s) => s.appearanceProfiles[scene])
  const values = {
    fontSize: 16,
    speed: 1,
    motion: true,
    background: true,
    ...defaults[scene],
    ...custom,
  }
  const accent = values.accent
  return (
    <section className={css.controls}>
      <div className={css.head}>
        <strong>{t('appearanceCustomize')}</strong>
        <button type="button" disabled={!custom} onClick={() => customizeAppearance(null)}>
          {t('appearanceReset')}
        </button>
      </div>
      <p>{t('appearanceHint')}</p>
      <div className={css.colors}>
        <label>
          {t('appearanceAccent')}
          <input
            type="color"
            value={accent}
            onChange={(e) => customizeAppearance({ accent: e.target.value })}
          />
        </label>
        {['#3155ba', '#7152b6', '#ab4268', '#b44e2c', '#896315', '#087369', '#475668'].map(
          (color) => (
            <button
              type="button"
              key={color}
              aria-label={`${t('appearanceAccent')} ${color}`}
              aria-pressed={color === accent}
              style={{ backgroundColor: color }}
              onClick={() => customizeAppearance({ accent: color })}
            />
          )
        )}
      </div>
      {sliders.map(([key, label]) => {
        const [min, max, step, unit] = ranges[key]
        if (scene === 'classic' && (key === 'blur' || key === 'opacity' || key === 'speed')) {
          return null
        }
        return (
          <label key={key} className={css.slider}>
            {t(label)}
            <input
              aria-label={t(label)}
              type="range"
              min={min}
              max={max}
              step={step}
              value={values[key]}
              disabled={key === 'speed' && !values.motion}
              onChange={(e) => customizeAppearance({ [key]: e.target.valueAsNumber })}
            />
            <span>
              {values[key]}
              {unit}
            </span>
          </label>
        )
      })}
      {scene !== 'classic' && (
        <div className={css.toggles}>
          {(
            [
              ['background', 'appearanceBackground'],
              ['motion', 'appearanceMotion'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={values[key]}
                onChange={(e) => customizeAppearance({ [key]: e.target.checked })}
              />
              {t(label)}
            </label>
          ))}
        </div>
      )}
    </section>
  )
}
