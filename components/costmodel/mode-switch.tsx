import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react"
import { cx } from "@/components/studio/ui"
import { COSTS, type CostKey, type Coverage, type EstimateMode } from "@/lib/costmodel/coverage"
import { CoverageChips } from "./coverage-chips"
import { Mascot, type MascotHandle } from "./mascot"
import styles from "./mode-switch.module.css"

const MODES = [
  { value: "quick", label: "Quick estimate", preview: false },
  { value: "full", label: "Full costs", preview: true },
] as const

const LINE_MS = 700
const CHIP_EVERY_MS = 130
const CHIP_LIFT_MS = 280
/** The light starts a little before the lift, so a cost is lit at the top of it. */
const LIGHT_LEAD_MS = 40

/** One switch to Full costs being played: the costs that light up, and when he lands. */
interface Reveal {
  costs: readonly CostKey[]
  landsAt: number
  /** The states it was planned for. Once they change, costs light up without waiting. */
  states: string
}
const NOTHING: Reveal = { costs: [], landsAt: 0, states: "" }
const statesOf = (coverage: Coverage) => COSTS.map((cost) => coverage.states[cost.key]).join()

/**
 * Two-way switch with the costs the chosen estimate counts. Native radio
 * buttons underneath, so arrow keys and screen readers work.
 *
 * The estimate itself changes at once; what plays here is only a reaction to
 * the click. Nothing plays on page load or while typing.
 */
export function ModeSwitch({
  value,
  coverages,
  onChange,
}: {
  value: EstimateMode
  coverages: Record<EstimateMode, Coverage>
  onChange: (mode: EstimateMode) => void
}) {
  const coverage = coverages[value]
  const root = useRef<HTMLDivElement>(null)
  const mascot = useRef<MascotHandle>(null)
  const spark = useRef<HTMLSpanElement>(null)
  const timers = useRef<number[]>([])
  const frame = useRef(0)
  /** The last choice made with this switch. */
  const chosen = useRef<EstimateMode>(value)
  const [reveal, setReveal] = useState<Reveal>(NOTHING)

  const stopReveal = useCallback(() => {
    window.cancelAnimationFrame(frame.current)
    timers.current.forEach(window.clearTimeout)
    timers.current = []
    mascot.current?.look(null)
  }, [])
  useEffect(() => stopReveal, [stopReveal])
  // The estimate changed without this switch (another analysis was opened): stop at once.
  useEffect(() => {
    if (chosen.current === value) return
    chosen.current = value
    stopReveal()
  }, [value, stopReveal])

  const choose = (next: EstimateMode) => {
    chosen.current = next
    onChange(next)
    stopReveal()
    setReveal(NOTHING)
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const landsAt = mascot.current?.hop(next) ?? 0
    if (next === "quick") return
    const costs = COSTS.map((cost) => cost.key).filter(
      (key) => coverages.quick.states[key] === "excluded" && coverages.full.states[key] !== "excluded",
    )
    setReveal({ costs, landsAt, states: statesOf(coverages.full) })
    // A line still running from the last time must not show again.
    spark.current?.getAnimations().forEach((animation) => animation.cancel())

    const after = (ms: number, act: () => void) => timers.current.push(window.setTimeout(act, ms))
    // Counted from the first frame, when the flip starts: showing the screen can take a moment on a slow phone.
    frame.current = window.requestAnimationFrame(() => {
      after(landsAt, () => {
        spark.current?.animate([{ translate: "-101% 0px" }, { translate: "223% 0px" }], { duration: LINE_MS, easing: "cubic-bezier(0.4, 0, 0.5, 1)" })
      })
      costs.forEach((key, index) =>
        after(landsAt + index * CHIP_EVERY_MS, () => {
          const chip = root.current?.querySelector(`[data-cost="${key}"]`) ?? null
          mascot.current?.look(chip)
          chip?.animate([{ translate: "0px 0px" }, { translate: "0px -4px", offset: 0.4 }, { translate: "0px 0px" }], { duration: CHIP_LIFT_MS, easing: "ease-out" })
        }),
      )
      after(landsAt + costs.length * CHIP_EVERY_MS + 160, () => {
        mascot.current?.look(null)
        mascot.current?.cheer()
        // From here on a cost lights up as soon as it is entered.
        setReveal(NOTHING)
      })
    })
  }

  const lighting = value === "full" && reveal.states === statesOf(coverages.full) ? reveal.costs : NOTHING.costs

  return (
    // Below lg the description goes last, so the room kept for its longest text is never a gap in the middle.
    // Cost names get longer with some ways of selling ("Duty: buyer pays"): Full costs keeps room for
    // another row of them, so choosing one never moves the page.
    <div
      ref={root}
      className={cx(
        "grid grid-cols-1 content-start gap-3 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-x-5",
        value === "full" && "min-h-[244px] sm:min-h-[166px] lg:min-h-[120px] min-[85rem]:min-h-0",
      )}
    >
      <fieldset className="min-w-0">
        <legend className="sr-only">How detailed should the estimate be?</legend>
        <div className="relative rounded-full bg-raised sm:w-[22.5rem]" style={{ "--land": reveal.landsAt } as CSSProperties}>
          <div className="grid grid-cols-2 p-1">
            {MODES.map((mode) => (
              <label
                key={mode.value}
                className={cx(
                  "relative flex h-11 cursor-pointer items-center rounded-full text-sm font-medium",
                  "transition-colors duration-200 motion-reduce:transition-none",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                  mode.value === value ? "text-ink" : "text-ink-2 hover:text-ink",
                  styles.side,
                )}
              >
                <input
                  type="radio"
                  name="studio-mode"
                  value={mode.value}
                  checked={mode.value === value}
                  onChange={() => choose(mode.value)}
                  aria-describedby="studio-mode-summary"
                  className="sr-only"
                />
                <ModeLabel mode={mode} />
              </label>
            ))}
          </div>
          <div
            aria-hidden="true"
            data-pill
            data-mode={value}
            className={cx("pointer-events-none absolute inset-0 grid grid-cols-2 p-1 text-sm font-medium text-canvas", styles.pill)}
          >
            {MODES.map((mode) => (
              <span key={mode.value} className={cx("flex h-11 items-center", styles.side)}>
                <ModeLabel mode={mode} />
              </span>
            ))}
          </div>
          <Mascot ref={mascot} mode={value} />
        </div>
      </fieldset>
      <Summary text={coverage.summary} />
      <div className="relative lg:col-span-2">
        <span aria-hidden="true" data-line data-mode={value} className={cx("absolute inset-x-0 -top-[7px] h-0.5", styles.line)}>
          <span ref={spark} className={styles.spark} />
        </span>
        <CoverageChips
          coverage={coverage}
          delays={Object.fromEntries(lighting.map((key, index) => [key, Math.max(0, reveal.landsAt + index * CHIP_EVERY_MS - LIGHT_LEAD_MS)]))}
        />
      </div>
    </div>
  )
}

function ModeLabel({ mode }: { mode: (typeof MODES)[number] }) {
  return (
    <span className="flex flex-col whitespace-nowrap leading-[18px]">
      {mode.label}
      {mode.preview && <span className="text-xs font-normal leading-[14px]">Preview</span>}
    </span>
  )
}

/**
 * The description, crossfading when it changes. Both texts share one grid cell
 * with room for the longest one, so nothing around it moves. Keyed by their
 * text: going back mid-fade reverses the fade instead of queueing another.
 */
function Summary({ text }: { text: string }) {
  const [shown, setShown] = useState<{ text: string; previous: string | null }>({ text, previous: null })
  if (shown.text !== text) setShown({ text, previous: shown.text })
  const layers = shown.previous === null ? [shown.text] : [shown.previous, shown.text].sort()
  return (
    <div className="order-last grid min-h-[54px] min-w-0 text-[13px] leading-[18px] text-ink-2 sm:min-h-9 lg:order-none lg:min-h-[54px] lg:items-center xl:min-h-9">
      {layers.map((layer) => {
        const current = layer === shown.text
        return (
          <p
            key={layer}
            id={current ? "studio-mode-summary" : undefined}
            aria-hidden={!current}
            className={cx(
              "col-start-1 row-start-1 transition-opacity duration-150 motion-reduce:transition-none",
              shown.previous !== null && "starting:opacity-0",
              !current && "pointer-events-none select-none opacity-0",
            )}
          >
            {layer}
          </p>
        )
      })}
    </div>
  )
}
