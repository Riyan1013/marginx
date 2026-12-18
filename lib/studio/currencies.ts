"use client"

/**
 * The currencies the engine accepts, from GET /api/v1/studio/currencies.
 * Fetched once per page load and shared. While unknown (loading, or the engine
 * is unreachable) the value is null: the UI then offers every market currency
 * and the backend still rejects an unsupported one with a 422.
 */

import { useSyncExternalStore } from "react"
import type { CurrenciesResponse, SupportedCurrency } from "@/types/studio"

export const CURRENCIES_ENDPOINT = "/api/v1/studio/currencies"

export interface CurrencySupport {
  codes: ReadonlySet<string>
  byCode: ReadonlyMap<string, SupportedCurrency>
}

let current: CurrencySupport | null = null
let requested = false
const listeners = new Set<() => void>()

function load(): void {
  if (requested) return
  requested = true
  fetch(CURRENCIES_ENDPOINT, { cache: "no-store" })
    .then((response) => (response.ok ? (response.json() as Promise<CurrenciesResponse>) : null))
    .then((data) => {
      if (!data || !Array.isArray(data.currencies)) throw new Error("unexpected response")
      current = {
        codes: new Set(data.currencies.map((currency) => currency.code)),
        byCode: new Map(data.currencies.map((currency) => [currency.code, currency])),
      }
      listeners.forEach((listener) => listener())
    })
    .catch(() => {
      requested = false // try again on the next subscriber (e.g. after the engine comes back)
    })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  load()
  return () => listeners.delete(listener)
}

/** Supported currencies, or null while unknown. */
export function useCurrencySupport(): CurrencySupport | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  )
}
