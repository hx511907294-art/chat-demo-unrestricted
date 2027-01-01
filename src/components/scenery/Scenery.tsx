import { useEffect, useRef } from 'react'
import { useSettings } from '../../services/settings.js'
import { landscape, type Scene } from './landscape.js'
import './scenery.css'
import { Design } from './Design.js'
import { Paper } from './Paper.js'
import './custom.css'

export function Scenery() {
  const scene = useSettings((state) => state.appearance)
  const options = useSettings((state) => state.appearanceProfiles[scene])
  if (options?.background === false || scene === 'classic') {
    return null
  }
  if (scene === 'claude') {
    return <Paper />
  }
  if (scene === 'material' || scene === 'aero') {
    return <Design key={scene} scene={scene} />
  }
  return <Stage key={scene} scene={scene} speed={options?.motion === false ? 0 : options?.speed} />
}

export function ScenePreview({ scene }: { scene: Scene }) {
  return <Stage scene={scene} preview />
}

function Stage({
  scene,
  preview = false,
  speed = 1,
}: {
  scene: Scene
  preview?: boolean
  speed?: number
}) {
  const base = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = base.current
    const motion = overlay.current
    if (!canvas) {
      return
    }
    const still = canvas.getContext('2d')
    const moving = motion?.getContext('2d') ?? still
    if (!still || !moving) {
      return
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number | undefined
    function render() {
      window.clearTimeout(timer)
      if (!canvas || !still || !moving || document.hidden) {
        return
      }
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) {
        return
      }
      // Limit GPU memory on retina screens; only the transparent highlights animate.
      const scale = Math.min(
        window.devicePixelRatio || 1,
        preview ? 3 : 1.5,
        Math.sqrt(2400000 / (width * height))
      )
      const view = landscape(
        scene,
        width / height,
        document.body.hasAttribute('data-ds-dark-theme')
      )
      for (const ctx of new Set([still, moving])) {
        ctx.canvas.width = Math.round(width * scale)
        ctx.canvas.height = Math.round(height * scale)
        ctx.setTransform(ctx.canvas.width / view.w, 0, 0, ctx.canvas.height / view.h, 0, 0)
      }
      view.paint(still)
      const paused = preview || !speed || reduced.matches || !motion
      const frame = () => {
        if (!paused) {
          moving.clearRect(0, 0, view.w, view.h)
        }
        view.animate(moving, paused ? 1.2 : (performance.now() * speed) / 1000)
        if (!paused) {
          timer = window.setTimeout(frame, width < 600 ? 125 : 100)
        }
      }
      frame()
    }
    const size = new ResizeObserver(render)
    size.observe(canvas)
    const theme = new MutationObserver(render)
    theme.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
    document.addEventListener('visibilitychange', render)
    reduced.addEventListener('change', render)
    return () => {
      window.clearTimeout(timer)
      size.disconnect()
      theme.disconnect()
      document.removeEventListener('visibilitychange', render)
      reduced.removeEventListener('change', render)
    }
  }, [scene, preview, speed])
  return (
    <div className={preview ? 'scene-preview' : 'scene-stage'} aria-hidden="true">
      <canvas ref={base} />
      {!preview && <canvas ref={overlay} />}
    </div>
  )
}
