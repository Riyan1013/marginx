import { cx } from "@/components/studio/ui"
import { COSTS, type CostKey, type CostState, type Coverage } from "@/lib/costmodel/coverage"

const SPOKEN: Record<CostState, string> = {
  included: "(included)",
  optional: "(can be added)",
  excluded: "(not included)",
}

/**
 * The costs the current estimate counts. A plain list: nothing here can be
 * clicked. Each state has its own icon (check, plus, minus) as well as its own
 * outline, so colour is never the only sign.
 */
export function CoverageChips({ coverage, delays }: { coverage: Coverage; delays: Partial<Record<CostKey, number>> }) {
  return (
    <ul aria-label="Costs in this estimate" className="flex cursor-default flex-wrap gap-1.5">
      {COSTS.map(({ key, label }) => (
        <Chip
          key={key}
          id={key}
          label={coverage.notes[key] ? `${label}: ${coverage.notes[key]}` : label}
          state={coverage.states[key]}
          delay={delays[key] ?? 0}
        />
      ))}
    </ul>
  )
}

function Chip({ id, label, state, delay }: { id: CostKey; label: string; state: CostState; delay: number }) {
  const on = state === "included"
  const available = state !== "excluded"
  // Lighting up takes 200 ms, after `delay`. Switching off takes 120 ms, all together.
  const motion = cx("ease-out motion-reduce:transition-none", available ? "duration-200" : "duration-[120ms]")
  const wait = { transitionDelay: `${available ? delay : 0}ms` }
  return (
    <li data-cost={id} data-state={state} className="relative flex h-6 items-center gap-1.5 rounded-md pl-1.5 pr-2 text-xs">
      <span
        aria-hidden="true"
        style={wait}
        className={cx("absolute inset-0 rounded-md border border-dashed border-line-strong transition-opacity", motion, available && "opacity-0")}
      />
      <span
        aria-hidden="true"
        style={wait}
        className={cx("absolute inset-0 rounded-md border border-[color-mix(in_srgb,var(--color-accent)_55%,var(--color-surface))] transition-opacity", motion, state !== "optional" && "opacity-0")}
      />
      <span
        aria-hidden="true"
        style={wait}
        className={cx("absolute inset-0 rounded-md bg-[color-mix(in_srgb,var(--color-accent)_22%,var(--color-surface))] transition-opacity", motion, !on && "opacity-0")}
      />
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="relative h-3.5 w-3.5 shrink-0">
        {/* Minus; the upright stroke makes it a plus; the filled disc with a tick covers both. */}
        <circle cx="8" cy="8" r="6.25" className="stroke-ink-2" strokeWidth="1.25" />
        <path d="M5.25 8h5.5" className="stroke-ink-2" strokeWidth="1.5" strokeLinecap="round" />
        <path
          d="M8 5.25v5.5"
          style={wait}
          className={cx("origin-center stroke-ink-2 transition-[scale,opacity]", motion, !available && "scale-y-0 opacity-0")}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <g style={wait} className={cx("origin-center transition-[opacity,scale]", motion, !on && "scale-50 opacity-0")}>
          <circle cx="8" cy="8" r="7" className="fill-accent" />
          <path d="m5 8.3 2.1 2.1L11 6.2" className="stroke-canvas" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
      <span style={wait} className={cx("relative whitespace-nowrap text-ink transition-opacity", motion, !available && "opacity-70")}>
        {label}
      </span>
      <span className="sr-only">{SPOKEN[state]}</span>
    </li>
  )
}
