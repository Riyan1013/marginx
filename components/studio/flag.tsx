import type { ReactNode } from "react"
import { cx } from "./ui"

/**
 * Small inline flags (3:2) for the market selectors. Windows does not draw
 * flag emoji, so these are simplified SVGs; an unknown code shows its letters.
 * Decorative: the market name is always next to the flag.
 */

function star(cx: number, cy: number, r: number): string {
  const points: string[] = []
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : r * 0.4
    const angle = (Math.PI / 5) * i - Math.PI / 2
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`)
  }
  return points.join(" ")
}

const vertical = (a: string, b: string, c: string) => (
  <>
    <rect width="10" height="20" fill={a} />
    <rect x="10" width="10" height="20" fill={b} />
    <rect x="20" width="10" height="20" fill={c} />
  </>
)

const horizontal = (a: string, b: string, c: string) => (
  <>
    <rect width="30" height="6.67" fill={a} />
    <rect y="6.67" width="30" height="6.67" fill={b} />
    <rect y="13.33" width="30" height="6.67" fill={c} />
  </>
)

const unionJack = (
  <>
    <rect width="30" height="20" fill="#012169" />
    <path d="M0,0 30,20 M30,0 0,20" stroke="#fff" strokeWidth="4" />
    <path d="M0,0 30,20 M30,0 0,20" stroke="#C8102E" strokeWidth="1.4" />
    <path d="M15,0 V20 M0,10 H30" stroke="#fff" strokeWidth="6" />
    <path d="M15,0 V20 M0,10 H30" stroke="#C8102E" strokeWidth="3.4" />
  </>
)

const FLAGS: Record<string, ReactNode> = {
  IN: (
    <>
      {horizontal("#FF9933", "#FFFFFF", "#138808")}
      <circle cx="15" cy="10" r="2.4" fill="none" stroke="#000080" strokeWidth="0.7" />
    </>
  ),
  US: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={(i * 2 * 20) / 13} width="30" height={20 / 13} fill="#B22234" />
      ))}
      <rect width="12" height={(20 * 7) / 13} fill="#3C3B6E" />
    </>
  ),
  GB: unionJack,
  DE: horizontal("#000000", "#DD0000", "#FFCE00"),
  FR: vertical("#0055A4", "#FFFFFF", "#EF4135"),
  IT: vertical("#009246", "#FFFFFF", "#CE2B37"),
  ES: (
    <>
      <rect width="30" height="20" fill="#AA151B" />
      <rect y="5" width="30" height="10" fill="#F1BF00" />
    </>
  ),
  NL: horizontal("#AE1C28", "#FFFFFF", "#21468B"),
  IE: vertical("#169B62", "#FFFFFF", "#FF883E"),
  JP: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="6" fill="#BC002D" />
    </>
  ),
  CN: (
    <>
      <rect width="30" height="20" fill="#EE1C25" />
      <polygon points={star(5.5, 5.5, 3.2)} fill="#FFFF00" />
      {[
        [10.5, 2.2],
        [12.2, 4.4],
        [12.2, 7.2],
        [10.5, 9.2],
      ].map(([x, y]) => (
        <polygon key={`${x}-${y}`} points={star(x, y, 1)} fill="#FFFF00" />
      ))}
    </>
  ),
  AU: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <svg width="15" height="10" viewBox="0 0 30 20">
        {unionJack}
      </svg>
      <polygon points={star(7.5, 15, 2.4)} fill="#fff" />
      {[
        [22.5, 16.5],
        [19, 9],
        [22.5, 4],
        [26, 8],
      ].map(([x, y]) => (
        <polygon key={`${x}-${y}`} points={star(x, y, 1.3)} fill="#fff" />
      ))}
    </>
  ),
  CA: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="7.5" height="20" fill="#D52B1E" />
      <rect x="22.5" width="7.5" height="20" fill="#D52B1E" />
      <path
        d="M15,4 L16,6.2 L17.4,5.6 L17,8.8 L19.2,7.4 L18.8,9.4 L20.4,9.8 L17.8,12 L18.4,13.2 L15.4,12.8 L15.4,15.6 L14.6,15.6 L14.6,12.8 L11.6,13.2 L12.2,12 L9.6,9.8 L11.2,9.4 L10.8,7.4 L13,8.8 L12.6,5.6 L14,6.2 Z"
        fill="#D52B1E"
      />
    </>
  ),
  PA: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect x="15" width="15" height="10" fill="#DA121A" />
      <rect y="10" width="15" height="10" fill="#072357" />
      <polygon points={star(7.5, 5, 2.4)} fill="#072357" />
      <polygon points={star(22.5, 15, 2.4)} fill="#DA121A" />
    </>
  ),
}

export function Flag({ code, className }: { code: string; className?: string }) {
  const flag = FLAGS[code]
  if (!flag) {
    return (
      <span
        aria-hidden
        className={cx(
          "inline-flex h-3.5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-raised font-mono text-[8px] font-semibold text-ink-2 ring-1 ring-line",
          className,
        )}
      >
        {code.slice(0, 2)}
      </span>
    )
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 30 20"
      preserveAspectRatio="none"
      className={cx("h-3.5 w-5 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-white/15", className)}
    >
      {flag}
    </svg>
  )
}
