"use client"

/**
 * The latest reference rate of a pair, from GET /api/v1/rates/latest. Loaded
 * once per pair and shared by every screen, so a typed rate can be checked
 * against it. It is never put in a form unless the user asks for it.
 */

import { useEffect, useSyncExternalStore } from "react"
import type { LatestRate } from "@/types/rates"
import type { QuotePair } from "./quote"
import { readLatestRate } from "./rates"

export const LATEST_RATE_ENDPOINT = "/api/v1/rates/latest"
const RELOAD_AFTER_MS = 30 * 60_000
const GIVE_UP_AFTER_MS = 20_000

export type RateState = { kind: "loading" } | { kind: "ready"; latest: LatestRate } | { kind: "unavailable" }

const LOADING: RateState = { kind: "loading" }
const states = new Map<string, { state: RateState; at: number }>()
const running = new Map<string, Promise<LatestRate | null>>()
const listeners = new Set<() => void>()

const keyOf = (pair: QuotePair) => `${pair.base}/${pair.quoted}`

async function request(pair: QuotePair): Promise<LatestRate | null> {
  try {
    const query = new URLSearchParams({ base: pair.base, quote: pair.quoted })
    const response = await fetch(`${LATEST_RATE_ENDPOINT}?${query}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(GIVE_UP_AFTER_MS),
    })
    return response.ok ? readLatestRate(await response.json(), pair) : null
  } catch {
    return null // offline, too slow, or not JSON
  }
}

/** Asks the backend now (it caches). Null when there is no usable rate. */
export function loadLatestRate(pair: QuotePair): Promise<LatestRate | null> {
  const key = keyOf(pair)
  const already = running.get(key)
  if (already) return already
  const promise = request(pair).then((latest) => {
    running.delete(key)
    states.set(key, { state: latest ? { kind: "ready", latest } : { kind: "unavailable" }, at: Date.now() })
    listeners.forEach((listener) => listener())
    return latest
  })
  running.set(key, promise)
  return promise
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What is known about the pair's latest rate; null when there is no pair to ask about. */
export function useLatestRate(pair: QuotePair | null): RateState | null {
  const base = pair?.base
  const quoted = pair?.quoted
  const key = base && quoted ? keyOf({ base, quoted }) : null

  useEffect(() => {
    if (!base || !quoted) return
    const known = states.get(keyOf({ base, quoted }))
    if (known?.state.kind === "ready" && Date.now() - known.at < RELOAD_AFTER_MS) return
    void loadLatestRate({ base, quoted })
  }, [base, quoted])

  return useSyncExternalStore(
    subscribe,
    () => (key ? (states.get(key)?.state ?? LOADING) : null),
    () => (key ? LOADING : null),
  )
}
