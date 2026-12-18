/**
 * Client for POST /api/v1/studio/analysis. The path is same-origin: Next.js
 * rewrites /api/v1/* to the FastAPI backend (see next.config.ts), so no CORS.
 */

import type {
  ApiErrorItem,
  StudioAnalysisRequest,
  StudioAnalysisResponse,
  StudioSensitivityRequest,
  StudioSensitivityResponse,
} from "@/types/studio"
import { type FieldErrors, errorsFromApi } from "./form"

export const ANALYSIS_ENDPOINT = "/api/v1/studio/analysis"

export type AnalyseOutcome =
  | { kind: "ok"; data: StudioAnalysisResponse }
  | { kind: "invalid"; errors: FieldErrors; messages: string[] }
  | { kind: "unreachable" }
  | { kind: "aborted" }

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

export async function analyse(
  request: StudioAnalysisRequest,
  signal?: AbortSignal,
): Promise<AnalyseOutcome> {
  let response: Response
  try {
    response = await fetch(ANALYSIS_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
      cache: "no-store",
    })
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "unreachable" }
  }

  try {
    if (response.status === 422) {
      const body = (await response.json()) as { detail?: ApiErrorItem[] }
      const detail = Array.isArray(body.detail) ? body.detail : []
      return { kind: "invalid", ...errorsFromApi(detail) }
    }
    if (!response.ok) {
      // The rewrite proxy answers 5xx when the backend is down.
      return { kind: "unreachable" }
    }
    return { kind: "ok", data: (await response.json()) as StudioAnalysisResponse }
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "unreachable" }
  }
}

export const SENSITIVITY_ENDPOINT = "/api/v1/studio/sensitivity"

export type SensitivityOutcome =
  | { kind: "ok"; data: StudioSensitivityResponse }
  | { kind: "failed" }
  | { kind: "aborted" }

export async function fetchSensitivity(
  request: StudioSensitivityRequest,
  signal?: AbortSignal,
): Promise<SensitivityOutcome> {
  try {
    const response = await fetch(SENSITIVITY_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
      cache: "no-store",
    })
    if (!response.ok) return { kind: "failed" }
    return { kind: "ok", data: (await response.json()) as StudioSensitivityResponse }
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "failed" }
  }
}
