/**
 * Saved analyses, kept in this browser's localStorage.
 *
 * Only the INPUTS are stored (the Studio form exactly as typed), never
 * results: opening a saved analysis always recalculates it with the engine,
 * so a saved figure can never go stale or be edited by hand.
 *
 * There is no account or server storage yet; the UI says "saved on this device".
 */

import { useSyncExternalStore } from "react"
import type { NumericField } from "@/types/studio"
import { type FieldValues, NUMERIC_FIELDS, type StudioForm, withRouteDefaults } from "@/lib/studio/form"
import { readOrigin } from "@/lib/studio/rates"

export interface SavedAnalysis {
  id: string
  name: string
  /** ISO 8601 timestamp of the last save. */
  savedAt: string
  form: StudioForm
}

interface StoreFile {
  version: 1
  analyses: SavedAnalysis[]
}

export const STORAGE_KEY = "marginx.savedAnalyses"
export const MAX_SAVED = 50
const EMPTY: readonly SavedAnalysis[] = Object.freeze([])

// ---------------------------------------------------------------- parsing

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readValues(value: unknown): FieldValues | null {
  if (!isRecord(value)) return null
  const out = {} as Record<NumericField, string>
  for (const field of NUMERIC_FIELDS) {
    const text = value[field]
    if (typeof text !== "string" || text.length > 40) return null
    out[field] = text
  }
  return out
}

function readForm(value: unknown): StudioForm | null {
  if (!isRecord(value)) return null
  const { productName, sourceCurrency, targetCurrency } = value
  if (typeof productName !== "string" || typeof sourceCurrency !== "string" || typeof targetCurrency !== "string") {
    return null
  }
  const base = readValues(value.base)
  const best = readValues(value.best)
  const worst = readValues(value.worst)
  if (!base || !best || !worst) return null
  const optionalText = (text: unknown, max: number) => (typeof text === "string" ? text.slice(0, max) : undefined)
  const quote = value.exchangeRateQuote
  const rateOrigin = readOrigin(value.rateOrigin) // older saves have none: "Rate date not recorded"
  // Markets and the quote were added later: older saves get the defaults that keep their meaning.
  return withRouteDefaults({
    productName: productName.slice(0, 120),
    sourceMarket: optionalText(value.sourceMarket, 2),
    targetMarket: optionalText(value.targetMarket, 2),
    sourceCurrency: sourceCurrency.slice(0, 3),
    targetCurrency: targetCurrency.slice(0, 3),
    exchangeRateQuote: quote === "source_per_target" || quote === "target_per_source" ? quote : undefined,
    base,
    best,
    worst,
    ...(rateOrigin ? { rateOrigin } : {}),
  })
}

function readAnalysis(value: unknown): SavedAnalysis | null {
  if (!isRecord(value)) return null
  const { id, name, savedAt } = value
  if (typeof id !== "string" || typeof name !== "string" || typeof savedAt !== "string") return null
  if (Number.isNaN(Date.parse(savedAt))) return null
  const form = readForm(value.form)
  return form ? { id, name: name.slice(0, 120), savedAt, form } : null
}

/** Parse the stored JSON; anything malformed is skipped rather than trusted. */
export function parseStore(raw: string | null): readonly SavedAnalysis[] {
  if (!raw) return EMPTY
  try {
    const data: unknown = JSON.parse(raw)
    if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.analyses)) return EMPTY
    const analyses = data.analyses.map(readAnalysis).filter((item): item is SavedAnalysis => item !== null)
    return analyses.length > 0 ? analyses : EMPTY
  } catch {
    return EMPTY
  }
}

// ---------------------------------------------------------------- storage access

const listeners = new Set<() => void>()
let cachedRaw: string | null | undefined
let cachedList: readonly SavedAnalysis[] = EMPTY

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null // storage disabled (e.g. strict privacy mode)
  }
}

function getSnapshot(): readonly SavedAnalysis[] {
  const raw = readRaw()
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedList = parseStore(raw)
  }
  return cachedList
}

function getServerSnapshot(): readonly SavedAnalysis[] {
  return EMPTY
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener()
  }
  window.addEventListener("storage", onStorage) // changes from other tabs
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

function write(analyses: readonly SavedAnalysis[]): boolean {
  const file: StoreFile = { version: 1, analyses: [...analyses] }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(file))
  } catch {
    return false
  }
  listeners.forEach((listener) => listener())
  return true
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// ---------------------------------------------------------------- public API

/** Create (no id, or an id that no longer exists) or update a saved analysis. Returns its id, or null if storage failed. */
export function saveAnalysis(input: { id?: string | null; name: string; form: StudioForm }): string | null {
  const current = getSnapshot()
  const existing = input.id ? current.find((item) => item.id === input.id) : undefined
  const entry: SavedAnalysis = {
    id: existing?.id ?? newId(),
    name: input.name.trim().slice(0, 120) || "Untitled analysis",
    savedAt: new Date().toISOString(),
    form: input.form,
  }
  // Most recently saved first.
  const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, MAX_SAVED)
  return write(next) ? entry.id : null
}

export function deleteAnalysis(id: string): boolean {
  return write(getSnapshot().filter((item) => item.id !== id))
}

/** All saved analyses, newest first. Empty during server rendering and the first hydration pass. */
export function useSavedAnalyses(): readonly SavedAnalysis[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

const noopSubscribe = () => () => {}

/** False while server rendering / hydrating, true afterwards: gate UI that depends on localStorage. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
}
