import './paper.css'

/** Two offset ink impressions. No remote fonts, bitmaps or animation loop. */
export function Paper({ preview = false }: { preview?: boolean }) {
  return (
    <div className={preview ? 'paper-sample' : 'paper-stage'} aria-hidden="true">
      <svg viewBox="-120 -120 240 240" fill="none" stroke="currentColor" strokeWidth="0.58">
        {Array.from({ length: 38 }, (_, i) => (
          <path
            key={i}
            transform={`rotate(${(i * 360) / 38})`}
            d="M 0,12 C -18,26 -35,88 -8,105 C 12,119 38,81 0,12 Z"
          />
        ))}
      </svg>
      {preview && <span>Aa</span>}
    </div>
  )
}
