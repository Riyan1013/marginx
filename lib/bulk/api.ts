/** Client for POST /api/v1/cost-model/bulk: a file goes out in batches, one after another. */

import type { SellingMethod } from "../costmodel/types"
import type { Product } from "./read"
import type { BulkAnswer } from "./results"

export const BULK_ENDPOINT = "/api/v1/cost-model/bulk"
/** The most products the server takes at once (MAX_ROWS in backend/finance/fullcosts/bulk/schemas.py). */
export const BATCH_SIZE = 100
const GIVE_UP_AFTER_MS = 60_000

type BatchOutcome =
  | { kind: "ok"; rows: BulkAnswer[] }
  | { kind: "limited"; seconds: number }
  /** The route is switched off or not there yet (404). */
  | { kind: "off" }
  | { kind: "refused" }
  | { kind: "unreachable" }
  | { kind: "aborted" }

/** Only the row numbers and the figures leave the browser: no SKU and no product name. */
export function batchBody(method: SellingMethod, products: readonly Product[]): string {
  return JSON.stringify({
    sellingMethod: method,
    rows: products.map(({ row, request }) => {
      const values: Record<string, unknown> = { ...request }
      delete values.sellingMethod
      return { row, values }
    }),
  })
}

async function sendBatch(method: SellingMethod, products: readonly Product[], signal: AbortSignal): Promise<BatchOutcome> {
  try {
    const response = await fetch(BULK_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: batchBody(method, products),
      signal: AbortSignal.any([signal, AbortSignal.timeout(GIVE_UP_AFTER_MS)]),
      cache: "no-store",
    })
    if (response.ok) {
      const { rows } = (await response.json()) as { rows: BulkAnswer[] }
      // Every row must come back, in order; anything else is not an answer to this batch.
      const complete = Array.isArray(rows) && rows.length === products.length && rows.every((row, index) => row.row === products[index].row)
      return complete ? { kind: "ok", rows } : { kind: "unreachable" }
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"))
      return { kind: "limited", seconds: seconds > 0 ? Math.min(seconds, 120) : 30 }
    }
    if (response.status === 404) return { kind: "off" }
    return { kind: response.status === 413 || response.status === 422 ? "refused" : "unreachable" }
  } catch {
    return { kind: signal.aborted ? "aborted" : "unreachable" }
  }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener("abort", finish)
  })

export type RunEnd = "done" | "off" | "refused" | "unreachable" | "aborted"

/**
 * Calculates every product that has a request and no answer yet, so a run that
 * stopped half-way can go on. `answers` is filled in as batches come back.
 * After a rate limit it waits as long as the server says and carries on.
 */
export async function runBulk(
  method: SellingMethod,
  products: readonly Product[],
  answers: Map<number, BulkAnswer>,
  { signal, onProgress, onWait }: { signal: AbortSignal; onProgress: (answered: number) => void; onWait: (seconds: number) => void },
): Promise<RunEnd> {
  const left = products.filter((product) => product.request && !answers.has(product.row))
  for (let start = 0; start < left.length; ) {
    const batch = left.slice(start, start + BATCH_SIZE)
    const outcome = await sendBatch(method, batch, signal)
    if (outcome.kind === "limited") {
      onWait(outcome.seconds)
      await pause(outcome.seconds * 1000, signal)
      if (!signal.aborted) onProgress(answers.size) // the wait is over
    } else if (outcome.kind !== "ok") return outcome.kind
    else {
      for (const row of outcome.rows) answers.set(row.row, row)
      start += batch.length
      onProgress(answers.size)
    }
    if (signal.aborted) return "aborted"
  }
  return "done"
}
