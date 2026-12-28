import { useState } from "react"
import { cx } from "@/components/studio/ui"
import type { Coverage, EstimateMode } from "@/lib/costmodel/coverage"
import { CoverageChips } from "./coverage-chips"

const MODES = [
  { value: "quick", label: "Quick estimate", preview: false },
  { value: "full", label: "Full costs", preview: true },
] as const

const SLIDE = "transition-[translate] duration-250 ease-[cubic-bezier(0.3,0,0.1,1)] motion-reduce:transition-none"

/**
 * Two-way switch with the costs the chosen estimate counts. Native radio
 * buttons underneath, so arrow keys and screen readers work.
 */
export function ModeSwitch({
  value,
  coverage,
  onChange,
}: {
  value: EstimateMode
  coverage: Coverage
  onChange: (mode: EstimateMode) => void
}) {
  const full = value === "full"
  return (
    // Below lg the description goes last, so the room kept for its longest text is never a gap in the middle.
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center lg:gap-x-5">
      <fieldset className="min-w-0">
        <legend className="sr-only">How detailed should the estimate be?</legend>
        {/* Equal columns, no gap: the pill is exactly half the track. */}
        <div className="relative grid grid-cols-2 rounded-full bg-raised p-1 sm:w-96">
          {MODES.map((mode) => (
            <label
              key={mode.value}
              className={cx(
                "relative flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-full px-2 text-sm font-medium",
                "transition-colors duration-200 motion-reduce:transition-none",
                "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                mode.value === value ? "text-ink" : "text-ink-2 hover:text-ink",
              )}
            >
              <input
                type="radio"
                name="studio-mode"
                value={mode.value}
                checked={mode.value === value}
                onChange={() => onChange(mode.value)}
                aria-describedby="studio-mode-summary"
                className="sr-only"
              />
              <ModeLabel mode={mode} />
            </label>
          ))}
          {/* The pill carries its own dark labels, which slide the other way and so stand still:
              the text changes colour exactly at the pill's edge. */}
          <span
            aria-hidden="true"
            data-pill
            className={cx(
              "pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] overflow-hidden rounded-full bg-ink",
              SLIDE,
              full ? "translate-x-full" : "translate-x-0",
            )}
          >
            <span className={cx("grid h-full w-[200%] grid-cols-2 text-sm font-medium text-canvas", SLIDE, full ? "-translate-x-1/2" : "translate-x-0")}>
              {MODES.map((mode) => (
                <span key={mode.value} className="flex items-center justify-center whitespace-nowrap px-2">
                  <ModeLabel mode={mode} />
                </span>
              ))}
            </span>
          </span>
        </div>
      </fieldset>
      <Summary text={coverage.summary} />
      <div className="lg:col-span-2">
        <CoverageChips included={coverage.included} />
      </div>
    </div>
  )
}

function ModeLabel({ mode }: { mode: (typeof MODES)[number] }) {
  return (
    <span className="flex items-baseline gap-1.5">
      {mode.label}
      {mode.preview && <span className="text-xs font-normal">Preview</span>}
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
