/**
 * Client for the AI Analyst (backend/finance/analyst).
 *
 * The backend reruns the engine itself, gives the AI provider (Gemini, with
 * Groq as fallback) a list of engine facts by id, and returns text segments in
 * which every number is a fact filled in by the server. The AI never produces
 * a figure; the UI renders segments as-is.
 */

import { useEffect, useState } from "react"
import type { StudioAnalysisRequest } from "@/types/studio"

export const ANALYST_STATUS_ENDPOINT = "/api/v1/analyst/status"
export const ANALYST_EXPLAIN_ENDPOINT = "/api/v1/analyst/explain"

export type Segment = { type: "text"; text: string } | { type: "fact"; id: string; display: string; label: string }

export interface ExplainSection {
  title: string
  body: Segment[]
}

export interface ExplainResponse {
  headline: Segment[]
  sections: ExplainSection[]
  /** Provider that wrote the answer, e.g. "Google Gemini" or "Groq". */
  provider: string
  model: string
  factCount: number
  /** 2 when the first answer failed the grounding check and was corrected. */
  attempts: number
  /** True when the primary provider could not answer and the fallback did. */
  fallbackUsed: boolean
}

export type ExplainOutcome =
  | { kind: "ok"; data: ExplainResponse }
  /** No API key configured on the server. */
  | { kind: "unavailable"; message: string }
  /** The AI's answer failed the grounding check (a number not from the engine), or every provider failed. */
  | { kind: "failed"; message: string }
  | { kind: "invalid"; message: string }
  /** A rate limit was reached (HTTP 429); the message says when to try again. */
  | { kind: "limited"; message: string }
  | { kind: "unreachable" }
  | { kind: "aborted" }

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

function detailMessage(body: unknown, fallback: string): string {
  if (typeof body === "object" && body !== null && "detail" in body) {
    const detail = (body as { detail: unknown }).detail
    if (typeof detail === "string") return detail
    if (Array.isArray(detail) && detail.length > 0 && typeof detail[0]?.msg === "string") return detail[0].msg
  }
  return fallback
}

export async function explainAnalysis(
  analysis: StudioAnalysisRequest,
  question: string | null,
  signal?: AbortSignal,
): Promise<ExplainOutcome> {
  let response: Response
  try {
    response = await fetch(ANALYST_EXPLAIN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(question ? { analysis, question } : { analysis }),
      signal,
      cache: "no-store",
    })
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "unreachable" }
  }
  try {
    const body: unknown = await response.json().catch(() => null)
    if (response.ok) return { kind: "ok", data: body as ExplainResponse }
    if (response.status === 503) {
      return { kind: "unavailable", message: detailMessage(body, "The AI Analyst is not configured on this server.") }
    }
    if (response.status === 422) return { kind: "invalid", message: detailMessage(body, "The analysis inputs are not valid.") }
    if (response.status === 502) return { kind: "failed", message: detailMessage(body, "The AI Analyst could not answer.") }
    if (response.status === 429) {
      return { kind: "limited", message: detailMessage(body, "The AI Analyst limit is reached. Please try again later.") }
    }
    return { kind: "unreachable" }
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "unreachable" }
  }
}

export type AnalystStatus =
  | { kind: "loading" }
  | { kind: "ok"; available: boolean; provider: string | null; model: string | null; fallback: string | null }
  | { kind: "error" }

/** Whether the server has an AI provider key configured (no AI request is made). */
export function useAnalystStatus(): AnalystStatus {
  const [status, setStatus] = useState<AnalystStatus>({ kind: "loading" })
  useEffect(() => {
    const controller = new AbortController()
    fetch(ANALYST_STATUS_ENDPOINT, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as Record<string, unknown>
        const text = (value: unknown) => (typeof value === "string" ? value : null)
        setStatus({
          kind: "ok",
          available: body.available === true,
          provider: text(body.provider),
          model: text(body.model),
          fallback: text(body.fallback),
        })
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus({ kind: "error" })
      })
    return () => controller.abort()
  }, [])
  return status
}
