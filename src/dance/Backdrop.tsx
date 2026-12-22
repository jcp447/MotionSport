import { memo } from 'react'
import type { Song } from './chart'

function Scenery({ song }: { song: Song }) {
  const island = song.id === 'lagoon',
    city = song.id === 'metro'
  return (
    <svg className="backline" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="skyline" x2="0" y2="1">
          <stop stopColor={island ? '#131144' : city ? '#10032e' : '#230418'} />
          <stop offset=".49" stopColor={island ? '#00779b' : city ? '#52268b' : '#9d1143'} />
          <stop offset=".77" stopColor={island ? '#ff8b67' : city ? '#e758db' : '#ff9229'} />
        </linearGradient>
        <linearGradient id="discLight" x2="0" y2="1">
          <stop stopColor="#fff5a2" />
          <stop offset="1" stopColor="#ff266a" />
        </linearGradient>
        <pattern id="office" width="21" height="22" patternUnits="userSpaceOnUse">
          <rect width="12" height="4" fill="#6ceaff" opacity=".52" />
        </pattern>
        <g id="frond">
          {Array.from({ length: 25 }, (_, i) => (
            <path
              key={i}
              transform={
                'translate(' +
                i * 9 +
                ' ' +
                (0.003 * (i * 9 - 83) ** 2 - 20) +
                ') rotate(' +
                (i * 2 - 21) +
                ')'
              }
              d="M0 0 Q28 15 38 86 Q22 40 0 19Z"
            />
          ))}
          <path d="M0 8Q104 -48 238 69Q110 -25 0 24" />
        </g>
      </defs>
      <rect width="1600" height="900" fill="url(#skyline)" />
      <g className="d-sun">
        <circle cx="800" cy="410" r="290" fill={city ? '#caeeff' : 'url(#discLight)'} />
        {Array.from({ length: 13 }, (_, i) => (
          <rect
            key={i}
            x="500"
            y={410 + 22 * i}
            width="600"
            height={1 + i * 1.25}
            fill={city ? '#52268b' : island ? '#de6a78' : '#aa1744'}
          />
        ))}
      </g>
      {[0, 1].map((side) => (
        <g key={side} transform={side ? 'translate(1600) scale(-1 1)' : ''}>
          {island ? (
            <g fill="#12143a">
              <path d="M0 670L0 480 Q325 482 500 632L830 672Z" opacity=".62" />
              {[0, 1].map((i) => (
                <g key={i} transform={i ? 'translate(315 320) scale(.57)' : 'translate(137 170)'}>
                  <path d="M-70 580Q22 285 0 0Q-1 312 -142 580" />
                  {[-92, -42, 2, 48, 92, 145, 197].map((a) => (
                    <use key={a} href="#frond" transform={'rotate(' + a + ')'} />
                  ))}
                </g>
              ))}
            </g>
          ) : city ? (
            <g>
              {Array.from({ length: 15 }, (_, i) => {
                const h = 140 + 295 * Math.sin(i * 11.94 + 1) ** 2 * (1 - i / 16)
                return (
                  <g key={i} transform={'translate(' + i * 55 + ' ' + (680 - h) + ')'}>
                    <rect width="74" height={h} fill="#120f39" stroke="#ad55fc" strokeWidth="2" />
                    <rect width="58" height={h} fill="url(#office)" />
                    <path d="M5 0V-25H37V0M14 -25V-61" stroke="#52d9ff" strokeWidth="3" fill="#23134e" />
                  </g>
                )
              })}
            </g>
          ) : (
            <g fill="#250828">
              {Array.from({ length: 9 }, (_, i) => (
                <path
                  key={i}
                  d={`M${90 * i - 50} 690 l72 ${-100 - 250 * Math.cos(i * 23) ** 2} l94 370`}
                  stroke="#ff6153"
                  strokeWidth="4"
                />
              ))}
              <ellipse
                cx="800"
                cy="408"
                rx="705"
                ry="80"
                fill="none"
                stroke="#fff4af"
                strokeWidth="8"
                transform="rotate(-16 800 408)"
                opacity=".6"
              />
            </g>
          )}
        </g>
      ))}
    </svg>
  )
}
export const Backdrop = memo(Scenery)
