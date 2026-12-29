/**
 * What the dashboard says about a product. It only reads the engine's own
 * results: it picks, counts and sorts them, and never works out a figure.
 */

import { type RateOrigin, MAX_AGE_DAYS, daysBetween, longDate } from "../studio/rates"
import type { ScenarioStatus, StudioAnalysisResponse } from "../../types/studio"
import type { EngineResult } from "../analyses/use-engine-results"

export type Standing =
  /** Base loses money. */
  | "loses_now"
  /** Base does not, the worst case does. */
  | "loses_worst"
  /** Only the best case does, so it is probably mistyped. */
  | "loses_best"
  | "breaks_even"
  | "profitable"

export function standingOf({ scenarios }: StudioAnalysisResponse): Standing {
  if (scenarios.base.status === "LOSS") return "loses_now"
  if (scenarios.worst.status === "LOSS") return "loses_worst"
  if (scenarios.best.status === "LOSS") return "loses_best"
  return scenarios.base.status === "BREAK_EVEN" ? "breaks_even" : "profitable"
}

/** A worst case left empty, or typed the same as Base, is calculated with the Base inputs and says nothing of its own. */
export const hasWorstCase = ({ scenarios }: StudioAnalysisResponse) => scenarios.worst.changedFields.length > 0

/** Base and worst case in one line: a product is never just "profitable" when its worst case is not. */
export function verdictOf(data: StudioAnalysisResponse): string {
  const { base, worst } = data.scenarios
  if (base.status === "LOSS") return "Loses money now"
  const now = base.status === "BREAK_EVEN" ? "Breaks even now" : "Profitable now"
  if (worst.status === "LOSS") return `${now}, loses money in the worst case`
  if (standingOf(data) === "loses_best") return `${now}, but the best case loses money: check its inputs`
  if (!hasWorstCase(data)) return `${now}, no separate worst case`
  if (worst.status === "BREAK_EVEN") return `${now}, breaks even in the worst case`
  return base.status === "BREAK_EVEN" ? `${now}, profitable in the worst case` : "Profitable now and in the worst case"
}

/** A figure so small that it is rounded to zero still says which side of zero it is on. */
export function sidedText(text: string, status: ScenarioStatus): string {
  if (status === "BREAK_EVEN" || /[1-9]/.test(text)) return text
  return status === "LOSS" ? "Just below 0" : "Just above 0"
}

/** When the exchange rate is from, for a product's small print. */
export function rateDateText(origin: RateOrigin | undefined, today: string): string {
  if (origin?.kind === "example") return "Example rate, not a current one"
  if (!origin || origin.date === "") return "Rate date not recorded"
  const age = daysBetween(origin.date, today)
  const old = age !== null && age > MAX_AGE_DAYS ? `, ${age} days old` : ""
  return `${origin.kind === "reference" ? "Rate from" : "Rate typed on"} ${longDate(origin.date)}${old}`
}

// ---------------------------------------------------------------- the list

export interface Product {
  key: string
  result: EngineResult
}

/** Those needing attention first; the ones without figures last, as nothing is known about them yet. */
const RANK: Record<Standing | Exclude<EngineResult["kind"], "ok">, number> = {
  loses_now: 0,
  loses_worst: 1,
  loses_best: 2,
  invalid: 3,
  breaks_even: 4,
  profitable: 5,
  unreachable: 6,
  loading: 7,
}

const groupOf = ({ result }: Product) => (result.kind === "ok" ? standingOf(result.data) : result.kind)

/** Within a group the lowest margin comes first. A margin has no currency, so products compare fairly. */
function marginOf(product: Product): number {
  if (product.result.kind !== "ok") return 0
  const { base, worst } = product.result.data.scenarios
  return (groupOf(product) === "loses_worst" ? worst : base).profitMarginPercent
}

export function byAttention<T extends Product>(products: readonly T[]): T[] {
  return [...products].sort((a, b) => RANK[groupOf(a)] - RANK[groupOf(b)] || marginOf(a) - marginOf(b))
}

export type Filter = "loses_now" | "loses_worst"

/** "Lose money in worst case" includes products that lose money already: their worst case does too. */
export function matches({ result }: Product, filter: Filter): boolean {
  if (result.kind !== "ok") return false
  const { base, worst } = result.data.scenarios
  return (filter === "loses_now" ? base : worst).status === "LOSS"
}

export interface Summary<T extends Product> {
  calculated: number
  losesNow: number
  losesWorst: number
  /** The product with the lowest Base margin. */
  lowest: T | null
  /** Calculated, but without a worst case of its own. */
  noWorstCase: number
  /** The inputs need fixing. */
  invalid: number
  /** No answer yet: still calculating, or the engine did not answer. */
  waiting: number
  unanswered: number
}

export function summarise<T extends Product>(products: readonly T[]): Summary<T> {
  const count = (test: (product: T) => boolean) => products.filter(test).length
  let lowest: { product: T; margin: number } | null = null
  for (const product of products) {
    if (product.result.kind !== "ok") continue
    const margin = product.result.data.scenarios.base.profitMarginPercent
    if (!lowest || margin < lowest.margin) lowest = { product, margin }
  }
  return {
    calculated: count(({ result }) => result.kind === "ok"),
    losesNow: count((product) => matches(product, "loses_now")),
    losesWorst: count((product) => matches(product, "loses_worst")),
    lowest: lowest?.product ?? null,
    noWorstCase: count(({ result }) => result.kind === "ok" && !hasWorstCase(result.data)),
    invalid: count(({ result }) => result.kind === "invalid"),
    waiting: count(({ result }) => result.kind === "loading"),
    unanswered: count(({ result }) => result.kind === "unreachable"),
  }
}

// ---------------------------------------------------------------- the band

/** The margins at the two ends of every band's track. One scale for all products, so they compare. */
export const TRACK = { from: -60, to: 90 }

/** Where a margin sits on the track, 0 to 100. Layout only; margins beyond an end sit on it. */
export function placeOf(margin: number): number {
  const place = ((margin - TRACK.from) / (TRACK.to - TRACK.from)) * 100
  return Math.min(Math.max(place, 0), 100)
}

export const ZERO = placeOf(0)

export interface Band {
  from: number
  to: number
  base: number
  /** The band goes on beyond the end of the track. */
  cutLeft: boolean
  cutRight: boolean
}

/** From the lowest to the highest of the three margins, whatever they are called. */
export function bandOf({ scenarios }: StudioAnalysisResponse): Band {
  const margins = [scenarios.worst, scenarios.base, scenarios.best].map((scenario) => scenario.profitMarginPercent)
  const low = Math.min(...margins)
  const high = Math.max(...margins)
  return {
    from: placeOf(low),
    to: placeOf(high),
    base: placeOf(scenarios.base.profitMarginPercent),
    cutLeft: low < TRACK.from,
    cutRight: high > TRACK.to,
  }
}
