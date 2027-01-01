import { useId } from 'react'
import './design.css'

/** The same composition is used at thumbnail and window size. No images or remote fonts. */
export function Design({
  scene,
  preview = false,
}: {
  scene: 'material' | 'aero'
  preview?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      className={`design-wall design-${scene}${preview ? ' design-sample' : ''}`}
    >
      {scene === 'material' ? <Shapes /> : <Aurora />}
    </div>
  )
}

function Shapes() {
  return (
    <>
      <svg className="design-bloom" viewBox="0 0 400 400">
        <g fill="currentColor">
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse
              key={i}
              cx="200"
              cy="121"
              rx="55"
              ry="117"
              transform={`rotate(${30 * i} 200 200)`}
            />
          ))}
        </g>
        <circle cx="200" cy="200" r="109" fill="var(--shape-pink)" />
        <path
          d="M113 200Q200 200 200 113Q200 200 287 200Q200 200 200 287Q200 200 113 200"
          fill="var(--shape-paper)"
        />
      </svg>
      <svg className="design-stack" viewBox="0 0 540 420">
        <g transform="rotate(-33 265 180)">
          <rect x="0" y="35" width="415" height="145" rx="72" fill="var(--shape-pink)" />
          <rect x="0" y="180" width="530" height="145" rx="72" fill="currentColor" />
          <rect x="0" y="325" width="415" height="145" rx="72" fill="var(--shape-mint)" />
          <circle cx="343" cy="107" r="47" fill="var(--shape-paper)" />
          <path
            d="M300 253H445M399 207L445 253L399 299"
            strokeWidth="14"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            stroke="var(--shape-paper)"
          />
        </g>
      </svg>
    </>
  )
}

function Aurora() {
  // Distinct IDs prevent the preview's paint servers from recolouring the active scene.
  const key = useId()
  return (
    <svg className="design-aurora" viewBox="0 0 1200 800" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`${key}-ribbon`} x1="0" x2="0.22" y1="0" y2="1">
          <stop stopColor="#c6ff7b" stopOpacity="0" />
          <stop offset=".45" stopColor="#77ffce" stopOpacity=".16" />
          <stop offset=".76" stopColor="#c4ffbd" stopOpacity=".55" />
          <stop offset="1" stopColor="#fafed4" stopOpacity=".9" />
        </linearGradient>
        <linearGradient id={`${key}-azure`} x1="0" x2="0.1" y1="1" y2="0">
          <stop stopColor="#02386a" stopOpacity="0" />
          <stop offset=".8" stopColor="#5ae1ff" stopOpacity=".16" />
          <stop offset="1" stopColor="#cbfaff" stopOpacity=".85" />
        </linearGradient>
        <radialGradient id={`${key}-flare`}>
          <stop stopColor="white" />
          <stop offset=".25" stopColor="#e6ffff" stopOpacity=".44" />
          <stop offset="1" stopColor="#b7ffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="design-tide">
        <path d="M-200 430 C320 1080 876 425 1440 540 V-100 H-200Z" fill={`url(#${key}-ribbon)`} />
        <path d="M-200 850 C310 220 790 1100 1440 130 V950 H-200Z" fill={`url(#${key}-azure)`} />
        <path d="M-200 575 C260 840 990 855 1440 60 V900 H-200Z" fill={`url(#${key}-azure)`} />
        <g fill="none" stroke="#e6ffff" strokeWidth="1.3">
          {[0, 9, 28, 66].map((gap, i) => (
            <path
              key={gap}
              opacity={0.8 - i * 0.2}
              d={`M-200 ${430 - gap} C320 ${1080 - gap} 876 ${425 + gap} 1440 ${540 - gap * 3}`}
            />
          ))}
        </g>
        <ellipse cx="848" cy="600" rx="155" ry="65" fill={`url(#${key}-flare)`} />
      </g>
      <g className="design-veil" fill={`url(#${key}-ribbon)`}>
        <path d="M-170 -65 Q450 555 1390 46 V-210 H-170Z" opacity=".36" />
        <path d="M-170 505 Q480 -70 1390 86 V-210 H-170Z" opacity=".42" />
        <path d="M-170 446 Q460 -73 1390 86" stroke="#efffff" opacity=".42" fill="none" />
      </g>
    </svg>
  )
}
