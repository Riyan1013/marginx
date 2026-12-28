import { useState } from "react"
import { cx } from "@/components/studio/ui"
import { COSTS, type CostKey } from "@/lib/costmodel/coverage"

const STAGGER_MS = 50

/**
 * The costs the current estimate counts. A plain list: nothing here can be
 * clicked. Included costs get a solid tag and a filled check; the others keep
 * an outline tag and an outline icon, so colour is never the only sign.
 * Every tag keeps its size, so a change never moves the page.
 */
export function CoverageChips({ included }: { included: readonly CostKey[] }) {
  // Newly included costs light up one after another; the rest change at once.
  const [shown, setShown] = useState({ included, added: [] as readonly CostKey[] })
  if (shown.included.join() !== included.join()) {
    setShown({ included, added: included.filter((key) => !shown.included.includes(key)) })
  }

  return (
    <ul aria-label="Costs in this estimate" className="flex cursor-default flex-wrap gap-1.5">
      {COSTS.map(({ key, label }) => (
        <Chip key={key} label={label} on={included.includes(key)} delay={Math.max(shown.added.indexOf(key), 0) * STAGGER_MS} />
      ))}
    </ul>
  )
}

function Chip({ label, on, delay }: { label: string; on: boolean; delay: number }) {
  // In: 200 ms, one by one. Out: 120 ms, all together.
  const motion = cx("ease-out motion-reduce:transition-none", on ? "duration-200" : "duration-[120ms]")
  const wait = { transitionDelay: on ? `${delay}ms` : "0ms" }
  return (
    <li data-included={on} className="relative flex h-6 items-center gap-1.5 rounded-md pl-1.5 pr-2 text-xs">
      <span aria-hidden="true" className="absolute inset-0 rounded-md border border-dashed border-line-strong" />
      <span
        aria-hidden="true"
        style={wait}
        className={cx("absolute inset-0 rounded-md bg-[color-mix(in_srgb,var(--color-accent)_17%,var(--color-surface))] transition-opacity", motion, !on && "opacity-0")}
      />
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="relative h-3.5 w-3.5 shrink-0">
        <path d="M5.5 8h5" className="stroke-ink-2" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="8" r="6.25" className="stroke-ink-2" strokeWidth="1.25" />
        <g style={wait} className={cx("origin-center transition-[opacity,scale]", motion, !on && "scale-50 opacity-0")}>
          <circle cx="8" cy="8" r="7" className="fill-accent" />
          <path
            d="m5 8.3 2.1 2.1L11 6.2"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={on ? 0 : 1}
            // The tick is drawn just after its disc appears.
            style={{ transitionDelay: on ? `${delay + 80}ms` : "0ms" }}
            className={cx("stroke-canvas transition-[stroke-dashoffset]", motion)}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <span style={wait} className={cx("relative text-ink transition-opacity", motion, !on && "opacity-65")}>
        {label}
      </span>
      <span className="sr-only">{on ? "(included)" : "(not included)"}</span>
    </li>
  )
}
