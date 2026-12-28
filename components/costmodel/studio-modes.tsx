"use client"

import { type ReactNode, useState } from "react"
import { cx } from "@/components/studio/ui"
import { type EstimateMode, QUICK_COVERAGE, fullCoverage } from "@/lib/costmodel/coverage"
import { FullCosts, useFullForm } from "./full-costs"
import { ModeSwitch } from "./mode-switch"

/**
 * The choice between today's Studio and the Full costs preview (only rendered
 * while COST_MODEL_ENABLED is on). Both stay mounted once opened, so moving
 * between them never loses what was typed.
 */
export function StudioModes({ analysisKey, children }: { analysisKey: string; children: ReactNode }) {
  // Opening another analysis always lands on the Quick estimate, which shows it.
  const [choice, setChoice] = useState<{ mode: EstimateMode; key: string }>({ mode: "quick", key: analysisKey })
  const mode = choice.key === analysisKey ? choice.mode : "quick"
  const [fullOpened, setFullOpened] = useState(false)
  const full = useFullForm()

  return (
    <>
      {/* The room above the switch is for the mascot's flip. */}
      <div className="border-b border-line bg-surface px-4 pb-4 pt-6 sm:px-6">
        <div className="mx-auto w-full max-w-screen-2xl">
          <ModeSwitch
            value={mode}
            coverages={{ quick: QUICK_COVERAGE, full: fullCoverage(full.form, full.resolved.values) }}
            onChange={(next) => {
              setChoice({ mode: next, key: analysisKey })
              if (next === "full") setFullOpened(true)
            }}
          />
        </div>
      </div>
      <div className="relative">
        <View active={mode === "quick"} animated={fullOpened}>
          {children}
        </View>
        {fullOpened && (
          <View active={mode === "full"} animated>
            <FullCosts state={full} />
          </View>
        )}
      </div>
    </>
  )
}

/**
 * One of the two views. The new one is in place at once and fades in, moving up
 * a little; the old one fades out on top of it, outside the layout, and is then
 * hidden. All of it is CSS transitions, so a quick change of mind reverses them.
 */
function View({ active, animated, children }: { active: boolean; animated: boolean; children: ReactNode }) {
  return (
    <div
      hidden={!active}
      inert={!active}
      className={cx(
        animated && "transition-discrete motion-reduce:transition-none",
        animated && active && "transition-[opacity,translate] duration-250 ease-out starting:translate-y-2 starting:opacity-0",
        animated && !active && "transition-[opacity,display] duration-150 ease-out",
        !active && "pointer-events-none absolute inset-x-0 top-0 opacity-0",
      )}
    >
      {children}
    </div>
  )
}
