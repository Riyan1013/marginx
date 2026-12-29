/** Client for POST /api/v1/fee-presets/etsy and /etsy/offsite-ad (same-origin, see next.config.ts). */

import type { EtsyFeesRequest, EtsyFeesResponse, OffsiteAdRequest, OffsiteAdResponse } from "./etsy"

const FEES_ENDPOINT = "/api/v1/fee-presets/etsy"
const OFFSITE_AD_ENDPOINT = "/api/v1/fee-presets/etsy/offsite-ad"
const GIVE_UP_AFTER_MS = 20_000

export type EtsyOutcome<T> = { kind: "ok"; data: T } | { kind: "failed" } | { kind: "aborted" }

async function post<T>(url: string, body: unknown, signal: AbortSignal): Promise<EtsyOutcome<T>> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(GIVE_UP_AFTER_MS)]),
      cache: "no-store",
    })
    return response.ok ? { kind: "ok", data: (await response.json()) as T } : { kind: "failed" }
  } catch {
    return { kind: signal.aborted ? "aborted" : "failed" }
  }
}

export const loadEtsyFees = (request: EtsyFeesRequest, signal: AbortSignal) => post<EtsyFeesResponse>(FEES_ENDPOINT, request, signal)
export const loadOffsiteAd = (request: OffsiteAdRequest, signal: AbortSignal) => post<OffsiteAdResponse>(OFFSITE_AD_ENDPOINT, request, signal)
