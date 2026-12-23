"use client"

import { type ReactNode, useState } from "react"
import { ChoiceCards } from "./choice-cards"
import { FullCosts } from "./full-costs"

type Mode = "quick" | "full"

const MODES = [
  { value: "quick", label: "Quick estimate", detail: "Product, shipping, other costs and percentage fees, in three scenarios." },
  { value: "full", label: "Full costs (Preview)", detail: "Adds tax, duty, conversion fees and returns, for two trade routes." },
] as const

/**
 * The choice between today's Studio and the Full costs preview (only rendered
 * while COST_MODEL_ENABLED is on). Both stay mounted once opened, so moving
 * between them never loses what was typed.
 */
export function StudioModes({ analysisKey, children }: { analysisKey: string; children: ReactNode }) {
  // Opening another analysis always lands on the Quick estimate, which shows it.
  const [choice, setChoice] = useState<{ mode: Mode; key: string }>({ mode: "quick", key: analysisKey })
  const mode = choice.key === analysisKey ? choice.mode : "quick"
  const [fullOpened, setFullOpened] = useState(false)

  return (
    <>
      <div className="border-b border-line bg-surface px-4 py-4 sm:px-6">
        <div className="mx-auto w-full max-w-screen-2xl">
          <ChoiceCards
            legend="How detailed should the estimate be?"
            hideLegend
            name="studio-mode"
            options={MODES}
            value={mode}
            onChange={(next) => {
              setChoice({ mode: next, key: analysisKey })
              if (next === "full") setFullOpened(true)
            }}
            columns="sm:grid-cols-2"
          />
        </div>
      </div>
      <div hidden={mode !== "quick"}>{children}</div>
      {fullOpened && (
        <div hidden={mode !== "full"}>
          <FullCosts />
        </div>
      )}
    </>
  )
}
