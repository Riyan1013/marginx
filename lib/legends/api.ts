/**
 * Clients for the Market Legends endpoints. Same-origin paths: Next.js
 * rewrites /api/v1/* to the FastAPI backend (see next.config.ts).
 *
 * The artwork request carries a category and a short description only.
 */

import type { ApiErrorItem } from "@/types/studio"
import type { CategoryKey } from "./categories"
import type { ForgeRequest, ForgeResponse } from "./types"

export const FORGE_ENDPOINT = "/api/v1/legends/forge"
export const ARTWORK_ENDPOINT = "/api/v1/legends/artwork"

export type ForgeOutcome =
  | { kind: "ok"; data: ForgeResponse }
  | { kind: "invalid"; messages: string[] }
  | { kind: "unreachable" }
  | { kind: "aborted" }

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

const FIELD_NAMES: Record<string, string> = {
  productName: "Product name",
  destination: "Destination",
  sourceCurrency: "Cost currency",
  targetCurrency: "Selling currency",
  productCost: "Product cost",
  otherFixedCosts: "Other fixed costs",
  shippingCost: "Shipping cost",
  sellingPrice: "Selling price",
  platformFeePercent: "Platform fee",
  paymentFeePercent: "Payment fee",
  exchangeRate: "Exchange rate",
}

/** "Selling price: Input should be greater than 0" from a FastAPI 422 item. */
function describe(item: ApiErrorItem): string {
  const field = [...(item.loc ?? [])].reverse().find((part) => typeof part === "string" && part in FIELD_NAMES)
  const message = (item.msg ?? "is not valid").replace(/^Value error, /, "")
  return field ? `${FIELD_NAMES[field as string]}: ${message}` : message
}

export async function forgeCard(request: ForgeRequest, signal?: AbortSignal): Promise<ForgeOutcome> {
  let response: Response
  try {
    response = await fetch(FORGE_ENDPOINT, {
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
      return { kind: "invalid", messages: detail.length ? detail.map(describe) : ["These figures can't be forged."] }
    }
    // The rewrite proxy answers 5xx when the backend is down.
    if (!response.ok) return { kind: "unreachable" }
    return { kind: "ok", data: (await response.json()) as ForgeResponse }
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "unreachable" }
  }
}

// ---------------------------------------------------------------- artwork

/** Backend codes, plus "offline" when the MarginX server itself can't be reached. */
export type ArtErrorCode =
  | "not_configured"
  | "rate_limited"
  | "daily_cap"
  /** This visitor's own daily allowance (10 pictures) is used; others can still draw. */
  | "visitor_daily_cap"
  | "timeout"
  | "unreachable"
  | "rejected"
  | "failed"
  | "offline"

export type ArtOutcome =
  | { kind: "ok"; image: Blob; promptVersion: string | null }
  | { kind: "error"; code: ArtErrorCode; retryAfter: number | null }
  | { kind: "aborted" }

const KNOWN_CODES = new Set<ArtErrorCode>([
  "not_configured",
  "rate_limited",
  "daily_cap",
  "visitor_daily_cap",
  "timeout",
  "unreachable",
  "rejected",
  "failed",
])

export async function requestArtwork(
  input: { category: CategoryKey; description: string },
  signal?: AbortSignal,
): Promise<ArtOutcome> {
  const description = input.description.trim()
  let response: Response
  try {
    response = await fetch(ARTWORK_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: input.category, ...(description ? { description } : {}) }),
      signal,
      cache: "no-store",
    })
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "error", code: "offline", retryAfter: null }
  }
  try {
    if (response.ok) {
      const image = await response.blob()
      if (!image.type.startsWith("image/")) return { kind: "error", code: "failed", retryAfter: null }
      return { kind: "ok", image, promptVersion: response.headers.get("x-artwork-prompt-version") }
    }
    const retry = Number(response.headers.get("retry-after"))
    const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null
    const type = response.headers.get("content-type") ?? ""
    if (!type.includes("application/json")) return { kind: "error", code: "offline", retryAfter }
    const body = (await response.json()) as { detail?: { code?: string } }
    const code = body.detail?.code as ArtErrorCode | undefined
    // A JSON error without our shape comes from the proxy or a 422: treat as a plain failure.
    return { kind: "error", code: code && KNOWN_CODES.has(code) ? code : "failed", retryAfter }
  } catch (error) {
    return isAbort(error) ? { kind: "aborted" } : { kind: "error", code: "offline", retryAfter: null }
  }
}

/** Friendly words for every artwork problem. The card always keeps its emblem. */
export function artProblem(
  code: ArtErrorCode,
  retryAfter: number | null,
  hasArt = false,
): { title: string; detail: string; canRetry: boolean } {
  const keeps = hasArt ? "Your card keeps its current picture" : "Your card shows its emblem for now"
  const wait = retryAfter && retryAfter < 120 ? `in about ${Math.max(5, Math.ceil(retryAfter / 5) * 5)} seconds` : "in a minute"
  switch (code) {
    case "rate_limited":
      return {
        title: "The artist needs a short breather",
        detail: `Artwork is limited to 4 pictures a minute. ${keeps}; try again ${wait}.`,
        canRetry: true,
      }
    case "daily_cap":
      return {
        title: "Today's artwork allowance is used up",
        detail: `MarginX draws up to 40 pictures a day on the free plan. ${hasArt ? "Your card keeps its current picture" : "Your card keeps its emblem"}, and new artwork is back tomorrow.`,
        canRetry: false,
      }
    case "visitor_daily_cap":
      return {
        title: "You've drawn today's pictures",
        detail: `Each visitor can draw up to 10 pictures a day. ${hasArt ? "Your card keeps its current picture" : "Your card keeps its emblem"}, and new artwork is back tomorrow.`,
        canRetry: false,
      }
    case "not_configured":
      return {
        title: "Artwork isn't switched on here",
        detail: "This server has no artwork service set up, so cards use their emblem. Everything else works as normal.",
        canRetry: false,
      }
    case "timeout":
      return {
        title: "The artwork took too long",
        detail: `The picture didn't arrive in time. ${keeps}; you can try again.`,
        canRetry: true,
      }
    case "offline":
      return {
        title: "Can't reach the MarginX server",
        detail: `The artwork couldn't be requested. ${keeps}; try again when the server is back.`,
        canRetry: true,
      }
    default:
      return {
        title: "No picture this time",
        detail: `The artwork service didn't deliver an image. ${keeps}; you can try again.`,
        canRetry: true,
      }
  }
}
