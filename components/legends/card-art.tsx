/**
 * Market Legends card artwork: pure SVG, drawn on a 500 x 700 canvas.
 *
 * Layers (front face, bottom to top):
 *   FieldBase + WindowArt - foil field, trade-route engraving, and the arched
 *                           window holding the AI artwork (or the category emblem)
 *   (HTML foil)           - holographic sheen and sparkle that follow the pointer
 *   FrontOverlay          - metal frame, arch bezel, score medallion, name plate, tier, stats
 *
 * Every material comes from the tier theme (tier-themes.ts); Legendary is the
 * approved Stage 2 design. Every element is decorative or shows a value passed
 * in; nothing here calculates a financial figure. Ids are prefixed per card
 * (useId) so several cards can share a page.
 */

import type { ReactNode } from "react"
import type { CategoryKey } from "@/lib/legends/categories"
import type { LegendCardData } from "@/lib/legends/types"
import { CategoryEmblem } from "./emblems"
import { lightAt, polar, pt, roundRect, star } from "./geometry"
import type { TierTheme } from "./tier-themes"

export const W = 500
export const H = 700

const SERIF = "var(--font-cinzel), Georgia, serif"
const SANS = "var(--font-geist-sans), system-ui, sans-serif"

// Arch window geometry
const AX = 250 // arch centre x
const AY = 250 // arch centre y (springline)
const AR_IN = 158 // window radius
const AR_OUT = 178 // bezel outer radius
const A_BOTTOM = 404
/** The window's bounding box, for placing artwork. */
export const WINDOW_BOX = { x: AX - AR_IN, y: AY - AR_IN, w: AR_IN * 2, h: A_BOTTOM - (AY - AR_IN) }

const archPath = (r: number, bottom: number) =>
  `M${AX - r},${bottom} V${AY} A${r},${r} 0 0 1 ${AX + r},${AY} V${bottom} Z`

const rgbMatrix = ([r, g, b]: [number, number, number], a: string) => `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${a}`

// ---------------------------------------------------------------- shared defs

export function CardDefs({ p, t }: { p: string; t: TierTheme }) {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <linearGradient id={`${p}-gold`} x1="0" y1="0" x2="1" y2="1">
          {t.metal.map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id={`${p}-goldV`} x1="0" y1="0" x2="0" y2="1">
          {[0, 0.22, 0.5, 0.72, 1].map((o, i) => (
            <stop key={o} offset={o} stopColor={t.metalV[i]} />
          ))}
        </linearGradient>
        <linearGradient id={`${p}-brass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={t.brass[0]} />
          <stop offset="0.45" stopColor={t.brass[1]} />
          <stop offset="1" stopColor={t.brass[2]} />
        </linearGradient>
        <linearGradient id={`${p}-edge`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.edge[0]} />
          <stop offset="0.5" stopColor={t.edge[1]} />
          <stop offset="1" stopColor={t.edge[2]} />
        </linearGradient>
        <linearGradient id={`${p}-field`} x1="0" y1="0" x2="1" y2="1">
          {[0, 0.3, 0.58, 0.82, 1].map((o, i) => (
            <stop key={o} offset={o} stopColor={t.field[i]} />
          ))}
        </linearGradient>
        <radialGradient id={`${p}-tierGlow`} cx="250" cy="514" r="170" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 360) scale(1 0.3)">
          <stop offset="0" stopColor={t.tierGlow[0]} stopOpacity={t.tierGlow[1]} />
          <stop offset="0.45" stopColor={t.tierGlow[2]} stopOpacity={t.tierGlow[3]} />
          <stop offset="1" stopColor={t.tierGlow[2]} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-sky`} x1="0" y1="92" x2="0" y2="404" gradientUnits="userSpaceOnUse">
          {[0, 0.38, 0.7, 0.9, 1].map((o, i) => (
            <stop key={o} offset={o} stopColor={t.sky[i]} />
          ))}
        </linearGradient>
        <radialGradient id={`${p}-portal`} cx="250" cy="262" r="150" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="0.12" stopColor={t.gemA.hi} stopOpacity="0.7" />
          <stop offset="0.35" stopColor={t.gemA.light} stopOpacity="0.4" />
          <stop offset="0.65" stopColor={t.gemB.mid} stopOpacity="0.14" />
          <stop offset="1" stopColor={t.gemB.mid} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-ray`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={t.gemA.hi} stopOpacity="0.32" />
          <stop offset="1" stopColor={t.gemA.hi} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${p}-vignette`} cx="250" cy="262" r="230" gradientUnits="userSpaceOnUse">
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.8" />
        </radialGradient>
        <radialGradient id={`${p}-enamel`} cx="0.4" cy="0.32" r="0.8">
          <stop offset="0" stopColor={t.enamel[0]} />
          <stop offset="0.5" stopColor={t.enamel[1]} />
          <stop offset="1" stopColor={t.enamel[2]} />
        </radialGradient>
        <linearGradient id={`${p}-panel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={t.panel[0]} stopOpacity="0.96" />
          <stop offset="1" stopColor={t.panel[1]} stopOpacity="0.97" />
        </linearGradient>
        <linearGradient id={`${p}-tierFill`} x1="0" y1="0" x2="0" y2="1">
          {[0, 0.42, 0.7, 1].map((o, i) => (
            <stop key={o} offset={o} stopColor={t.tierFill[i]} />
          ))}
        </linearGradient>
        {(["a", "b"] as const).map((tone) => {
          const g = tone === "a" ? t.gemA : t.gemB
          return (
            <radialGradient key={tone} id={`${p}-gem-${tone}`} cx="0.38" cy="0.32" r="0.75">
              <stop offset="0" stopColor={g.hi} />
              <stop offset="0.35" stopColor={g.light} />
              <stop offset="0.75" stopColor={g.mid} />
              <stop offset="1" stopColor={g.dark} />
            </radialGradient>
          )
        })}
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
        <linearGradient id={`${p}-glass`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.42" />
          <stop offset="0.35" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor={t.gemA.light} stopOpacity="0.25" />
        </linearGradient>
        <clipPath id={`${p}-window`}>
          <path d={archPath(AR_IN, A_BOTTOM)} />
        </clipPath>
        <clipPath id={`${p}-spool`}>
          <polygon points="196,200 304,200 290,266 304,330 196,330 210,266" />
        </clipPath>

        {/* Aged metal: grain, a bevel lit from the top left, and a cast shadow. */}
        <filter id={`${p}-metal`} x="-6%" y="-6%" width="112%" height="112%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values={rgbMatrix(t.grain, "0.9 0 0 0 -0.32")} result="grainA" />
          <feComposite in="grainA" in2="SourceAlpha" operator="in" result="grain" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.5" result="blur" />
          <feSpecularLighting in="blur" surfaceScale="4.2" specularConstant="1.1" specularExponent="20" lightingColor={t.specular} result="spec">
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
          <feSpecularLighting in="blur" surfaceScale="3" specularConstant="1.2" specularExponent="16" lightingColor={t.specular} result="spec">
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
          <feFlood floodColor={t.tierGlowF[0]} floodOpacity={t.tierGlowF[1]} />
          <feComposite in2="b" operator="in" result="warm" />
          <feGaussianBlur in="SourceAlpha" stdDeviation="12" result="b2" />
          <feFlood floodColor={t.tierGlowF[2]} floodOpacity={t.tierGlowF[3]} />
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
          <feColorMatrix type="matrix" values={rgbMatrix(t.mottle[0], "1.3 0 0 0 -0.55")} />
        </filter>
        <filter id={`${p}-mottleViolet`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="4" />
          <feColorMatrix type="matrix" values={rgbMatrix(t.mottle[1], "1.3 0 0 0 -0.55")} />
        </filter>
      </defs>
    </svg>
  )
}

// ---------------------------------------------------------------- small parts

function Engraved({
  t,
  x,
  y,
  size,
  children,
  family = SERIF,
  weight = 600,
  spacing = 0,
  fill,
  light,
  anchor = "middle",
  textLength,
}: {
  t: TierTheme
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
      <text {...common} y={y + 1} fill={light ?? t.hi} opacity={0.55}>
        {children}
      </text>
      <text {...common} y={y} fill={fill ?? t.ink}>
        {children}
      </text>
    </g>
  )
}

function Gem({ p, t, cx, cy, r, tone }: { p: string; t: TierTheme; cx: number; cy: number; r: number; tone: "a" | "b" }) {
  const c = tone === "a" ? t.gemA : t.gemB
  const outer = Array.from({ length: 8 }, (_, k) => polar(cx, cy, r, 22.5 + k * 45))
  const table = Array.from({ length: 8 }, (_, k) => polar(cx, cy, r * 0.5, 22.5 + k * 45))
  const shades = [c.deep, c.dark, c.mid, c.light, c.hi]
  return (
    <g>
      <circle cx={cx} cy={cy} r={r * 2.1} fill={c.mid} opacity={0.5} filter={`url(#${p}-blur6)`} />
      <circle cx={cx} cy={cy} r={r * 1.32} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <circle cx={cx} cy={cy} r={r * 1.1} fill="#120c06" />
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

/** A domed metal stud: the plain fitting of the lower tiers. */
function Stud({ p, t, cx, cy, r }: { p: string; t: TierTheme; cx: number; cy: number; r: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <circle cx={cx} cy={cy} r={r * 0.62} fill="none" stroke={t.ink} strokeOpacity={0.55} strokeWidth={1} />
      <ellipse cx={cx - r * 0.3} cy={cy - r * 0.35} rx={r * 0.32} ry={r * 0.2} fill={t.hi} opacity={0.55} />
    </g>
  )
}

/** A faceted compass star: every point split into a lit and a shaded half. */
function CompassStar({ p, t, cx, cy, ro, ri, n, rot = 0 }: { p: string; t: TierTheme; cx: number; cy: number; ro: number; ri: number; n: number; rot?: number }) {
  const ramp = t.shadeRamp
  const shade = (v: number) => ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))]
  const parts: ReactNode[] = []
  for (let k = 0; k < n; k++) {
    const a = rot - 90 + (k * 360) / n
    const tip = polar(cx, cy, ro, a)
    const left = polar(cx, cy, ri, a - 180 / n)
    const right = polar(cx, cy, ri, a + 180 / n)
    parts.push(
      <polygon key={`${k}a`} points={[[cx, cy] as [number, number], left, tip].map(pt).join(" ")} fill={shade(lightAt(a - 30))} />,
      <polygon key={`${k}b`} points={[[cx, cy] as [number, number], tip, right].map(pt).join(" ")} fill={shade(lightAt(a + 30))} />,
    )
  }
  return <g filter={`url(#${p}-bevel)`}>{parts}</g>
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

export function FieldBase({ p, t }: { p: string; t: TierTheme }) {
  const [s1, s2, s3] = t.sparkle
  return (
    <g>
      <rect width={W} height={H} fill={`url(#${p}-field)`} />
      <rect width={W} height={H} filter={`url(#${p}-mottle)`} opacity={t.mottleOpacity[0]} />
      <rect width={W} height={H} filter={`url(#${p}-mottleViolet)`} opacity={t.mottleOpacity[1]} />
      <g fill="none" stroke={t.graticule} strokeOpacity={t.graticuleOpacity} strokeWidth={1}>
        {[90, 150, 210, 270, 330].map((rx) => (
          <ellipse key={rx} cx={250} cy={360} rx={rx} ry={330} />
        ))}
        {[120, 220, 320, 420, 520, 620].map((y) => (
          <path key={y} d={`M30,${y} Q250,${y - 26} 470,${y}`} />
        ))}
      </g>
      <g fill="none" strokeLinecap="round">
        {ROUTES.map((d) => (
          <g key={d}>
            <path d={d} stroke="#000" strokeOpacity={0.45} strokeWidth={2.2} strokeDasharray="1 6" transform="translate(0.8 1)" />
            <path d={d} stroke={t.route} strokeOpacity={0.75} strokeWidth={1.6} strokeDasharray="1 6" />
          </g>
        ))}
      </g>
      {PORTS.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r={3.6} fill={t.route} opacity={0.9} />
          <circle cx={x} cy={y} r={1.6} fill={t.field[1]} />
        </g>
      ))}
      {s1 > 0 && <rect width={W} height={H} filter={`url(#${p}-sparkle)`} opacity={s1} />}
      {s2 > 0 && <rect width={W} height={H} filter={`url(#${p}-sparkleViolet)`} opacity={s2} />}
      {s3 > 0 && <rect width={W} height={H} filter={`url(#${p}-sparkleFine)`} opacity={s3} />}
    </g>
  )
}

// ---------------------------------------------------------------- window

const STARS: [number, number, number][] = [
  [128, 150, 1.4], [150, 118, 1], [176, 168, 1.2], [212, 128, 0.9], [302, 122, 1.5], [342, 118, 1.2],
  [372, 140, 1.1], [390, 196, 0.9], [118, 208, 1], [384, 300, 0.9], [116, 330, 1.1], [226, 104, 0.8],
]

/**
 * The arched window: a themed backdrop with the category emblem, and the AI
 * artwork over it once the card reports it loaded (it fades in; the emblem stays as the
 * fallback when there is no artwork or it fails). The artwork is oversized
 * so the parallax shift never shows an edge, and cropped to the arch.
 */
export function WindowArt({
  p,
  t,
  category,
  art,
  artReady,
}: {
  p: string
  t: TierTheme
  category: CategoryKey
  art?: string | null
  artReady?: boolean
}) {
  const bleed = 16
  const size = WINDOW_BOX.w + bleed * 2
  return (
    <g clipPath={`url(#${p}-window)`}>
      <rect x={80} y={80} width={340} height={330} fill={`url(#${p}-sky)`} />
      <ellipse cx={170} cy={150} rx={110} ry={40} fill={t.aura[0]} opacity={0.18} filter={`url(#${p}-blur14)`} transform="rotate(-18 170 150)" />
      <ellipse cx={330} cy={140} rx={100} ry={36} fill={t.aura[1]} opacity={0.22} filter={`url(#${p}-blur14)`} transform="rotate(14 330 140)" />
      {STARS.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#f2fbff" opacity={0.8} />
      ))}
      <circle cx={250} cy={262} r={150} fill={`url(#${p}-portal)`} opacity={t.glow} />
      <g opacity={0.55 + t.glow * 0.45}>
        <CategoryEmblem p={p} t={t} category={category} />
      </g>
      {art && (
        <image
          className={`lg-art${artReady ? " is-ready" : ""}`}
          href={art}
          x={WINDOW_BOX.x - bleed}
          // Square art in a nearly square window: centre it slightly low so the
          // relic sits in the arch, not under the score medallion.
          y={WINDOW_BOX.y - bleed + 4}
          width={size}
          height={size}
          preserveAspectRatio="xMidYMid slice"
        />
      )}
      {/* Inner shadow: the window is set back behind the bezel. */}
      <rect x={80} y={80} width={340} height={330} fill={`url(#${p}-vignette)`} />
      <path d={archPath(AR_IN, A_BOTTOM + 30)} fill="none" stroke="#000" strokeOpacity={0.85} strokeWidth={30} filter={`url(#${p}-blur14)`} />
      <path d={archPath(AR_IN, A_BOTTOM + 30)} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={8} filter={`url(#${p}-blur6)`} />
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

function Cartouche({ p, t, y, text }: { p: string; t: TierTheme; y: number; text: string }) {
  const w = Math.max(104, text.length * 9.9 + 44)
  const x = 250 - w / 2
  const shape = `M${x + 8},${y - 10} H${x + w - 8} L${x + w},${y} L${x + w - 8},${y + 10} H${x + 8} L${x},${y} Z`
  return (
    <g>
      <path d={shape} fill={`url(#${p}-goldV)`} filter={`url(#${p}-bevel)`} />
      <path d={shape} transform={`translate(250 ${y}) scale(0.94 0.72) translate(-250 ${-y})`} fill="#0d0a06" />
      <text x={250} y={y + 3.4} textAnchor="middle" fontFamily={SERIF} fontSize={9.5} fontWeight={700} letterSpacing={2.6} fill={t.label}>
        {text}
      </text>
    </g>
  )
}

const FILIGREE_MAIN = "M35,112 C35,74 40,52 55,42 C64,36 80,35 112,35"
const FILIGREE_CURLS = "M35,112 c0,9 9,13 14,8 c5,-5 1,-12 -4,-10 M112,35 c9,0 13,9 8,14 c-5,5 -12,1 -10,-4"
const FILIGREE_LEAF = "M47,88 C50,66 62,52 86,47 M58,74 c4,-6 9,-11 16,-14"

/** An engraved scroll bracket for one corner, drawn for the top-left and mirrored. */
function Filigree({ p, t, transform, leaf = true }: { p: string; t: TierTheme; transform?: string; leaf?: boolean }) {
  return (
    <g transform={transform} fill="none" strokeLinecap="round">
      <path d={FILIGREE_MAIN} stroke="#000" strokeOpacity={0.6} strokeWidth={5} transform="translate(1 1.6)" />
      <path d={FILIGREE_MAIN} stroke={`url(#${p}-gold)`} strokeWidth={3.6} />
      <path d={FILIGREE_MAIN} stroke={t.hi} strokeOpacity={0.45} strokeWidth={0.9} transform="translate(-0.7 -0.7)" />
      <path d={FILIGREE_CURLS} stroke={`url(#${p}-gold)`} strokeWidth={2.4} />
      {leaf && <path d={FILIGREE_LEAF} stroke={t.accent} strokeOpacity={0.75} strokeWidth={1.4} />}
      <path d={star(52, 52, 6, 2.2, 4, 45)} fill={t.accent} stroke="none" />
    </g>
  )
}

export function Frame({ p, t, topLabel, bottomLabel }: { p: string; t: TierTheme; topLabel?: string; bottomLabel?: string }) {
  const o = t.ornament
  const rope = ropeAlong(18, 6.5, 50, 110)
  const corners: [number, number][] = [[30, 30], [470, 30], [30, 670], [470, 670]]
  return (
    <g>
      {/* Card edge */}
      <path d={`${roundRect(0, 0, W, H, 26)} ${roundRect(6, 6, W - 12, H - 12, 21)}`} fillRule="evenodd" fill={`url(#${p}-edge)`} />
      {/* Main frame band */}
      <path d={`${roundRect(6, 6, W - 12, H - 12, 21)} ${roundRect(30, 30, W - 60, H - 60, 10)}`} fillRule="evenodd" fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {/* Engraved rules */}
      <g fill="none">
        <path d={roundRect(11.5, 11.5, W - 23, H - 23, 17)} stroke={t.ink} strokeOpacity={0.85} strokeWidth={1.2} />
        <path d={roundRect(12.5, 12.5, W - 23, H - 23, 17)} stroke={t.hi} strokeOpacity={0.35} strokeWidth={0.8} />
        <path d={roundRect(24.5, 24.5, W - 49, H - 49, 12)} stroke={t.ink} strokeOpacity={0.85} strokeWidth={1.2} />
        <path d={roundRect(25.5, 25.5, W - 49, H - 49, 12)} stroke={t.hi} strokeOpacity={0.3} strokeWidth={0.8} />
      </g>
      {o.rope && (
        <>
          <path d={rope} stroke={t.ink} strokeOpacity={0.85} strokeWidth={1.7} strokeLinecap="round" transform="translate(0.6 0.8)" />
          <path d={rope} stroke={t.hi} strokeOpacity={0.55} strokeWidth={1.1} strokeLinecap="round" />
        </>
      )}
      {/* Inner lip, then (higher tiers) a second, thinner molding */}
      <path d={roundRect(30, 30, W - 60, H - 60, 10)} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={4} />
      {o.innerMolding && <path d={roundRect(33.5, 33.5, W - 67, H - 67, 8)} fill="none" stroke={`url(#${p}-gold)`} strokeWidth={2.6} filter={`url(#${p}-bevel)`} />}
      {/* Light catching the frame's inner edges as the card tilts */}
      <g className="lg-rims" fill="none" strokeLinecap="round" filter={`url(#${p}-glow)`}>
        <path className="lg-rim lg-rim-l" d="M31,90 V610" stroke={t.hi} strokeWidth={1.6} />
        <path className="lg-rim lg-rim-r" d="M469,90 V610" stroke={t.hi} strokeWidth={1.6} />
        <path className="lg-rim lg-rim-t" d="M90,31 H410" stroke={t.hi} strokeWidth={1.6} />
      </g>
      {o.filigree !== "none" && (
        <>
          <Filigree p={p} t={t} leaf={o.filigree === "leaf"} />
          <Filigree p={p} t={t} transform={`translate(${W} 0) scale(-1 1)`} leaf={o.filigree === "leaf"} />
          <Filigree p={p} t={t} transform={`translate(0 ${H}) scale(1 -1)`} leaf={false} />
          <Filigree p={p} t={t} transform={`translate(${W} ${H}) scale(-1 -1)`} leaf={false} />
        </>
      )}
      {corners.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          {o.corners === "compass" && (
            <>
              <CompassStar p={p} t={t} cx={x} cy={y} ro={30} ri={7} n={4} />
              <CompassStar p={p} t={t} cx={x} cy={y} ro={17} ri={5} n={4} rot={45} />
            </>
          )}
          {o.corners === "star" && <CompassStar p={p} t={t} cx={x} cy={y} ro={22} ri={6} n={4} rot={45} />}
          {o.corners === "stud" ? (
            <Stud p={p} t={t} cx={x} cy={y} r={9} />
          ) : (
            <>
              <circle cx={x} cy={y} r={4.5} fill={t.edge[1]} />
              <circle cx={x} cy={y} r={2.4} fill={t.accent} />
            </>
          )}
        </g>
      ))}
      {topLabel && <Cartouche p={p} t={t} y={18} text={topLabel} />}
      {bottomLabel && <Cartouche p={p} t={t} y={682} text={bottomLabel} />}
    </g>
  )
}

// ---------------------------------------------------------------- front overlay

function ArchBezel({ p, t }: { p: string; t: TierTheme }) {
  const o = t.ornament
  const band = `M${AX - AR_OUT},${A_BOTTOM} V${AY} A${AR_OUT},${AR_OUT} 0 0 1 ${AX + AR_OUT},${AY} V${A_BOTTOM} H${AX + AR_IN} V${AY} A${AR_IN},${AR_IN} 0 0 0 ${AX - AR_IN},${AY} V${A_BOTTOM} Z`
  const ticks: ReactNode[] = []
  const step = o.fineTicks ? 5 : 15
  for (let deg = 180; deg <= 360; deg += step) {
    const long = deg % 15 === 0
    const [x1, y1] = polar(AX, AY, long ? 161 : 165, deg)
    const [x2, y2] = polar(AX, AY, long ? 175 : 171, deg)
    ticks.push(<line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.ink} strokeWidth={long ? 1.5 : 1} strokeOpacity={0.9} />)
  }
  for (let y = 262; y <= 398; y += o.fineTicks ? 9 : 27) {
    const long = (y - 262) % 27 === 0
    for (const side of [-1, 1]) {
      const xIn = AX + side * 161
      const xOut = AX + side * (long ? 175 : 170)
      ticks.push(<line key={`${side}-${y}`} x1={xIn} y1={y} x2={xOut} y2={y} stroke={t.ink} strokeWidth={long ? 1.5 : 1} strokeOpacity={0.9} />)
    }
  }
  const diamonds = [225, 315].map((deg) => polar(AX, AY, 168, deg))
  const rim = AR_IN + 1.5
  return (
    <g>
      <path d={band} fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ticks}
      {o.bezelDiamonds &&
        diamonds.map(([x, y]) => (
          <g key={x}>
            <path d={star(x, y, 9, 4, 2, 45)} fill={t.accent} filter={`url(#${p}-bevel)`} />
            <circle cx={x} cy={y} r={2.2} fill={t.gemA.light} />
          </g>
        ))}
      {/* Window lip shadow */}
      <path d={archPath(AR_IN, A_BOTTOM)} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={4} />
      <path d={`M${AX - AR_IN - 1},${A_BOTTOM} V${AY} A${AR_IN + 1},${AR_IN + 1} 0 0 1 ${AX + AR_IN + 1},${AY} V${A_BOTTOM}`} fill="none" stroke={t.hi} strokeOpacity={0.35} strokeWidth={0.8} />
      {/* Light running along the bezel's inner edge, following the tilt */}
      <g fill="none" strokeLinecap="round" filter={`url(#${p}-glow)`}>
        <path className="lg-rim lg-rim-l" d={`M${AX - rim},${A_BOTTOM - 10} V${AY} A${rim},${rim} 0 0 1 ${pt(polar(AX, AY, rim, 240)).replace(",", " ")}`} stroke={t.hi} strokeWidth={2} />
        <path className="lg-rim lg-rim-t" d={`M${pt(polar(AX, AY, rim, 235)).replace(",", " ")} A${rim},${rim} 0 0 1 ${pt(polar(AX, AY, rim, 305)).replace(",", " ")}`} stroke={t.hi} strokeWidth={2} />
        <path className="lg-rim lg-rim-r" d={`M${pt(polar(AX, AY, rim, 300)).replace(",", " ")} A${rim},${rim} 0 0 1 ${AX + rim},${AY} V${A_BOTTOM - 10}`} stroke={t.hi} strokeWidth={2} />
      </g>
    </g>
  )
}

function ScoreMedallion({ p, t, score }: { p: string; t: TierTheme; score: number }) {
  const cx = 250
  const cy = 84
  const ticks: ReactNode[] = []
  for (let k = 0; k < 48; k++) {
    const deg = k * 7.5
    const long = k % 6 === 0
    const [x1, y1] = polar(cx, cy, long ? 34.5 : 36.5, deg)
    const [x2, y2] = polar(cx, cy, 40, deg)
    ticks.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.ink} strokeWidth={long ? 1.4 : 0.8} />)
  }
  return (
    <g>
      <circle cx={cx} cy={cy} r={50} fill={t.medallionGlow[0]} opacity={t.medallionGlow[1]} filter={`url(#${p}-blur14)`} />
      <circle cx={cx} cy={cy} r={43} fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ticks}
      <circle cx={cx} cy={cy} r={33.5} fill="#0e0905" />
      <circle cx={cx} cy={cy} r={32} fill={`url(#${p}-enamel)`} />
      <circle cx={cx} cy={cy} r={32} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={3} />
      <ellipse cx={cx - 8} cy={cy - 17} rx={16} ry={6} fill="#ffffff" opacity={0.13} />
      <text x={cx} y={cy - 13} textAnchor="middle" fontFamily={SANS} fontSize={8} fontWeight={600} letterSpacing={2.2} fill={t.label}>
        SCORE
      </text>
      <text x={cx} y={cy + 12} textAnchor="middle" fontFamily={SANS} fontSize={25} fontWeight={650} fill="#fff8e6" style={{ fontVariantNumeric: "tabular-nums" }}>
        {score.toFixed(1)}
      </text>
    </g>
  )
}

function NamePlate({ p, t, name, destination, accent }: { p: string; t: TierTheme; name: string; destination: string; accent?: string }) {
  const plate = "M98,410 H402 L424,428 V456 L402,474 H98 L76,456 V428 Z"
  const inner = "M102,416 H398 L416,431 V453 L398,468 H102 L84,453 V431 Z"
  // Cinzel caps run about 0.74 em per character; shrink long names to fit the plate.
  const size = Math.min(24, 300 / Math.max(1, name.length * 0.74))
  const estimated = name.length * size * 0.74
  return (
    <g>
      <path d={plate} fill={`url(#${p}-goldV)`} filter={`url(#${p}-metal)`} />
      <path d={inner} fill={`url(#${p}-brass)`} />
      <path d={inner} fill="none" stroke={t.ink} strokeOpacity={0.8} strokeWidth={1.2} />
      <path d="M103,417.5 H397" stroke={t.ink} strokeOpacity={0.5} strokeWidth={1.5} />
      {[[92, 442], [408, 442]].map(([x, y]) =>
        accent ? (
          // Destination market accent: two small jewels set in the plate.
          <g key={x}>
            <circle cx={x} cy={y} r={7.5} fill={accent} opacity={0.4} filter={`url(#${p}-blur6)`} />
            <circle cx={x} cy={y} r={5.4} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
            <circle cx={x} cy={y} r={3.8} fill={accent} />
            <circle cx={x} cy={y} r={3.8} fill="#000" opacity={0.25} />
            <circle cx={x - 1.2} cy={y - 1.3} r={1.3} fill="#fff" opacity={0.85} />
          </g>
        ) : (
          <g key={x}>
            <circle cx={x} cy={y} r={4.6} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
            <line x1={x - 2.6} y1={y + 2.6} x2={x + 2.6} y2={y - 2.6} stroke={t.ink} strokeWidth={1} />
          </g>
        ),
      )}
      <Engraved t={t} x={250} y={445} size={size} weight={700} spacing={0.6} textLength={estimated > 300 ? 300 : undefined}>
        {name}
      </Engraved>
      <Engraved t={t} x={250} y={462} size={11.5} family={SANS} weight={700} spacing={1.6}>
        {`DESTINATION · ${destination.toUpperCase()}`}
      </Engraved>
    </g>
  )
}

function TierTitle({ p, t, label }: { p: string; t: TierTheme; label: string }) {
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
      <text {...common} y={528.5} fill={t.groove}>
        {text}
      </text>
      <text className="lg-tier-text" {...common} fill={`url(#${p}-tierFill)`} filter={`url(#${p}-tierGlowF)`}>
        {text}
      </text>
      <g>
        <path d="M128,543 H226" stroke={t.line} strokeWidth={1.6} />
        <path d="M274,543 H372" stroke={t.line} strokeWidth={1.6} />
        <path d={star(250, 543, 7, 2.6, 2, 90)} fill={t.accent} filter={`url(#${p}-bevel)`} />
        {t.ornament.sideGems ? (
          <>
            <Gem p={p} t={t} cx={124} cy={543} r={4.2} tone="b" />
            <Gem p={p} t={t} cx={376} cy={543} r={4.2} tone="b" />
          </>
        ) : (
          <>
            <Stud p={p} t={t} cx={124} cy={543} r={4.4} />
            <Stud p={p} t={t} cx={376} cy={543} r={4.4} />
          </>
        )}
      </g>
    </g>
  )
}

function StatPanel({ p, t, x, y, w, h, label, value }: { p: string; t: TierTheme; x: number; y: number; w: number; h: number; label: string; value: string }) {
  return (
    <g>
      <path d={roundRect(x - 2.5, y - 2.5, w + 5, h + 5, 9)} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <path d={roundRect(x, y, w, h, 7)} fill="#0b0703" />
      <path d={roundRect(x + 1, y + 1, w - 2, h - 2, 6)} fill={`url(#${p}-panel)`} />
      <path d={`M${x + 8},${y + 2} H${x + w - 8}`} stroke="#000" strokeOpacity={0.7} strokeWidth={2} />
      <path d={`M${x + 8},${y + h - 1.5} H${x + w - 8}`} stroke={t.panelLine} strokeOpacity={0.18} strokeWidth={1} />
      <text x={x + w / 2} y={y + 23} textAnchor="middle" fontFamily={SANS} fontSize={13} fontWeight={500} fill={t.statLabel}>
        {label}
      </text>
      <text x={x + w / 2} y={y + 55} textAnchor="middle" fontFamily={SANS} fontSize={27} fontWeight={600} fill="#fbf4e2" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </text>
    </g>
  )
}

/** Ember-lit fractures across the frame, window and plate: the Unstable card. */
const FRACTURES: string[] = [
  "M6,214 L30,226 L52,218 L76,244 L92,238",
  "M494,118 L468,132 L452,126 L430,150 L414,146 L404,168",
  "M402,436 L424,446 L448,440 L470,468 L494,474",
  "M6,520 L34,512 L60,530 L78,524 L98,548",
  "M310,694 L322,668 L316,648 L336,626",
  "M200,6 L208,30 L198,46 L214,62",
  "M92,300 L108,312 L104,330 L122,344",
  "M408,270 L392,284 L398,300 L382,318",
]

function Fractures({ p }: { p: string }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {FRACTURES.map((d) => (
        <g key={d}>
          <path d={d} stroke="#000" strokeWidth={4.5} strokeOpacity={0.85} />
          <path className="lg-ember" d={d} stroke="#ff5a1f" strokeWidth={5} strokeOpacity={0.55} filter={`url(#${p}-blur6)`} />
          <path className="lg-ember" d={d} stroke="#ffb27a" strokeWidth={1.3} />
        </g>
      ))}
    </g>
  )
}

const percent = (v: number) => `${v.toFixed(1)}%`

export function FrontOverlay({ p, t, data, accent }: { p: string; t: TierTheme; data: LegendCardData; accent?: string }) {
  const panelW = 128
  const gap = 12
  const x0 = (W - (panelW * 3 + gap * 2)) / 2
  return (
    <g>
      <rect width={W} height={H} fill={`url(#${p}-tierGlow)`} />
      <Frame p={p} t={t} topLabel="MARGINX · MARKET LEGENDS" bottomLabel={data.sample ? "SAMPLE DATA" : data.estimated ? "ESTIMATED · RULES V1" : "RULES V1"} />
      <ArchBezel p={p} t={t} />
      {t.ornament.sideGems ? (
        <>
          <Gem p={p} t={t} cx={AX - 168} cy={AY} r={11} tone="a" />
          <Gem p={p} t={t} cx={AX + 168} cy={AY} r={11} tone="a" />
        </>
      ) : (
        <>
          <Stud p={p} t={t} cx={AX - 168} cy={AY} r={10} />
          <Stud p={p} t={t} cx={AX + 168} cy={AY} r={10} />
        </>
      )}
      <ScoreMedallion p={p} t={t} score={data.score} />
      <NamePlate p={p} t={t} name={data.productName} destination={data.destination} accent={accent} />
      <TierTitle p={p} t={t} label={data.tierLabel} />
      <StatPanel p={p} t={t} x={x0} y={558} w={panelW} h={68} label="Unit margin" value={percent(data.unitMarginPercent)} />
      <StatPanel p={p} t={t} x={x0 + panelW + gap} y={558} w={panelW} h={68} label="After stress" value={percent(data.stressedMarginPercent)} />
      <StatPanel p={p} t={t} x={x0 + (panelW + gap) * 2} y={558} w={panelW} h={68} label="Freight share" value={percent(data.freightSharePercent)} />
      <text x={250} y={651} textAnchor="middle" fontFamily={SANS} fontSize={11} fontWeight={500} fill={t.statLabel} opacity={0.85}>
        Unit margin is before overheads and income tax
      </text>
      {t.ornament.cracks && <Fractures p={p} />}
    </g>
  )
}

// ---------------------------------------------------------------- card back (always the Legendary gold)

const CRACKS: [number, number][][] = [
  [[0, 0], [22, -8], [40, -4], [66, -20], [92, -14], [128, -36]],
  [[0, 0], [16, 18], [24, 44], [48, 58], [56, 92], [84, 120]],
  [[0, 0], [-20, 12], [-38, 8], [-60, 30], [-90, 28], [-124, 52]],
  [[0, 0], [-10, -20], [-30, -36], [-34, -66], [-58, -86], [-66, -122]],
  [[0, 0], [8, -22], [4, -48], [24, -70], [20, -100], [40, -132]],
  [[0, 0], [-18, 24], [-14, 52], [-36, 74], [-34, 108], [-56, 136]],
  [[0, 0], [24, 8], [50, 24], [70, 20], [100, 44], [130, 50]],
]

export function BackArt({ p, t }: { p: string; t: TierTheme }) {
  const cx = 250
  const cy = 318
  const ringTicks: ReactNode[] = []
  for (let k = 0; k < 72; k++) {
    const deg = k * 5
    const long = k % 3 === 0
    const [x1, y1] = polar(cx, cy, long ? 138 : 142, deg)
    const [x2, y2] = polar(cx, cy, 149, deg)
    ringTicks.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.ink} strokeWidth={long ? 1.4 : 0.9} />)
  }
  return (
    <g>
      <FieldBase p={p} t={t} />
      <Frame p={p} t={t} topLabel="MARGINX" bottomLabel="MARKET LEGENDS" />
      <circle cx={cx} cy={cy} r={170} fill={t.gemA.mid} opacity={0.12} filter={`url(#${p}-blur14)`} />
      <path d={`M${cx - 156},${cy} A156,156 0 1 0 ${cx + 156},${cy} A156,156 0 1 0 ${cx - 156},${cy} Z M${cx - 134},${cy} A134,134 0 1 1 ${cx + 134},${cy} A134,134 0 1 1 ${cx - 134},${cy} Z`} fillRule="evenodd" fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      {ringTicks}
      <CompassStar p={p} t={t} cx={cx} cy={cy} ro={128} ri={22} n={4} />
      <CompassStar p={p} t={t} cx={cx} cy={cy} ro={92} ri={18} n={4} rot={45} />
      <CompassStar p={p} t={t} cx={cx} cy={cy} ro={64} ri={16} n={8} rot={22.5} />
      <circle className="lg-charge" cx={cx} cy={cy} r={90} fill={`url(#${p}-charge)`} />
      <Gem p={p} t={t} cx={cx} cy={cy} r={26} tone="b" />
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
      <Engraved t={t} x={250} y={540} size={26} weight={800} spacing={6} fill={t.accent} light="#000">
        MARKET LEGENDS
      </Engraved>
      <text x={250} y={572} textAnchor="middle" fontFamily={SANS} fontSize={11} fontWeight={600} letterSpacing={3.5} fill="#9fe9e0" opacity={0.85}>
        FORGED FROM REAL PRICING RESULTS
      </text>
    </g>
  )
}
