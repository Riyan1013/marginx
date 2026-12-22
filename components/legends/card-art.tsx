/**
 * Market Legends card artwork: pure SVG, drawn on a 500 x 700 canvas.
 *
 * Layers (front face, bottom to top):
 *   FieldLayer   - teal-violet foil field, trade-route engraving, arched window scene
 *   (HTML foil)  - holographic sheen and sparkle that follow the pointer
 *   FrontOverlay - metal frame, arch bezel, score medallion, name plate, tier, stats
 *
 * Every element is decorative or shows a value passed in; nothing here
 * calculates a financial figure. Ids are prefixed per card (useId) so several
 * cards can share a page.
 */

import type { ReactNode } from "react"
import type { LegendCardData } from "@/lib/legends/types"

export const W = 500
export const H = 700

const SERIF = "var(--font-cinzel), Georgia, serif"
const SANS = "var(--font-geist-sans), system-ui, sans-serif"

// ---------------------------------------------------------------- geometry helpers

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  // Rounded so server and browser render identical attributes (no hydration drift).
  return [Math.round((cx + r * Math.cos(a)) * 100) / 100, Math.round((cy + r * Math.sin(a)) * 100) / 100]
}

const pt = ([x, y]: [number, number]) => `${x.toFixed(2)},${y.toFixed(2)}`

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
}

/** Light comes from the top left: 1 = facing the light, 0 = facing away. */
function lightAt(deg: number): number {
  return (Math.cos(((deg - 225) * Math.PI) / 180) + 1) / 2
}

// Arch window geometry
const AX = 250 // arch centre x
const AY = 250 // arch centre y (springline)
const AR_IN = 158 // window radius
const AR_OUT = 178 // bezel outer radius
const A_BOTTOM = 404

const archPath = (r: number, bottom: number) =>
  `M${AX - r},${bottom} V${AY} A${r},${r} 0 0 1 ${AX + r},${AY} V${bottom} Z`

// ---------------------------------------------------------------- palettes

const GOLD_STOPS: [number, string][] = [
  [0, "#2e1d07"],
  [0.12, "#7d5a22"],
  [0.24, "#d8b56a"],
  [0.31, "#f2dca0"],
  [0.4, "#9c7232"],
  [0.53, "#4f3511"],
  [0.65, "#b38a44"],
  [0.75, "#e9cf8c"],
  [0.86, "#7a5420"],
  [1, "#271806"],
]

/** Solid gold for straight lines: a bounding-box gradient on a zero-width line does not render. */
const GOLD_LINE = "#d4ad5e"

const GEMS = {
  teal: { hi: "#e6fffb", light: "#8ff5ea", mid: "#22c7bd", dark: "#0b6c70", deep: "#05343a" },
  violet: { hi: "#fbeaff", light: "#d79bff", mid: "#9d4dff", dark: "#56209c", deep: "#270b4d" },
} as const
type GemTone = keyof typeof GEMS

// ---------------------------------------------------------------- shared defs

export function CardDefs({ p }: { p: string }) {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <linearGradient id={`${p}-gold`} x1="0" y1="0" x2="1" y2="1">
          {GOLD_STOPS.map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${p}-goldV`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff1c4" />
          <stop offset="0.22" stopColor="#dcb062" />
          <stop offset="0.5" stopColor="#8f6424" />
          <stop offset="0.72" stopColor="#c99a46" />
          <stop offset="1" stopColor="#4c310c" />
        </linearGradient>
        <linearGradient id={`${p}-brass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9b46a" />
          <stop offset="0.45" stopColor="#b48a44" />
          <stop offset="1" stopColor="#7c5722" />
        </linearGradient>
        <linearGradient id={`${p}-edge`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a2a12" />
          <stop offset="0.5" stopColor="#120c05" />
          <stop offset="1" stopColor="#2c1f0c" />
        </linearGradient>
        <linearGradient id={`${p}-field`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#05242c" />
          <stop offset="0.3" stopColor="#08303d" />
          <stop offset="0.58" stopColor="#141f4f" />
          <stop offset="0.82" stopColor="#2a1250" />
          <stop offset="1" stopColor="#0e0620" />
        </linearGradient>
        <radialGradient id={`${p}-tierGlow`} cx="250" cy="514" r="170" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 360) scale(1 0.3)">
          <stop offset="0" stopColor="#ffd77a" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#38e0cf" stopOpacity="0.18" />
          <stop offset="1" stopColor="#38e0cf" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-sky`} x1="0" y1="92" x2="0" y2="302" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#040b18" />
          <stop offset="0.38" stopColor="#0b2342" />
          <stop offset="0.7" stopColor="#24205e" />
          <stop offset="0.9" stopColor="#3b3487" />
          <stop offset="1" stopColor="#5d63b8" />
        </linearGradient>
        <linearGradient id={`${p}-sea`} x1="0" y1="300" x2="0" y2="404" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1f2c66" />
          <stop offset="0.35" stopColor="#10204a" />
          <stop offset="1" stopColor="#050a1c" />
        </linearGradient>
        <radialGradient id={`${p}-portal`} cx="342" cy="258" r="96" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.1" stopColor="#e4fffb" />
          <stop offset="0.3" stopColor="#6ff2e3" stopOpacity="0.85" />
          <stop offset="0.6" stopColor="#4a6fe0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#4a6fe0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-path`} x1="0" y1="300" x2="0" y2="404" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#bafff6" stopOpacity="0.75" />
          <stop offset="1" stopColor="#5fe6d8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${p}-ray`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c9fff8" stopOpacity="0.32" />
          <stop offset="1" stopColor="#c9fff8" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${p}-vignette`} cx="250" cy="250" r="230" gradientUnits="userSpaceOnUse">
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.75" />
        </radialGradient>
        <radialGradient id={`${p}-enamel`} cx="0.4" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#4a35a0" />
          <stop offset="0.5" stopColor="#1d1650" />
          <stop offset="1" stopColor="#07071a" />
        </radialGradient>
        <linearGradient id={`${p}-panel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#101c28" stopOpacity="0.96" />
          <stop offset="1" stopColor="#05090f" stopOpacity="0.97" />
        </linearGradient>
        <linearGradient id={`${p}-tierFill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffdf0" />
          <stop offset="0.42" stopColor="#ffe9a8" />
          <stop offset="0.7" stopColor="#f3bb4c" />
          <stop offset="1" stopColor="#a86c18" />
        </linearGradient>
        {(Object.keys(GEMS) as GemTone[]).map((tone) => (
          <radialGradient key={tone} id={`${p}-gem-${tone}`} cx="0.38" cy="0.32" r="0.75">
            <stop offset="0" stopColor={GEMS[tone].hi} />
            <stop offset="0.35" stopColor={GEMS[tone].light} />
            <stop offset="0.75" stopColor={GEMS[tone].mid} />
            <stop offset="1" stopColor={GEMS[tone].dark} />
          </radialGradient>
        ))}
        <radialGradient id={`${p}-charge`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.25" stopColor="#d6b8ff" />
          <stop offset="0.6" stopColor="#7a3dff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#7a3dff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${p}-flash`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#d9fffb" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7af0e4" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={`${p}-portalCore`} cx="342" cy="266" r="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.28" stopColor="#d4fffa" />
          <stop offset="0.62" stopColor="#3fd6d0" />
          <stop offset="1" stopColor="#1c3f9c" />
        </radialGradient>
        <clipPath id={`${p}-door`}>
          <path d="M324,300 V228 A18,18 0 0 1 360,228 V300 Z" />
        </clipPath>
        <linearGradient id={`${p}-glass`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.42" />
          <stop offset="0.35" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#7af0e4" stopOpacity="0.25" />
        </linearGradient>
        <radialGradient id={`${p}-mote`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#bffff7" stopOpacity="0.8" />
          <stop offset="1" stopColor="#5ff0e2" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${p}-window`}>
          <path d={archPath(AR_IN, A_BOTTOM)} />
        </clipPath>

        {/* Aged metal: grain, a bevel lit from the top left, and a cast shadow. */}
        <filter id={`${p}-metal`} x="-6%" y="-6%" width="112%" height="112%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0.1  0 0 0 0 0.06  0 0 0 0 0.01  0.9 0 0 0 -0.32" result="grainA" />
          <feComposite in="grainA" in2="SourceAlpha" operator="in" result="grain" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.5" result="blur" />
          <feSpecularLighting in="blur" surfaceScale="4.2" specularConstant="1.1" specularExponent="20" lightingColor="#fff3d2" result="spec">
            <feDistantLight azimuth="225" elevation="38" />
          </feSpecularLighting>
          <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn" />
          <feComposite in="SourceGraphic" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="0.9" k4="0" result="lit" />
          <feComposite in="grain" in2="lit" operator="over" result="aged" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="sb" />
          <feOffset in="sb" dx="1.6" dy="2.8" result="so" />
          <feFlood floodColor="#000" floodOpacity="0.8" />
          <feComposite in2="so" operator="in" result="shadow" />
          <feMerge>
            <feMergeNode in="shadow" />
            <feMergeNode in="aged" />
          </feMerge>
        </filter>
        {/* A softer bevel for small parts (rivets, settings, stars). */}
        <filter id={`${p}-bevel`} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceAlpha" stdDeviation="0.9" result="blur" />
          <feSpecularLighting in="blur" surfaceScale="3" specularConstant="1.2" specularExponent="16" lightingColor="#fff6dc" result="spec">
            <feDistantLight azimuth="225" elevation="40" />
          </feSpecularLighting>
          <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn" />
          <feComposite in="SourceGraphic" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="0.85" k4="0" result="lit" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.4" result="sb" />
          <feOffset in="sb" dx="1" dy="1.8" result="so" />
          <feFlood floodColor="#000" floodOpacity="0.75" />
          <feComposite in2="so" operator="in" result="shadow" />
          <feMerge>
            <feMergeNode in="shadow" />
            <feMergeNode in="lit" />
          </feMerge>
        </filter>
        <filter id={`${p}-glow`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={`${p}-blur6`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter id={`${p}-blur14`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <filter id={`${p}-tierGlowF`} x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="5" result="b" />
          <feFlood floodColor="#ffc861" floodOpacity="0.85" />
          <feComposite in2="b" operator="in" result="warm" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="12" result="b2" />
          <feFlood floodColor="#3fe6d6" floodOpacity="0.45" />
          <feComposite in2="b2" operator="in" result="cool" />
          <feMerge>
            <feMergeNode in="cool" />
            <feMergeNode in="warm" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* Fine sparkle specks and a slow mottled sheen for the foil field. */}
        <filter id={`${p}-sparkle`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="1" seed="3" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.85  0 0 0 0 1  0 0 0 0 1  0 0 0 11 -8.1" />
        </filter>
        <filter id={`${p}-sparkleViolet`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="1" seed="19" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.95  0 0 0 0 0.75  0 0 0 0 1  0 0 0 12 -9" />
        </filter>
        <filter id={`${p}-sparkleFine`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="1" seed="31" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.7  0 0 0 0 1  0 0 0 0 0.95  0 0 0 9 -6.4" />
        </filter>
        <filter id={`${p}-mottle`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.009" numOctaves="3" seed="11" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.2  0 0 0 0 0.95  0 0 0 0 0.9  1.3 0 0 0 -0.55" />
        </filter>
        <filter id={`${p}-mottleViolet`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="4" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.65  0 0 0 0 0.3  0 0 0 0 1  1.3 0 0 0 -0.55" />
        </filter>
      </defs>
    </svg>
  )
}

// ---------------------------------------------------------------- small parts

function Engraved({
  x,
  y,
  size,
  children,
  family = SERIF,
  weight = 600,
  spacing = 0,
  fill = "#2a1806",
  light = "#fff0c4",
  anchor = "middle",
  textLength,
}: {
  x: number
  y: number
  size: number
  children: ReactNode
  family?: string
  weight?: number
  spacing?: number
  fill?: string
  light?: string
  anchor?: "start" | "middle" | "end"
  textLength?: number
}) {
  const common = {
    x,
    fontSize: size,
    fontFamily: family,
    fontWeight: weight,
    letterSpacing: spacing,
    textAnchor: anchor,
    textLength,
    lengthAdjust: textLength ? ("spacingAndGlyphs" as const) : undefined,
  }
  return (
    <g>
      <text {...common} y={y + 1} fill={light} opacity={0.55}>
        {children}
      </text>
      <text {...common} y={y} fill={fill}>
        {children}
      </text>
    </g>
  )
}

function Gem({ p, cx, cy, r, tone }: { p: string; cx: number; cy: number; r: number; tone: GemTone }) {
  const c = GEMS[tone]
  const outer = Array.from({ length: 8 }, (_, k) => polar(cx, cy, r, 22.5 + k * 45))
  const table = Array.from({ length: 8 }, (_, k) => polar(cx, cy, r * 0.5, 22.5 + k * 45))
  const shades = [c.deep, c.dark, c.mid, c.light, c.hi]
  return (
    <g>
      <circle cx={cx} cy={cy} r={r * 2.1} fill={c.mid} opacity={0.5} filter={`url(#${p}-blur6)`} />
      <circle cx={cx} cy={cy} r={r * 1.32} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <circle cx={cx} cy={cy} r={r * 1.1} fill="#1a1105" />
      {outer.map((o, k) => {
        const n = (k + 1) % 8
        const mid = 22.5 + k * 45 + 22.5
        const shade = shades[Math.min(4, Math.floor(lightAt(mid) * 5))]
        return <polygon key={k} points={[table[k], o, outer[n], table[n]].map(pt).join(" ")} fill={shade} stroke={c.deep} strokeWidth={0.35} strokeOpacity={0.6} />
      })}
      <polygon points={table.map(pt).join(" ")} fill={`url(#${p}-gem-${tone})`} stroke={c.hi} strokeWidth={0.4} strokeOpacity={0.6} />
      <path d={star(cx - r * 0.34, cy - r * 0.38, r * 0.55, r * 0.09, 4, 0)} fill="#fff" opacity={0.95} />
    </g>
  )
}

function star(cx: number, cy: number, ro: number, ri: number, n: number, rot: number): string {
  const pts: string[] = []
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 === 0 ? ro : ri
    pts.push(pt(polar(cx, cy, r, rot - 90 + (k * 180) / n)))
  }
  return `M${pts.join(" L")} Z`
}

/** A faceted compass star: every point split into a lit and a shaded half. */
function CompassStar({ p, cx, cy, ro, ri, n, rot = 0 }: { p: string; cx: number; cy: number; ro: number; ri: number; n: number; rot?: number }) {
  const parts: ReactNode[] = []
  for (let k = 0; k < n; k++) {
    const a = rot - 90 + (k * 360) / n
    const tip = polar(cx, cy, ro, a)
    const left = polar(cx, cy, ri, a - 180 / n)
    const right = polar(cx, cy, ri, a + 180 / n)
    const lit = lightAt(a - 30) // the half facing anticlockwise
    const shade = lightAt(a + 30)
    parts.push(
      <polygon key={`${k}a`} points={[[cx, cy] as [number, number], left, tip].map(pt).join(" ")} fill={goldShade(lit)} />,
      <polygon key={`${k}b`} points={[[cx, cy] as [number, number], tip, right].map(pt).join(" ")} fill={goldShade(shade)} />,
    )
  }
  return (
    <g filter={`url(#${p}-bevel)`}>
      {parts}
    </g>
  )
}

function goldShade(t: number): string {
  const ramp = ["#3f2709", "#6f4a17", "#a77a2f", "#d6ad5c", "#f6df9f", "#fff4cf"]
  return ramp[Math.min(ramp.length - 1, Math.floor(t * ramp.length))]
}

// ---------------------------------------------------------------- field (behind foil)

const ROUTES = [
  "M34,150 C70,120 58,72 118,44",
  "M466,150 C430,120 442,72 382,44",
  "M36,330 C54,290 40,240 58,196",
  "M464,330 C446,290 460,240 442,196",
  "M34,568 C58,540 70,512 104,500",
  "M466,568 C442,540 430,512 396,500",
  "M36,414 C46,440 40,470 52,488",
  "M464,414 C454,440 460,470 448,488",
]
const PORTS: [number, number][] = [
  [34, 150], [118, 44], [466, 150], [382, 44], [58, 196], [442, 196], [104, 500], [396, 500], [52, 488], [448, 488],
]

export function FieldBase({ p }: { p: string }) {
  return (
    <g>
      <rect width={W} height={H} fill={`url(#${p}-field)`} />
      <rect width={W} height={H} filter={`url(#${p}-mottle)`} opacity={0.55} />
      <rect width={W} height={H} filter={`url(#${p}-mottleViolet)`} opacity={0.5} />
      {/* Map graticule */}
      <g fill="none" stroke="#7ff3e6" strokeOpacity={0.07} strokeWidth={1}>
        {[90, 150, 210, 270, 330].map((rx) => (
          <ellipse key={rx} cx={250} cy={360} rx={rx} ry={330} />
        ))}
        {[120, 220, 320, 420, 520, 620].map((y) => (
          <path key={y} d={`M30,${y} Q250,${y - 26} 470,${y}`} />
        ))}
      </g>
      {/* Engraved trade routes with ports */}
      <g fill="none" strokeLinecap="round">
        {ROUTES.map((d) => (
          <g key={d}>
            <path d={d} stroke="#000" strokeOpacity={0.45} strokeWidth={2.2} strokeDasharray="1 6" transform="translate(0.8 1)" />
            <path d={d} stroke="#e8c877" strokeOpacity={0.75} strokeWidth={1.6} strokeDasharray="1 6" />
          </g>
        ))}
      </g>
      {PORTS.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r={3.6} fill="#e8c877" opacity={0.9} />
          <circle cx={x} cy={y} r={1.6} fill="#0b2a33" />
        </g>
      ))}
      <rect width={W} height={H} filter={`url(#${p}-sparkle)`} opacity={0.9} />
      <rect width={W} height={H} filter={`url(#${p}-sparkleViolet)`} opacity={0.75} />
      <rect width={W} height={H} filter={`url(#${p}-sparkleFine)`} opacity={0.55} />
    </g>
  )
}

// ---------------------------------------------------------------- window scene

const MOTES: [number, number, number][] = [
  [300, 232, 3], [386, 226, 2.4], [372, 286, 2.8], [312, 290, 2], [356, 206, 2], [398, 252, 3.2], [292, 262, 2.2], [262, 300, 2.6],
]

const STARS: [number, number, number][] = [
  [128, 150, 1.4], [150, 118, 1], [176, 168, 1.2], [212, 128, 0.9], [236, 176, 1.3], [282, 120, 1], [302, 162, 1.5],
  [372, 140, 1.1], [390, 196, 0.9], [118, 208, 1], [160, 226, 0.8], [268, 210, 0.9], [342, 118, 1.2], [226, 104, 0.8],
]

// Ship drawn in local coordinates: waterline at y = 0, bow pointing right.
const HULL: { pts: [number, number][]; fill: string }[] = [
  { pts: [[2, -30], [40, -28], [10, -10]], fill: "#3f9fc8" },
  { pts: [[40, -28], [40, 0], [10, -10]], fill: "#142c66" },
  { pts: [[40, -28], [80, -27], [40, 0]], fill: "#2678a8" },
  { pts: [[80, -27], [100, -1], [40, 0]], fill: "#1d1652" },
  { pts: [[80, -27], [122, -26], [100, -1]], fill: "#3aa6cf" },
  { pts: [[122, -26], [160, -2], [100, -1]], fill: "#33288a" },
  { pts: [[122, -26], [178, -36], [160, -2]], fill: "#a9f1ff" },
]
const SAILS: { pts: [number, number][]; c: [number, number] }[] = [
  { pts: [[60, -138], [104, -138], [110, -104], [54, -104]], c: [82, -121] },
  { pts: [[56, -98], [108, -98], [116, -44], [50, -44]], c: [84, -70] },
  { pts: [[112, -116], [148, -116], [154, -88], [107, -88]], c: [130, -102] },
  { pts: [[108, -82], [152, -82], [160, -40], [102, -40]], c: [131, -60] },
  { pts: [[30, -98], [62, -54], [14, -52]], c: [36, -66] },
  { pts: [[132, -126], [196, -44], [142, -42]], c: [156, -68] },
]
const FACET_TINTS = ["#8fe6ff", "#24689f", "#4a3cb8", "#d2fbff", "#1a4c8c", "#7660dc"]

function Ship({ p }: { p: string }) {
  return (
    <g>
      {/* Glow so the crystal reads as lit from within */}
      <g filter={`url(#${p}-blur6)`} opacity={0.5}>
        {SAILS.map((s, i) => (
          <polygon key={i} points={s.pts.map(pt).join(" ")} fill="#5ff0e2" />
        ))}
        {HULL.map((f, i) => (
          <polygon key={i} points={f.pts.map(pt).join(" ")} fill="#5ff0e2" />
        ))}
      </g>
      {/* Masts and yards */}
      <g stroke={GOLD_LINE} strokeWidth={2.2} strokeLinecap="round">
        <line x1={30} y1={-46} x2={30} y2={-102} />
        <line x1={82} y1={-27} x2={82} y2={-152} />
        <line x1={130} y1={-26} x2={130} y2={-130} />
        <line x1={170} y1={-33} x2={198} y2={-46} />
      </g>
      {/* Crystal sails */}
      {SAILS.map((s, i) => {
        const n = s.pts.length
        return (
          <g key={i}>
            {s.pts.map((a, k) => {
              const b = s.pts[(k + 1) % n]
              const tint = FACET_TINTS[(i * 2 + k) % FACET_TINTS.length]
              return <polygon key={k} points={[a, b, s.c].map(pt).join(" ")} fill={tint} fillOpacity={0.78} stroke="#e9ffff" strokeOpacity={0.6} strokeWidth={0.6} />
            })}
            <polygon points={s.pts.map(pt).join(" ")} fill={`url(#${p}-glass)`} />
            <polygon points={s.pts.map(pt).join(" ")} fill="none" stroke="#f4ffff" strokeOpacity={0.9} strokeWidth={0.9} />
          </g>
        )
      })}
      <g stroke={GOLD_LINE} strokeWidth={1.8} strokeLinecap="round">
        <line x1={56} y1={-138} x2={108} y2={-138} />
        <line x1={50} y1={-98} x2={114} y2={-98} />
        <line x1={106} y1={-116} x2={154} y2={-116} />
        <line x1={102} y1={-82} x2={158} y2={-82} />
      </g>
      <polygon points="82,-152 100,-148 82,-144" fill="#f3d27c" />
      <polygon points="130,-130 144,-127 130,-124" fill="#f3d27c" />
      {/* Stern castle */}
      <polygon points="2,-30 4,-48 32,-48 36,-29" fill="#6fd8ee" fillOpacity={0.85} />
      <polygon points="4,-48 32,-48 18,-36" fill="#d9fdff" fillOpacity={0.85} />
      <polyline points="2,-30 4,-48 32,-48 36,-29" fill="none" stroke={`url(#${p}-gold)`} strokeWidth={1.6} />
      <circle cx={8} cy={-52} r={2.4} fill="#fff4c2" filter={`url(#${p}-glow)`} />
      {/* Hull facets with a gold lattice */}
      {HULL.map((f, i) => (
        <polygon key={i} points={f.pts.map(pt).join(" ")} fill={f.fill} fillOpacity={0.95} stroke="#e9ffff" strokeOpacity={0.65} strokeWidth={0.6} />
      ))}
      <polygon points="2,-30 40,-28 80,-27 122,-26 178,-36 160,-2 100,-1 40,0 10,-10" fill={`url(#${p}-glass)`} />
      <g fill="none" stroke={`url(#${p}-gold)`} strokeLinecap="round" strokeLinejoin="round">
        <polyline points="2,-30 40,-28 80,-27 122,-26 178,-36" strokeWidth={2.6} />
        <polyline points="10,-10 40,0 100,-1 160,-2 178,-36" strokeWidth={1.5} />
        <line x1={40} y1={-28} x2={40} y2={0} strokeWidth={1} stroke={GOLD_LINE} />
        <line x1={80} y1={-27} x2={80} y2={-0.5} strokeWidth={1} stroke={GOLD_LINE} />
        <line x1={122} y1={-26} x2={128} y2={-1.5} strokeWidth={1} />
      </g>
      <circle cx={176} cy={-35} r={2.6} fill="#ffe7a1" filter={`url(#${p}-glow)`} />
    </g>
  )
}

export function WindowScene({ p }: { p: string }) {
  const rays = [-62, -40, -20, 0, 18, 38, 58, 160, 190, 214]
  return (
    <g clipPath={`url(#${p}-window)`}>
      <rect x={80} y={80} width={340} height={230} fill={`url(#${p}-sky)`} />
      {/* Aurora wash */}
      <ellipse cx={170} cy={150} rx={110} ry={40} fill="#2be0c8" opacity={0.18} filter={`url(#${p}-blur14)`} transform="rotate(-18 170 150)" />
      <ellipse cx={320} cy={130} rx={100} ry={36} fill="#9a5bff" opacity={0.22} filter={`url(#${p}-blur14)`} transform="rotate(14 320 130)" />
      {STARS.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#f2fbff" opacity={0.9} />
      ))}
      <path d={star(192, 140, 6, 0.9, 4, 0)} fill="#fff" opacity={0.9} />
      <path d={star(378, 168, 5, 0.8, 4, 0)} fill="#fff" opacity={0.8} />
      {/* Light rays from the gate */}
      <g opacity={0.9}>
        {rays.map((a) => {
          const a1 = polar(342, 252, 260, a - 4)
          const a2 = polar(342, 252, 260, a + 4)
          return <polygon key={a} points={[[342, 252] as [number, number], a1, a2].map(pt).join(" ")} fill={`url(#${p}-ray)`} transform={`rotate(0)`} />
        })}
      </g>
      <circle cx={342} cy={258} r={96} fill={`url(#${p}-portal)`} />
      {/* Distant cliffs */}
      <path d="M80,302 V262 L98,256 L112,266 L128,258 L146,272 L166,282 L190,293 L214,302 Z" fill="#150f36" />
      <path d="M380,302 L392,288 L404,292 L420,284 V302 Z" fill="#150f36" />
      {/* Sea */}
      <rect x={80} y={300} width={340} height={110} fill={`url(#${p}-sea)`} />
      <polygon points="342,300 214,410 470,410" fill={`url(#${p}-path)`} opacity={0.55} />
      <g fill="none" strokeLinecap="round">
        {[
          "M342,301 C300,330 220,360 120,410",
          "M342,301 C320,340 280,370 240,410",
          "M342,301 C350,340 370,380 390,410",
          "M342,301 C380,320 420,340 470,360",
        ].map((d) => (
          <path key={d} d={d} stroke="#ffd97a" strokeOpacity={0.55} strokeWidth={1.2} strokeDasharray="2 5" />
        ))}
        {[310, 318, 328, 340, 356, 374, 392].map((y, i) => (
          <path key={y} d={`M${300 - i * 22},${y} h${40 + i * 18}`} stroke="#bafff6" strokeOpacity={0.3 - i * 0.03} strokeWidth={1} />
        ))}
      </g>
      {/* Portal rings and motes of light */}
      <g fill="none" stroke="#9ffff4" strokeLinecap="round">
        <ellipse cx={342} cy={256} rx={34} ry={50} strokeOpacity={0.35} strokeWidth={1.2} strokeDasharray="10 6" />
        <ellipse cx={342} cy={256} rx={48} ry={66} strokeOpacity={0.2} strokeWidth={1} strokeDasharray="3 7" />
        <ellipse cx={342} cy={256} rx={64} ry={84} strokeOpacity={0.12} strokeWidth={1} />
      </g>
      {MOTES.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={`url(#${p}-mote)`} />
      ))}
      {/* The trade gate */}
      <g>
        <ellipse cx={342} cy={262} rx={30} ry={46} fill="#bffff6" opacity={0.7} filter={`url(#${p}-blur6)`} />
        <path d="M324,300 V228 A18,18 0 0 1 360,228 V300 Z" fill={`url(#${p}-portalCore)`} />
        <g clipPath={`url(#${p}-door)`} fill="none" stroke="#ffffff" strokeLinecap="round">
          <ellipse cx={342} cy={268} rx={8} ry={14} strokeOpacity={0.9} strokeWidth={1.2} />
          <ellipse cx={342} cy={268} rx={14} ry={24} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="6 4" />
          <ellipse cx={342} cy={268} rx={21} ry={34} strokeOpacity={0.3} strokeWidth={1} strokeDasharray="2 5" />
        </g>
        <path d="M306,300 V226 A36,36 0 0 1 378,226 V300" fill="none" stroke={`url(#${p}-gold)`} strokeWidth={3} filter={`url(#${p}-bevel)`} />
        <path d="M316,300 V226 A26,26 0 0 1 368,226 V300 H360 V228 A18,18 0 0 0 324,228 V300 Z" fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
        <rect x={300} y={294} width={84} height={7} rx={1.5} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
        <line x1={342} y1={190} x2={342} y2={178} stroke="#f3d27c" strokeWidth={1.4} />
        <path d={star(342, 176, 9, 2, 4, 0)} fill="#fff3c4" filter={`url(#${p}-glow)`} />
        <circle cx={342} cy={200} r={3.2} fill={GEMS.teal.light} filter={`url(#${p}-glow)`} />
      </g>
      {/* Reflection, wake, ship */}
      <g transform="translate(108 346) scale(1 -1)" opacity={0.16}>
        <Ship p={p} />
      </g>
      <g fill="none" stroke="#e4fffb" strokeLinecap="round">
        <path d="M112,347 Q84,352 46,350" strokeOpacity={0.5} strokeWidth={1.2} />
        <path d="M118,351 Q90,358 60,358" strokeOpacity={0.3} strokeWidth={1} />
        <path d="M286,344 Q300,346 312,344" strokeOpacity={0.6} strokeWidth={1.2} />
      </g>
      <g transform="translate(108 346)">
        <Ship p={p} />
      </g>
      <rect x={80} y={80} width={340} height={330} fill={`url(#${p}-vignette)`} />
    </g>
  )
}

// ---------------------------------------------------------------- frame (shared by both faces)

/** Twisted-rope molding along the middle of the frame band, leaving gaps for corners and cartouches. */
function ropeAlong(inset: number, step: number, skip: number, labelGap: number): string {
  const d: string[] = []
  const x0 = inset
  const x1 = W - inset
  const y0 = inset
  const y1 = H - inset
  for (let x = x0 + skip; x <= x1 - skip; x += step) {
    if (Math.abs(x - W / 2) < labelGap) continue
    d.push(`M${x - 2.6},${y0 + 3.4} L${x + 2.6},${y0 - 3.4}`, `M${x - 2.6},${y1 + 3.4} L${x + 2.6},${y1 - 3.4}`)
  }
  for (let y = y0 + skip; y <= y1 - skip; y += step) {
    d.push(`M${x0 - 3.4},${y - 2.6} L${x0 + 3.4},${y + 2.6}`, `M${x1 - 3.4},${y - 2.6} L${x1 + 3.4},${y + 2.6}`)
  }
  return d.join(" ")
}

function Cartouche({ p, y, text }: { p: string; y: number; text: string }) {
  const w = Math.max(104, text.length * 9.9 + 44)
  const x = 250 - w / 2
  const shape = `M${x + 8},${y - 10} H${x + w - 8} L${x + w},${y} L${x + w - 8},${y + 10} H${x + 8} L${x},${y} Z`
  return (
    <g>
      <path d={shape} fill={`url(#${p}-goldV)`} filter={`url(#${p}-bevel)`} />
      <path d={shape} transform={`translate(250 ${y}) scale(0.94 0.72) translate(-250 ${-y})`} fill="#0d0a06" />
      <text x={250} y={y + 3.4} textAnchor="middle" fontFamily={SERIF} fontSize={9.5} fontWeight={700} letterSpacing={2.6} fill="#e9cd85">
        {text}
      </text>
    </g>
  )
}

const FILIGREE_MAIN = "M35,112 C35,74 40,52 55,42 C64,36 80,35 112,35"
const FILIGREE_CURLS = "M35,112 c0,9 9,13 14,8 c5,-5 1,-12 -4,-10 M112,35 c9,0 13,9 8,14 c-5,5 -12,1 -10,-4"
const FILIGREE_LEAF = "M47,88 C50,66 62,52 86,47 M58,74 c4,-6 9,-11 16,-14"

/** An engraved scroll bracket for one corner, drawn for the top-left and mirrored. */
function Filigree({ p, transform, leaf = true }: { p: string; transform?: string; leaf?: boolean }) {
  return (
    <g transform={transform} fill="none" strokeLinecap="round">
      <path d={FILIGREE_MAIN} stroke="#000" strokeOpacity={0.6} strokeWidth={5} transform="translate(1 1.6)" />
      <path d={FILIGREE_MAIN} stroke={`url(#${p}-gold)`} strokeWidth={3.6} />
      <path d={FILIGREE_MAIN} stroke="#fff1c4" strokeOpacity={0.45} strokeWidth={0.9} transform="translate(-0.7 -0.7)" />
      <path d={FILIGREE_CURLS} stroke={`url(#${p}-gold)`} strokeWidth={2.4} />
      {leaf && <path d={FILIGREE_LEAF} stroke="#e2c57e" strokeOpacity={0.75} strokeWidth={1.4} />}
      <path d={star(52, 52, 6, 2.2, 4, 45)} fill="#f2d993" stroke="none" />
    </g>
  )
}

export function Frame({ p, topLabel, bottomLabel }: { p: string; topLabel?: string; bottomLabel?: string }) {
  const rope = ropeAlong(18, 6.5, 50, 110)
  const corners: [number, number][] = [[30, 30], [470, 30], [30, 670], [470, 670]]
  return (
    <g>
      {/* Card edge */}
      <path d={`${roundRect(0, 0, W, H, 26)} ${roundRect(6, 6, W - 12, H - 12, 21)}`} fillRule="evenodd" fill={`url(#${p}-edge)`} />
      {/* Main frame band */}
      <path d={`${roundRect(6, 6, W - 12, H - 12, 21)} ${roundRect(30, 30, W - 60, H - 60, 10)}`} fillRule="evenodd" fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {/* Engraved rules and beading */}
      <g fill="none">
        <path d={roundRect(11.5, 11.5, W - 23, H - 23, 17)} stroke="#2a1806" strokeOpacity={0.85} strokeWidth={1.2} />
        <path d={roundRect(12.5, 12.5, W - 23, H - 23, 17)} stroke="#fff1c4" strokeOpacity={0.35} strokeWidth={0.8} />
        <path d={roundRect(24.5, 24.5, W - 49, H - 49, 12)} stroke="#2a1806" strokeOpacity={0.85} strokeWidth={1.2} />
        <path d={roundRect(25.5, 25.5, W - 49, H - 49, 12)} stroke="#fff1c4" strokeOpacity={0.3} strokeWidth={0.8} />
      </g>
      <path d={rope} stroke="#1e1104" strokeOpacity={0.85} strokeWidth={1.7} strokeLinecap="round" transform="translate(0.6 0.8)" />
      <path d={rope} stroke="#f7e3ab" strokeOpacity={0.55} strokeWidth={1.1} strokeLinecap="round" />
      {/* Inner lip: the frame steps down to a second, thinner molding, then to the field */}
      <path d={roundRect(30, 30, W - 60, H - 60, 10)} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={4} />
      <path d={roundRect(33.5, 33.5, W - 67, H - 67, 8)} fill="none" stroke={`url(#${p}-gold)`} strokeWidth={2.6} filter={`url(#${p}-bevel)`} />
      <Filigree p={p} />
      <Filigree p={p} transform={`translate(${W} 0) scale(-1 1)`} />
      <Filigree p={p} transform={`translate(0 ${H}) scale(1 -1)`} leaf={false} />
      <Filigree p={p} transform={`translate(${W} ${H}) scale(-1 -1)`} leaf={false} />
      {corners.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <CompassStar p={p} cx={x} cy={y} ro={30} ri={7} n={4} />
          <CompassStar p={p} cx={x} cy={y} ro={17} ri={5} n={4} rot={45} />
          <circle cx={x} cy={y} r={4.5} fill="#1a1005" />
          <circle cx={x} cy={y} r={2.4} fill="#f6dc95" />
        </g>
      ))}
      {topLabel && <Cartouche p={p} y={18} text={topLabel} />}
      {bottomLabel && <Cartouche p={p} y={682} text={bottomLabel} />}
    </g>
  )
}

// ---------------------------------------------------------------- front overlay

function ArchBezel({ p }: { p: string }) {
  const band = `M${AX - AR_OUT},${A_BOTTOM} V${AY} A${AR_OUT},${AR_OUT} 0 0 1 ${AX + AR_OUT},${AY} V${A_BOTTOM} H${AX + AR_IN} V${AY} A${AR_IN},${AR_IN} 0 0 0 ${AX - AR_IN},${AY} V${A_BOTTOM} Z`
  const ticks: ReactNode[] = []
  for (let deg = 180; deg <= 360; deg += 5) {
    const long = deg % 15 === 0
    const [x1, y1] = polar(AX, AY, long ? 161 : 165, deg)
    const [x2, y2] = polar(AX, AY, long ? 175 : 171, deg)
    ticks.push(<line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2a1806" strokeWidth={long ? 1.5 : 1} strokeOpacity={0.9} />)
  }
  for (let y = 262; y <= 398; y += 9) {
    const long = (y - 262) % 27 === 0
    for (const side of [-1, 1]) {
      const xIn = AX + side * 161
      const xOut = AX + side * (long ? 175 : 170)
      ticks.push(<line key={`${side}-${y}`} x1={xIn} y1={y} x2={xOut} y2={y} stroke="#2a1806" strokeWidth={long ? 1.5 : 1} strokeOpacity={0.9} />)
    }
  }
  const diamonds = [225, 315].map((deg) => polar(AX, AY, 168, deg))
  return (
    <g>
      <path d={band} fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ticks}
      {diamonds.map(([x, y]) => (
        <g key={x}>
          <path d={star(x, y, 9, 4, 2, 45)} fill="#f6dc95" filter={`url(#${p}-bevel)`} />
          <circle cx={x} cy={y} r={2.2} fill={GEMS.teal.light} />
        </g>
      ))}
      {/* Window lip shadow */}
      <path d={archPath(AR_IN, A_BOTTOM)} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={4} />
      <path d={`M${AX - AR_IN - 1},${A_BOTTOM} V${AY} A${AR_IN + 1},${AR_IN + 1} 0 0 1 ${AX + AR_IN + 1},${AY} V${A_BOTTOM}`} fill="none" stroke="#fff1c4" strokeOpacity={0.35} strokeWidth={0.8} />
    </g>
  )
}

function ScoreMedallion({ p, score }: { p: string; score: number }) {
  const cx = 250
  const cy = 84
  const ticks: ReactNode[] = []
  for (let k = 0; k < 48; k++) {
    const deg = k * 7.5
    const long = k % 6 === 0
    const [x1, y1] = polar(cx, cy, long ? 34.5 : 36.5, deg)
    const [x2, y2] = polar(cx, cy, 40, deg)
    ticks.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2a1806" strokeWidth={long ? 1.4 : 0.8} />)
  }
  return (
    <g>
      <circle cx={cx} cy={cy} r={50} fill="#5ff0e2" opacity={0.25} filter={`url(#${p}-blur14)`} />
      <circle cx={cx} cy={cy} r={43} fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ticks}
      <circle cx={cx} cy={cy} r={33.5} fill="#140b03" />
      <circle cx={cx} cy={cy} r={32} fill={`url(#${p}-enamel)`} />
      <circle cx={cx} cy={cy} r={32} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={3} />
      <ellipse cx={cx - 8} cy={cy - 17} rx={16} ry={6} fill="#ffffff" opacity={0.13} />
      <text x={cx} y={cy - 13} textAnchor="middle" fontFamily={SANS} fontSize={8} fontWeight={600} letterSpacing={2.2} fill="#e9cd85">
        SCORE
      </text>
      <text x={cx} y={cy + 12} textAnchor="middle" fontFamily={SANS} fontSize={25} fontWeight={650} fill="#fff8e6" style={{ fontVariantNumeric: "tabular-nums" }}>
        {score.toFixed(1)}
      </text>
    </g>
  )
}

function NamePlate({ p, name, destination }: { p: string; name: string; destination: string }) {
  const plate = "M98,410 H402 L424,428 V456 L402,474 H98 L76,456 V428 Z"
  const inner = "M102,416 H398 L416,431 V453 L398,468 H102 L84,453 V431 Z"
  // Cinzel caps run about 0.74 em per character; shrink long names to fit the plate.
  const size = Math.min(24, 300 / Math.max(1, name.length * 0.74))
  const estimated = name.length * size * 0.74
  return (
    <g>
      <path d={plate} fill={`url(#${p}-goldV)`} filter={`url(#${p}-metal)`} />
      <path d={inner} fill={`url(#${p}-brass)`} />
      <path d={inner} fill="none" stroke="#2a1806" strokeOpacity={0.8} strokeWidth={1.2} />
      <path d="M103,417.5 H397" stroke="#3a240a" strokeOpacity={0.5} strokeWidth={1.5} />
      {[[92, 442], [408, 442]].map(([x, y]) => (
        <g key={x}>
          <circle cx={x} cy={y} r={4.6} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
          <line x1={x - 2.6} y1={y + 2.6} x2={x + 2.6} y2={y - 2.6} stroke="#3a240a" strokeWidth={1} />
        </g>
      ))}
      <Engraved x={250} y={445} size={size} weight={700} spacing={0.6} textLength={estimated > 300 ? 300 : undefined}>
        {name}
      </Engraved>
      <Engraved x={250} y={462} size={11.5} family={SANS} weight={700} spacing={1.6} fill="#2e1c05" light="#ffeec0">
        {`DESTINATION · ${destination.toUpperCase()}`}
      </Engraved>
    </g>
  )
}

function TierTitle({ p, label }: { p: string; label: string }) {
  const text = label.toUpperCase()
  const size = Math.min(40, 330 / Math.max(1, text.length * 0.92))
  const common = {
    x: 250,
    y: 527,
    textAnchor: "middle" as const,
    fontFamily: SERIF,
    fontWeight: 900,
    fontSize: size,
    letterSpacing: 6,
  }
  return (
    <g>
      {/* Carved groove, then the glowing letters inside it */}
      <text {...common} fill="none" stroke="#0b0602" strokeWidth={6} strokeLinejoin="round" opacity={0.85}>
        {text}
      </text>
      <text {...common} y={528.5} fill="#5a3a0c">
        {text}
      </text>
      <text {...common} fill={`url(#${p}-tierFill)`} filter={`url(#${p}-tierGlowF)`}>
        {text}
      </text>
      <g>
        <path d="M128,543 H226" stroke={GOLD_LINE} strokeWidth={1.6} />
        <path d="M274,543 H372" stroke={GOLD_LINE} strokeWidth={1.6} />
        <path d={star(250, 543, 7, 2.6, 2, 90)} fill="#f6dc95" filter={`url(#${p}-bevel)`} />
        <Gem p={p} cx={124} cy={543} r={4.2} tone="violet" />
        <Gem p={p} cx={376} cy={543} r={4.2} tone="violet" />
      </g>
    </g>
  )
}

function StatPanel({ p, x, y, w, h, label, value }: { p: string; x: number; y: number; w: number; h: number; label: string; value: string }) {
  return (
    <g>
      <path d={roundRect(x - 2.5, y - 2.5, w + 5, h + 5, 9)} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <path d={roundRect(x, y, w, h, 7)} fill="#0b0703" />
      <path d={roundRect(x + 1, y + 1, w - 2, h - 2, 6)} fill={`url(#${p}-panel)`} />
      <path d={`M${x + 8},${y + 2} H${x + w - 8}`} stroke="#000" strokeOpacity={0.7} strokeWidth={2} />
      <path d={`M${x + 8},${y + h - 1.5} H${x + w - 8}`} stroke="#7ff3e6" strokeOpacity={0.18} strokeWidth={1} />
      <text x={x + w / 2} y={y + 23} textAnchor="middle" fontFamily={SANS} fontSize={13} fontWeight={500} fill="#d9c08a">
        {label}
      </text>
      <text x={x + w / 2} y={y + 55} textAnchor="middle" fontFamily={SANS} fontSize={27} fontWeight={600} fill="#fbf4e2" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </text>
    </g>
  )
}

const percent = (v: number) => `${v.toFixed(1)}%`

export function FrontOverlay({ p, data }: { p: string; data: LegendCardData }) {
  const panelW = 128
  const gap = 12
  const x0 = (W - (panelW * 3 + gap * 2)) / 2
  return (
    <g>
      <rect width={W} height={H} fill={`url(#${p}-tierGlow)`} />
      <Frame p={p} topLabel="MARGINX · MARKET LEGENDS" bottomLabel={data.sample ? "SAMPLE DATA" : "RULES V1"} />
      <ArchBezel p={p} />
      <Gem p={p} cx={AX - 168} cy={AY} r={11} tone="teal" />
      <Gem p={p} cx={AX + 168} cy={AY} r={11} tone="teal" />
      <ScoreMedallion p={p} score={data.score} />
      <NamePlate p={p} name={data.productName} destination={data.destination} />
      <TierTitle p={p} label={data.tierLabel} />
      <StatPanel p={p} x={x0} y={558} w={panelW} h={68} label="Unit margin" value={percent(data.unitMarginPercent)} />
      <StatPanel p={p} x={x0 + panelW + gap} y={558} w={panelW} h={68} label="After stress" value={percent(data.stressedMarginPercent)} />
      <StatPanel p={p} x={x0 + (panelW + gap) * 2} y={558} w={panelW} h={68} label="Freight share" value={percent(data.freightSharePercent)} />
      <text x={250} y={651} textAnchor="middle" fontFamily={SANS} fontSize={11} fontWeight={500} fill="#b7c9cf" opacity={0.85}>
        Unit margin is before overheads and income tax
      </text>
    </g>
  )
}

// ---------------------------------------------------------------- card back

const CRACKS: [number, number][][] = [
  [[0, 0], [22, -8], [40, -4], [66, -20], [92, -14], [128, -36]],
  [[0, 0], [16, 18], [24, 44], [48, 58], [56, 92], [84, 120]],
  [[0, 0], [-20, 12], [-38, 8], [-60, 30], [-90, 28], [-124, 52]],
  [[0, 0], [-10, -20], [-30, -36], [-34, -66], [-58, -86], [-66, -122]],
  [[0, 0], [8, -22], [4, -48], [24, -70], [20, -100], [40, -132]],
  [[0, 0], [-18, 24], [-14, 52], [-36, 74], [-34, 108], [-56, 136]],
  [[0, 0], [24, 8], [50, 24], [70, 20], [100, 44], [130, 50]],
]

export function BackArt({ p }: { p: string }) {
  const cx = 250
  const cy = 318
  const ringTicks: ReactNode[] = []
  for (let k = 0; k < 72; k++) {
    const deg = k * 5
    const long = k % 3 === 0
    const [x1, y1] = polar(cx, cy, long ? 138 : 142, deg)
    const [x2, y2] = polar(cx, cy, 149, deg)
    ringTicks.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2a1806" strokeWidth={long ? 1.4 : 0.9} />)
  }
  return (
    <g>
      <FieldBase p={p} />
      <Frame p={p} topLabel="MARGINX" bottomLabel="MARKET LEGENDS" />
      {/* Compass rose */}
      <circle cx={cx} cy={cy} r={170} fill="#5ff0e2" opacity={0.12} filter={`url(#${p}-blur14)`} />
      <path d={`M${cx - 156},${cy} A156,156 0 1 0 ${cx + 156},${cy} A156,156 0 1 0 ${cx - 156},${cy} Z M${cx - 134},${cy} A134,134 0 1 1 ${cx + 134},${cy} A134,134 0 1 1 ${cx - 134},${cy} Z`} fillRule="evenodd" fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ringTicks}
      <CompassStar p={p} cx={cx} cy={cy} ro={128} ri={22} n={4} />
      <CompassStar p={p} cx={cx} cy={cy} ro={92} ri={18} n={4} rot={45} />
      <CompassStar p={p} cx={cx} cy={cy} ro={64} ri={16} n={8} rot={22.5} />
      <circle className="lg-charge" cx={cx} cy={cy} r={90} fill={`url(#${p}-charge)`} />
      <Gem p={p} cx={cx} cy={cy} r={26} tone="violet" />
      <g className="lg-cracks" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {CRACKS.map((c, i) => {
          const points = c.map(([x, y]) => pt([cx + x, cy + y])).join(" ")
          return (
            <g key={i}>
              <polyline points={points} stroke="#5ff0e2" strokeWidth={7} strokeOpacity={0.45} filter={`url(#${p}-blur6)`} />
              <polyline points={points} stroke="#f2fffd" strokeWidth={2} />
            </g>
          )
        })}
      </g>
      <circle className="lg-flash" cx={cx} cy={cy} r={260} fill={`url(#${p}-flash)`} />
      <Engraved x={250} y={540} size={26} weight={800} spacing={6} fill="#f6dc95" light="#000">
        MARKET LEGENDS
      </Engraved>
      <text x={250} y={572} textAnchor="middle" fontFamily={SANS} fontSize={11} fontWeight={600} letterSpacing={3.5} fill="#9fe9e0" opacity={0.85}>
        FORGED FROM REAL PRICING RESULTS
      </text>
    </g>
  )
}
