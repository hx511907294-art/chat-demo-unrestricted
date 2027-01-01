export const styles = ['classic', 'material', 'aero', 'claude', 'coast', 'forest'] as const
export type Appearance = (typeof styles)[number]

export const ranges = {
  radius: [0, 36, 1, 'px'],
  opacity: [72, 100, 1, '%'],
  blur: [0, 28, 1, 'px'],
  fontSize: [13, 23, 1, 'px'],
  speed: [0.5, 2, 0.1, '×'],
} as const
export type AppearanceOptions = Partial<Record<keyof typeof ranges, number>> & {
  accent?: string
  motion?: boolean
  background?: boolean
}
export type Profiles = Partial<Record<Appearance, AppearanceOptions>>

export const defaults = {
  classic: { accent: '#4169df', radius: 22, opacity: 100, blur: 0 },
  material: { accent: '#6750a4', radius: 28, opacity: 96, blur: 0 },
  aero: { accent: '#146394', radius: 10, opacity: 85, blur: 16 },
  claude: { accent: '#b44e2c', radius: 18, opacity: 100, blur: 0 },
  coast: { accent: '#a03f36', radius: 26, opacity: 92, blur: 0 },
  forest: { accent: '#11695c', radius: 14, opacity: 92, blur: 0 },
}

export const normalizeOptions = (raw: AppearanceOptions): AppearanceOptions => {
  const result: AppearanceOptions = {}
  if (typeof raw.accent === 'string' && /^#[\da-f]{6}$/i.test(raw.accent)) {
    result.accent = raw.accent
  }
  for (const key of ['motion', 'background'] as const) {
    if (typeof raw[key] === 'boolean') {
      result[key] = raw[key]
    }
  }
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max] = ranges[key]
    const n = raw[key]
    if (typeof n === 'number' && Number.isFinite(n)) {
      result[key] = Math.max(min, Math.min(max, n))
    }
  }
  return result
}

export const readProfiles = (text: string | null): Profiles => {
  const result: Profiles = {}
  try {
    const parsed = JSON.parse(text ?? '{}')
    for (const scene of styles) {
      if (parsed?.[scene]) {
        result[scene] = normalizeOptions(parsed[scene])
      }
    }
  } catch {
    return {}
  }
  return result
}

/** Preserve hue while darkening bright fills until white labels have 4.5:1 contrast. */
export function buttonColor(hex: string) {
  const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
  const linear = (n: number) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  const weights = [0.2126, 0.7152, 0.0722]
  while (rgb.reduce((sum, n, i) => sum + weights[i] * linear(n / 255), 0) > 1.05 / 4.5 - 0.05) {
    for (let i = 0; i < 3; i++) {
      rgb[i] = Math.floor(rgb[i] * 0.97)
    }
  }
  return `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`
}
