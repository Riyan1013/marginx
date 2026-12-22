/**
 * Built-in category emblems: a crystal-and-metal relic for each product
 * category, drawn in the card's window whenever AI artwork is missing, still
 * loading or failed. Coloured by the tier theme. Drawn on the 500 x 700 card
 * canvas, centred in the arched window (about x 250, y 262).
 */

import type { ReactNode } from "react"
import type { CategoryKey } from "@/lib/legends/categories"
import { lightAt, polar, pt, rotated, star } from "./geometry"
import type { GemTone, TierTheme } from "./tier-themes"

type P = [number, number]

const CX = 250
const CY = 262

/** A crystal body: triangles from a centre point to each edge, shaded by the light. */
function Facets({ p, t, pts, c, tone = "a", rim = 2.2, opacity = 0.94 }: { p: string; t: TierTheme; pts: P[]; c: P; tone?: "a" | "b"; rim?: number; opacity?: number }) {
  const g: GemTone = tone === "a" ? t.gemA : t.gemB
  const shades = [g.deep, g.dark, g.mid, g.light, g.hi]
  const outline = pts.map(pt).join(" ")
  return (
    <g>
      {pts.map((a, k) => {
        const b = pts[(k + 1) % pts.length]
        const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const deg = (Math.atan2(mid[1] - c[1], mid[0] - c[0]) * 180) / Math.PI
        const shade = shades[Math.min(4, Math.floor(lightAt(deg) * 5))]
        return <polygon key={k} points={[a, b, c].map(pt).join(" ")} fill={shade} fillOpacity={opacity} stroke={g.hi} strokeOpacity={0.35} strokeWidth={0.6} />
      })}
      <polygon points={outline} fill={`url(#${p}-glass)`} />
      <polygon points={outline} fill="none" stroke={t.ink} strokeOpacity={0.7} strokeWidth={rim + 1.6} strokeLinejoin="round" />
      <polygon points={outline} fill="none" stroke={`url(#${p}-gold)`} strokeWidth={rim} strokeLinejoin="round" />
    </g>
  )
}

function Jewel({ p, t, cx, cy, r, tone = "b" }: { p: string; t: TierTheme; cx: number; cy: number; r: number; tone?: "a" | "b" }) {
  const g = tone === "a" ? t.gemA : t.gemB
  return (
    <g>
      <circle cx={cx} cy={cy} r={r * 2} fill={g.mid} opacity={0.55} filter={`url(#${p}-blur6)`} />
      <circle cx={cx} cy={cy} r={r * 1.3} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
      <circle cx={cx} cy={cy} r={r} fill={`url(#${p}-gem-${tone})`} />
      <path d={star(cx - r * 0.3, cy - r * 0.35, r * 0.6, r * 0.1, 4, 0)} fill="#fff" opacity={0.9} />
    </g>
  )
}

const metalStroke = (p: string, w: number) => ({ fill: "none", stroke: `url(#${p}-gold)`, strokeWidth: w, strokeLinecap: "round" as const, strokeLinejoin: "round" as const })

// ---------------------------------------------------------------- the six relics

function Handbag({ p, t }: { p: string; t: TierTheme }) {
  const body: P[] = [[182, 222], [318, 222], [336, 344], [164, 344]]
  const flap: P[] = [[182, 222], [318, 222], [306, 266], [250, 286], [194, 266]]
  return (
    <g>
      <path d="M210,224 C204,166 296,166 290,224" {...metalStroke(p, 8)} filter={`url(#${p}-bevel)`} />
      <path d="M210,224 C204,166 296,166 290,224" fill="none" stroke={t.hi} strokeOpacity={0.4} strokeWidth={1.2} />
      <Facets p={p} t={t} pts={body} c={[250, 300]} />
      <path d="M176,336 L192,232 M324,336 L308,232" stroke={t.gemA.hi} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="3 4" />
      <Facets p={p} t={t} pts={flap} c={[250, 244]} tone="b" />
      <Jewel p={p} t={t} cx={250} cy={272} r={8} tone="a" />
    </g>
  )
}

function Spool({ p, t }: { p: string; t: TierTheme }) {
  const body: P[] = [[196, 200], [304, 200], [290, 266], [304, 330], [196, 330], [210, 266]]
  return (
    <g>
      <Facets p={p} t={t} pts={body} c={[250, 266]} />
      <g clipPath={`url(#${p}-spool)`} stroke={t.gemB.light} strokeOpacity={0.55} strokeWidth={1.4}>
        {Array.from({ length: 16 }, (_, k) => (
          <line key={k} x1={180} y1={196 + k * 9} x2={320} y2={210 + k * 9} />
        ))}
      </g>
      <path d="M302,300 C334,306 350,334 336,356 C326,372 300,370 298,384" fill="none" stroke={t.gemB.light} strokeWidth={2.2} strokeLinecap="round" filter={`url(#${p}-glow)`} />
      {[180, 332].map((y) => (
        <g key={y}>
          <rect x={168} y={y} width={164} height={20} rx={6} fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
          <path d={`M176,${y + 6} H324`} stroke={t.hi} strokeOpacity={0.5} strokeWidth={1} />
          <path d={`M176,${y + 15} H324`} stroke={t.ink} strokeOpacity={0.6} strokeWidth={1} />
        </g>
      ))}
      <Jewel p={p} t={t} cx={250} cy={190} r={5} tone="b" />
      <Jewel p={p} t={t} cx={250} cy={342} r={5} tone="b" />
    </g>
  )
}

const POD: P[] = [[14, -8], [44, -19], [72, -10], [86, 0], [72, 10], [44, 19], [14, 8]]

function StarAnise({ p, t }: { p: string; t: TierTheme }) {
  return (
    <g>
      {Array.from({ length: 8 }, (_, k) => {
        const deg = k * 45 - 90
        const pts = rotated(POD, CX, CY, deg)
        const c = rotated([[46, 0]], CX, CY, deg)[0]
        const seed = rotated([[50, 0]], CX, CY, deg)[0]
        return (
          <g key={k}>
            <Facets p={p} t={t} pts={pts} c={c} tone={k % 2 === 0 ? "a" : "b"} rim={1.8} />
            <ellipse cx={seed[0]} cy={seed[1]} rx={7} ry={4.4} transform={`rotate(${deg} ${seed[0]} ${seed[1]})`} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
          </g>
        )
      })}
      <Jewel p={p} t={t} cx={CX} cy={CY} r={12} tone="b" />
    </g>
  )
}

function Chip({ p, t }: { p: string; t: TierTheme }) {
  const body: P[] = [[198, 202], [302, 202], [318, 218], [318, 306], [302, 322], [198, 322], [182, 306], [182, 218]]
  const die: P[] = [[226, 236], [274, 236], [284, 246], [284, 278], [274, 288], [226, 288], [216, 278], [216, 246]]
  const pins: ReactNode[] = []
  for (let k = 0; k < 6; k++) {
    const x = 202.5 + k * 19
    pins.push(
      <rect key={`t${k}`} x={x - 4} y={182} width={8} height={22} rx={2} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />,
      <rect key={`b${k}`} x={x - 4} y={320} width={8} height={22} rx={2} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />,
    )
  }
  const sides = Array.from({ length: 6 }, (_, k) => 214.5 + k * 19)
  return (
    <g>
      {pins}
      {sides.map((y) => (
        <g key={y}>
          <rect x={162} y={y - 4} width={22} height={8} rx={2} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
          <rect x={316} y={y - 4} width={22} height={8} rx={2} fill={`url(#${p}-gold)`} filter={`url(#${p}-bevel)`} />
        </g>
      ))}
      <Facets p={p} t={t} pts={body} c={[250, 262]} />
      <g fill="none" stroke={t.gemB.light} strokeOpacity={0.7} strokeWidth={1.3} strokeLinecap="round">
        {["M226,246 L204,224", "M274,246 L296,224", "M226,278 L204,300", "M274,278 L296,300", "M250,236 V212", "M250,288 V312", "M216,262 H192", "M284,262 H308"].map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {[[204, 224], [296, 224], [204, 300], [296, 300], [250, 212], [250, 312], [192, 262], [308, 262]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={2.6} fill={t.gemB.hi} />
      ))}
      <Facets p={p} t={t} pts={die} c={[250, 262]} tone="b" rim={1.8} />
      <Jewel p={p} t={t} cx={250} cy={262} r={9} tone="a" />
    </g>
  )
}

function Vase({ p, t }: { p: string; t: TierTheme }) {
  const body: P[] = [
    [220, 166], [280, 166], [268, 176], [264, 196], [300, 226], [318, 274], [300, 326], [272, 350], [282, 364],
    [218, 364], [228, 350], [200, 326], [182, 274], [200, 226], [236, 196], [232, 176],
  ]
  return (
    <g>
      <Facets p={p} t={t} pts={body} c={[250, 276]} />
      <path d="M201,226 Q250,240 299,226" {...metalStroke(p, 5)} filter={`url(#${p}-bevel)`} />
      <path d="M201,326 Q250,340 299,326" {...metalStroke(p, 5)} filter={`url(#${p}-bevel)`} />
      <path d="M220,166 H280" {...metalStroke(p, 6)} filter={`url(#${p}-bevel)`} />
      <path d="M218,364 H282" {...metalStroke(p, 6)} filter={`url(#${p}-bevel)`} />
      {/* Carved band of leaves */}
      <g fill="none" stroke={t.gemB.light} strokeOpacity={0.75} strokeWidth={1.3} strokeLinecap="round">
        {[-36, -18, 0, 18, 36].map((dx) => (
          <path key={dx} d={`M${250 + dx},296 c-6,-8 -6,-18 0,-24 c6,6 6,16 0,24`} />
        ))}
      </g>
      <Jewel p={p} t={t} cx={250} cy={258} r={8} tone="b" />
    </g>
  )
}

function Chest({ p, t }: { p: string; t: TierTheme }) {
  const lid: P[] = [[176, 246], [180, 220], [196, 202], [222, 190], [250, 186], [278, 190], [304, 202], [320, 220], [324, 246]]
  const body: P[] = [[176, 246], [324, 246], [318, 352], [182, 352]]
  return (
    <g>
      <Facets p={p} t={t} pts={body} c={[250, 300]} />
      <Facets p={p} t={t} pts={lid} c={[250, 236]} tone="b" />
      {[206, 294].map((x) => (
        <g key={x}>
          <path d={`M${x},196 V352`} {...metalStroke(p, 9)} filter={`url(#${p}-bevel)`} />
          {[214, 270, 330].map((y) => (
            <circle key={y} cx={x} cy={y} r={2.2} fill={t.accent} />
          ))}
        </g>
      ))}
      <path d="M176,246 H324" {...metalStroke(p, 7)} filter={`url(#${p}-bevel)`} />
      <path d="M250,238 l18,8 v22 c0,14 -10,22 -18,26 c-8,-4 -18,-12 -18,-26 v-22 Z" fill={`url(#${p}-gold)`} filter={`url(#${p}-metal)`} />
      <Jewel p={p} t={t} cx={250} cy={262} r={7} tone="a" />
    </g>
  )
}

const RELICS: Record<CategoryKey, (props: { p: string; t: TierTheme }) => ReactNode> = {
  leather_fashion: Handbag,
  textiles: Spool,
  food_spices: StarAnise,
  electronics: Chip,
  handicrafts_home: Vase,
  general_trade: Chest,
}

/** Halo, an engraved seal ring and light rays behind the relic, then the relic itself. */
export function CategoryEmblem({ p, t, category }: { p: string; t: TierTheme; category: CategoryKey }) {
  const Relic = RELICS[category]
  const ticks: ReactNode[] = []
  for (let k = 0; k < 60; k++) {
    const deg = k * 6
    const [x1, y1] = polar(CX, CY, k % 5 === 0 ? 112 : 116, deg)
    const [x2, y2] = polar(CX, CY, 121, deg)
    ticks.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.line} strokeOpacity={0.55} strokeWidth={k % 5 === 0 ? 1.3 : 0.8} />)
  }
  return (
    <g className="lg-emblem">
      <circle cx={CX} cy={CY} r={110} fill={t.gemA.mid} opacity={0.32 * t.glow} filter={`url(#${p}-blur14)`} />
      <g opacity={0.5 * t.glow}>
        {Array.from({ length: 16 }, (_, k) => {
          const a1 = polar(CX, CY, 230, k * 22.5 - 2)
          const a2 = polar(CX, CY, 230, k * 22.5 + 2)
          return <polygon key={k} points={[[CX, CY] as P, a1, a2].map(pt).join(" ")} fill={`url(#${p}-ray)`} />
        })}
      </g>
      <circle cx={CX} cy={CY} r={124} fill="none" stroke={t.line} strokeOpacity={0.35} strokeWidth={1} />
      <circle cx={CX} cy={CY} r={108} fill="none" stroke={t.line} strokeOpacity={0.3} strokeWidth={1} strokeDasharray="2 5" />
      {ticks}
      <ellipse cx={CX} cy={372} rx={90} ry={12} fill={t.gemA.light} opacity={0.35 * t.glow} filter={`url(#${p}-blur6)`} />
      <Relic p={p} t={t} />
    </g>
  )
}
