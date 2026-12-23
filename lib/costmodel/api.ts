/** Client for POST /api/v1/cost-model/evaluate (same-origin, see next.config.ts). */

import type { ApiErrorItem } from "@/types/studio"
import type { FieldKey, FullErrors } from "./form"
import type { FullCostsRequest, FullCostsResponse } from "./types"

export const FULL_COSTS_ENDPOINT = "/api/v1/cost-model/evaluate"

export type FullCostsOutcome =
  | { kind: "ok"; data: FullCostsResponse }
  | { kind: "invalid"; errors: FullErrors; messages: string[] }
  | { kind: "limited"; message: string; retryAfterSeconds: number }
  /** The backend's own switch is off (404). */
  | { kind: "off" }
  | { kind: "unreachable" }
  | { kind: "aborted" }

function friendly(item: ApiErrorItem): string {
  if (item.type === "missing") return "Required"
  return item.msg.replace(/^Value error, /, "").replace(/^Input should be /, "Must be ")
}

export async function evaluateFullCosts(request: FullCostsRequest, signal?: AbortSignal): Promise<FullCostsOutcome> {
  try {
    const response = await fetch(FULL_COSTS_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
      cache: "no-store",
    })
    if (response.ok) return { kind: "ok", data: (await response.json()) as FullCostsResponse }
    if (response.status === 404) return { kind: "off" }
    if (response.status === 422) {
      const body = (await response.json()) as { detail?: ApiErrorItem[] }
      const errors: FullErrors = {}
      const messages: string[] = []
      for (const item of Array.isArray(body.detail) ? body.detail : []) {
        const field = item.loc[1]
        if (typeof field === "string") errors[field as FieldKey] ??= friendly(item)
        else messages.push(friendly(item))
      }
      return { kind: "invalid", errors, messages }
    }
    if (response.status === 429) {
      const body = (await response.json().catch(() => null)) as { detail?: unknown } | null
      const seconds = Number(response.headers.get("retry-after"))
      return {
        kind: "limited",
        message: typeof body?.detail === "string" ? body.detail : "You are recalculating very fast. Results will update shortly.",
        retryAfterSeconds: seconds > 0 ? Math.min(seconds, 120) : 10,
      }
    }
    return { kind: "unreachable" }
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError"
    return { kind: aborted ? "aborted" : "unreachable" }
  }
}
