/**
 * Recalculates a list of analyses with the engine (one POST /studio/analysis
 * each) so lists show live engine figures, never stored numbers.
 */

import { useEffect, useState } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import { analyse } from "@/lib/studio/api"
import { type StudioForm, buildRequest } from "@/lib/studio/form"
import type { StudioAnalysisResponse } from "@/types/studio"

export type EngineResult =
  | { kind: "loading" }
  | { kind: "ok"; data: StudioAnalysisResponse }
  | { kind: "invalid" }
  | { kind: "unreachable" }

export interface AnalysisInput {
  key: string
  form: StudioForm
}

const LOADING: EngineResult = { kind: "loading" }

export function useEngineResults(items: readonly AnalysisInput[]): Record<string, EngineResult> {
  const { report } = useEngineStatus()
  const signature = JSON.stringify(items)
  const [state, setState] = useState<{ signature: string; results: Record<string, EngineResult> }>({
    signature: "",
    results: {},
  })

  useEffect(() => {
    const controller = new AbortController()
    const parsed = JSON.parse(signature) as AnalysisInput[]
    Promise.all(
      parsed.map(async ({ key, form }): Promise<[string, EngineResult]> => {
        const built = buildRequest(form)
        if (built.kind !== "ok") return [key, { kind: "invalid" }]
        const outcome = await analyse(built.request, controller.signal)
        if (outcome.kind === "ok") return [key, { kind: "ok", data: outcome.data }]
        if (outcome.kind === "invalid") return [key, { kind: "invalid" }]
        return [key, { kind: "unreachable" }]
      }),
    ).then((entries) => {
      if (controller.signal.aborted) return
      const results = Object.fromEntries(entries)
      if (entries.some(([, result]) => result.kind === "ok")) report(true)
      else if (entries.some(([, result]) => result.kind === "unreachable")) report(false)
      setState({ signature, results })
    })
    return () => controller.abort()
  }, [signature, report])

  if (state.signature !== signature) {
    return Object.fromEntries(items.map(({ key }) => [key, LOADING]))
  }
  return state.results
}
