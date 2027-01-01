export type Scene = 'coast' | 'forest'

type Brush = CanvasRenderingContext2D

// Use the same virtual stage for the postcard and the full-size view. Keep the
// character grid bounded even on ultra-wide screens, and circles circular.
export function landscape(scene: Scene, aspect: number, dark: boolean) {
  const h = 800
  const w = h * aspect
  const cell = Math.max(5, Math.min(7.5, w / 106), w / 248)
  const line = cell * 1.62
  const coast = scene === 'coast'
  const horizon = 570
  const sunX = w * (coast ? 0.16 : 0.76)
  const sunY = coast ? 516 : 174
  const radius = Math.min(w * 0.092, coast ? 74 : 64)
  const towerX = w * 0.935
  const unit = Math.min(9, w / 125)
  const lampY = horizon - 40 - 15 * unit
  const sky = coast
    ? dark
      ? ['#11162e', '#603656', '#bc5754', '#ffae62']
      : ['#9abbdc', '#f6c2bd', '#ffaf84', '#ffdd86']
    : dark
      ? ['#071429', '#163951', '#276164', '#85b9a7']
      : ['#769fbc', '#b1d7cf', '#e5ecd1', '#f9e4b9']

  function font(ctx: Brush, size: number) {
    ctx.font = `bold ${size}px ui-monospace, 'DejaVu Sans Mono', monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
  }

  function glow(ctx: Brush, x: number, y: number, r: number, color: string) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, r)
    light.addColorStop(0, color)
    // Canvas interpolates RGB as well as alpha. Fading to transparent black
    // would put a grey ring around the moon in light mode.
    light.addColorStop(1, color.slice(0, 7) + '00')
    ctx.fillStyle = light
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  function paint(ctx: Brush) {
    // Deterministic grain: a resize or theme change should not shuffle the stars.
    let seed = 317
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const gradient = ctx.createLinearGradient(0, 0, 0, horizon)
    sky.forEach((color, i) => gradient.addColorStop(i / 3, color))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)
    glow(ctx, sunX, sunY, radius * 3.6, coast ? '#ffe27c' : '#effffd')
    font(ctx, line)
    ctx.fillStyle = '#fffbe8'
    for (let i = 0; i < w / 5; i++) {
      ctx.globalAlpha = random() * 0.8
      ctx.fillText(i % 14 ? '·' : '+', w * random(), random() * 390)
    }
    ctx.globalAlpha = 1
    ctx.beginPath()
    ctx.arc(sunX, sunY, radius, 0, Math.PI * 2)
    ctx.fill()
    for (let y = sunY - radius; y < sunY + radius; y += line) {
      for (let x = sunX - radius; x < sunX + radius; x += cell) {
        if (Math.hypot(x - sunX, y - sunY) > radius) {
          continue
        }
        ctx.fillStyle = coast ? '#ffb54996' : '#74b6c050'
        ctx.fillText(coast ? (y > sunY ? '=' : ':') : random() < 0.3 ? 'o' : '.', x, y)
      }
    }
    // Long broken cloud banks, with a thin warm rim along the lower edge.
    for (let i = 0; i < 14; i++) {
      const cx = random() * w,
        cy = 76 + random() * 390,
        span = (0.1 + random() * 0.24) * w
      for (let x = -span; x < span; x += cell) {
        const depth = (1 - (x / span) ** 2) * (2 + Math.sin(x / 29) + random() * 1.6)
        for (let j = 0; j < depth; j++) {
          ctx.fillStyle = j === 0 ? '#fff0c8a8' : coast ? '#ffe5db59' : '#dafdeb4a'
          ctx.fillText(
            j === 0 ? '_' : random() < 0.5 ? '~' : '-',
            cx + x,
            cy - j * line + Math.sin(x / 48) * 5
          )
        }
      }
    }
    const ridges = coast
      ? dark
        ? ['#52405e', '#343651']
        : ['#b97780', '#846685']
      : dark
        ? ['#3c7278', '#285360', '#153947', '#0b2533']
        : ['#89b6ae', '#619998', '#397578', '#244f5c']
    ridges.forEach((ink, i) => {
      ctx.fillStyle = ink
      for (let x = 0; x < w + cell; x += cell) {
        const u = x / w
        const fold =
          Math.sin(u * 17 + i * 4) + 0.46 * Math.sin(u * 31 + i) + 0.18 * Math.sin(x / 14)
        const crest = coast
          ? 580 + i * 24 - 100 * Math.abs(u - 0.2) + fold * 17
          : 320 + i * 98 + fold * 42 + 94 * Math.sin(u * Math.PI)
        const top = Math.round((crest + random() * line) / line) * line
        const bottom = coast ? horizon : h
        ctx.globalAlpha = 0.66
        ctx.fillRect(x - cell / 2, top, cell + 0.35, Math.max(0, bottom - top))
        ctx.globalAlpha = 1
        for (let y = top; y < bottom; y += line) {
          ctx.fillText(y === top ? '^' : random() < 0.5 ? '/' : '#', x, y)
        }
        if (!coast && i > 0 && random() < 0.34) {
          const height = Math.floor((1 + random() * 3) * i)
          for (let j = 0; j < height; j++) {
            const count = Math.floor(j * 0.25 + (j % 3) * 0.35)
            ctx.fillText('/'.repeat(count) + 'A' + '\\'.repeat(count), x, top - (height - j) * line)
          }
        }
      }
    })
    if (!coast) {
      // Close, individually silhouetted firs frame the valley. Each tier starts
      // a little wider; leave the central opening clear for the composer.
      ctx.fillStyle = dark ? '#071f2b' : '#123f48'
      for (const [position, rows] of [
        [0.01, 19],
        [0.1, 13],
        [0.84, 11],
        [0.945, 22],
        [1, 15],
      ]) {
        const x = w * position
        for (let j = 0; j < rows; j++) {
          const n = Math.floor(j * 0.21 + (j % 5) * 0.7)
          ctx.fillText('/'.repeat(n) + '|' + '\\'.repeat(n), x, h - (rows - j) * line)
        }
        ctx.fillText('||', x, h - line / 2)
      }
      return
    }
    const water = ctx.createLinearGradient(0, horizon, 0, h)
    water.addColorStop(0, dark ? '#95546a' : '#ed9690')
    water.addColorStop(0.42, dark ? '#3e4366' : '#7394b0')
    water.addColorStop(1, dark ? '#101e3b' : '#285375')
    ctx.fillStyle = water
    ctx.fillRect(0, horizon, w, h - horizon)
    for (let y = horizon; y < h; y += line) {
      for (let x = 0; x < w; x += cell) {
        const glint = Math.abs(x - sunX) < radius * (0.3 + random() * 1.4)
        ctx.fillStyle = glint ? '#ffd488' : random() < 0.5 ? '#ffc9b569' : '#152c565e'
        ctx.fillText(random() < 0.5 ? '~' : '=', x, y)
      }
    }
    for (let x = w * 0.51; x < w + cell; x += cell) {
      const slope = Math.max(0, towerX - x) / w
      const edge = 540 + 390 * slope + 920 * slope ** 2 + 9 * Math.sin(x / 23) + random() * 9
      if (edge >= h) {
        continue
      }
      ctx.fillStyle = dark ? '#201e37' : '#443958'
      ctx.fillRect(x - cell / 2, edge, cell + 1, h - edge)
      for (let y = edge; y < h; y += line) {
        ctx.fillStyle = y === edge ? '#f09467' : random() < 0.5 ? '#c175674d' : '#a785b553'
        ctx.fillText(y === edge ? '^' : random() < 0.4 ? '%' : '/', x, y)
      }
    }
    // Beacon, gallery rail and striped masonry, built on a finer type grid.
    font(ctx, unit * 1.72)
    const tower = [
      '|',
      '/^\\',
      '/###\\',
      '/=====\\',
      '|*|',
      '|*|',
      '[=======]',
      '|##|',
      '|  |',
      '|::|',
      '|###|',
      '|###|',
      '|   |',
      '| . |',
      '| ## |',
      '| ## |',
      '|_##_|',
    ]
    tower.forEach((row, i) => {
      const y = lampY + (i - 4) * unit * 1.55
      if (i >= 4) {
        ctx.fillStyle = i < 6 ? '#fffacb' : i === 7 || i === 10 || i === 11 ? '#b73738' : '#ffe4c5'
        ctx.fillRect(
          towerX - (unit * row.length) / 2,
          y - unit * 0.8,
          unit * row.length,
          unit * 1.65
        )
      }
      ctx.fillStyle = i === 10 || i === 11 ? '#942e3b' : '#34223c'
      ctx.fillText(row, towerX, y)
    })
  }

  function animate(ctx: Brush, t: number) {
    font(ctx, line)
    if (coast) {
      const reach = w * (0.2 + 0.17 * Math.sin(t * 0.75))
      const beam = ctx.createLinearGradient(towerX, 0, towerX - reach, 0)
      beam.addColorStop(0, '#ffffc9cf')
      beam.addColorStop(1, '#fff6bd00')
      ctx.fillStyle = beam
      ctx.beginPath()
      ctx.moveTo(towerX, lampY)
      ctx.lineTo(towerX - reach, lampY - 10 - reach * 0.22)
      ctx.lineTo(towerX - reach, lampY + 10)
      ctx.fill()
      glow(ctx, towerX, lampY, unit * (5 + Math.sin(t * 2)), '#fffabd')
      for (let j = 0; j < 18; j++) {
        const y = horizon + 7 + j * 13 + Math.sin(t + j) * 3
        for (let i = 0; i < 15; i++) {
          const x = (i * 73 + j * 37 + t * 10) % (w * (0.79 - j * 0.015))
          ctx.globalAlpha = 0.42 + 0.37 * Math.sin(t * 1.6 + i + j * 0.7)
          ctx.fillStyle = Math.abs(x - sunX) < radius ? '#fffbc4' : '#d2f9ff'
          ctx.fillText(i % 3 ? '~~' : '---', x, y)
        }
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = dark ? '#f8ccba' : '#503a5c'
      for (let i = 0; i < 5; i++) {
        const x = ((t * 12 + w * 0.26 + i * 32) % (w + 80)) - 40
        ctx.fillText(
          Math.sin(t * 2 + i) > 0 ? '\\_/' : '-v-',
          x,
          161 + Math.sin(i * 2 + t * 0.48) * 26
        )
      }
    } else {
      for (let j = 0; j < 5; j++) {
        const y = 376 + j * 73 + Math.sin(t * 0.3 + j) * 12
        const fog = ctx.createLinearGradient(0, y - 51, 0, y + 51)
        fog.addColorStop(0, '#a4dfd000')
        fog.addColorStop(0.5, dark ? '#96e0cd38' : '#ddffeb66')
        fog.addColorStop(1, '#a4dfd000')
        ctx.fillStyle = fog
        ctx.fillRect(0, y - 51, w, 102)
        ctx.fillStyle = '#d4fbea6b'
        for (let i = 0; i < 40; i++) {
          ctx.fillText(
            i % 2 ? '~' : '--',
            ((i * 43 + t * 10 + j * 31) % (w + 24)) - 12,
            y + Math.sin(i + j) * 17
          )
        }
      }
      for (let i = 0; i < 32; i++) {
        const x = ((i * 137) % w) + 12 * Math.sin(i + t * 0.5),
          y = 510 + ((i * 79) % 283) + 18 * Math.cos(i * 2 + t * 0.43)
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 1.3 + i)
        glow(ctx, x, y, 13, '#fbf58aaf')
        ctx.fillStyle = '#fffdab'
        ctx.fillText(i % 4 ? '·' : '+', x, y)
      }
      ctx.globalAlpha = 1
    }
  }
  return { w, h, paint, animate }
}
