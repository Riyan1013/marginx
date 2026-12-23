"use client"

/**
 * Chooses what the Studio opens with:
 *   /studio                  → the demo analysis
 *   /studio?new=1            → a blank analysis
 *   /studio?analysis=<id>    → a saved analysis from this browser
 * Saved analyses live in localStorage, so that case waits for hydration.
 */

import { useSearchParams } from "next/navigation"
import { StudioModes } from "@/components/costmodel/studio-modes"
import { useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"
import { emptyForm } from "@/lib/studio/form"
import { ResultsSkeleton } from "./states"
import StudioDashboard from "./studio-dashboard"

export function StudioLoading() {
  return (
    <div className="mx-auto w-full max-w-screen-2xl p-4 sm:p-6">
      <span className="sr-only" role="status">
        Loading Scenario Studio…
      </span>
      <ResultsSkeleton />
    </div>
  )
}

export default function StudioEntry() {
  const params = useSearchParams()
  if (!COST_MODEL_ENABLED) return <QuickEstimate />
  // The Full costs preview: a choice above the unchanged Studio.
  return (
    <StudioModes analysisKey={params.toString()}>
      <QuickEstimate />
    </StudioModes>
  )
}

/** Today's Scenario Studio. */
function QuickEstimate() {
  const params = useSearchParams()
  const hydrated = useHydrated()
  const analyses = useSavedAnalyses()
  const analysisId = params.get("analysis")

  if (analysisId) {
    if (!hydrated) return <StudioLoading />
    const saved = analyses.find((item) => item.id === analysisId)
    if (saved) {
      return <StudioDashboard key={`saved:${saved.id}`} initialForm={saved.form} savedId={saved.id} />
    }
    return (
      <StudioDashboard
        key="missing"
        notice="That saved analysis is not in this browser (analyses are saved per device), so the demo is shown instead."
      />
    )
  }

  if (params.get("new") === "1") {
    return <StudioDashboard key="new" initialForm={emptyForm()} />
  }
  return <StudioDashboard key="demo" />
}
