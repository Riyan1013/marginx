/**
 * What the dashboard says about a product. It only reads the engine's own
 * results: it picks, counts and sorts them, and never works out a figure.
 */

import { formatMoney } from "../studio/format"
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
  if (standingOf(data) === "loses_best") return `${now}, but the best case loses money`
  if (!hasWorstCase(data)) return `${now}, no separate worst case`
  if (worst.status === "BREAK_EVEN") return `${now}, breaks even in the worst case`
  return base.status === "BREAK_EVEN" ? `${now}, profitable in the worst case` : "Profitable now and in the worst case"
}

/**
 * Scenarios that contradict their names, usually because one was left behind when Base changed.
 * Only pointed out: the figures stay as the user entered them. Differences too small to show do not count.
 */
export function oddityOf({ scenarios, targetCurrency }: StudioAnalysisResponse): string | null {
  const { best, base, worst } = scenarios
  const money = ({ netProfit }: { netProfit: number }) => formatMoney(netProfit, targetCurrency)
  const worstIsBetter = worst.netProfit > base.netProfit && money(worst) !== money(base)
  const bestIsWorse = best.netProfit < base.netProfit && money(best) !== money(base)
  if (!worstIsBetter && !bestIsWorse) return null
  const what =
    worstIsBetter && bestIsWorse
      ? "Worst case is better than Base, and best case is worse"
      : worstIsBetter
        ? "Worst case is better than Base"
        : "Best case is worse than Base"
  return `${what}. Check this product's scenarios.`
}

/** What a losing product would have to sell for, from the engine's own break-even price of the case that loses. */
export function breakEvenText(data: StudioAnalysisResponse): string | null {
  const standing = standingOf(data)
  if (standing !== "loses_now" && standing !== "loses_worst") return null
  const now = standing === "loses_now"
  const { sellingPrice } = data.scenarios[now ? "base" : "worst"].breakEven
  const it = now ? "It" : "The worst case"
  if (!sellingPrice.possible) return `${it} loses money at any price: fees take 100% or more.`
  return `${it} breaks even at a price of ${formatMoney(sellingPrice.price, data.targetCurrency)}.`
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
const RANK: Record<Standing | "odd" | Exclude<EngineResult["kind"], "ok">, number> = {
  loses_now: 0,
  loses_worst: 1,
  loses_best: 2,
  odd: 2,
  invalid: 3,
  breaks_even: 4,
  profitable: 5,
  unreachable: 6,
  loading: 7,
}

function groupOf({ result }: Product): keyof typeof RANK {
  if (result.kind !== "ok") return result.kind
  const standing = standingOf(result.data)
  return RANK[standing] > RANK.odd && oddityOf(result.data) ? "odd" : standing
}

/** Within a group the lowest margin comes first. A margin has no currency, so products compare fairly. */
function marginOf(product: Product): number {
  if (product.result.kind !== "ok") return 0
  const { base, worst } = product.result.data.scenarios
  return (groupOf(product) === "loses_worst" ? worst : base).profitMarginPercent
}

export function byAttention<T extends Product>(products: readonly T[]): T[] {
  return [...products].sort((a, b) => RANK[groupOf(a)] - RANK[groupOf(b)] || marginOf(a) - marginOf(b))
}

export type StatusFilter = "loses_now" | "loses_worst" | "always_profitable"
export type Filter = StatusFilter | "lowest_margin"

/**
 * "Lose money in worst case" includes products that lose money already, when their worst case does too.
 * "Profitable in every case" needs all three: breaking even is not enough.
 */
export function matches({ result }: Product, filter: StatusFilter): boolean {
  if (result.kind !== "ok") return false
  const { best, base, worst } = result.data.scenarios
  if (filter === "always_profitable") return [best, base, worst].every(({ status }) => status === "PROFITABLE")
  return (filter === "loses_now" ? base : worst).status === "LOSS"
}

export interface Summary<T extends Product> {
  calculated: number
  losesNow: number
  losesWorst: number
  /** The product with the lowest Base margin. */
  lowest: T | null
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
    invalid: count(({ result }) => result.kind === "invalid"),
    waiting: count(({ result }) => result.kind === "loading"),
    unanswered: count(({ result }) => result.kind === "unreachable"),
  }
}

/** The products a summary card stands for. Its figure and the filtered list both come from here, so they always agree. */
export function filtered<T extends Product>(products: readonly T[], filter: Filter): T[] {
  if (filter !== "lowest_margin") return products.filter((product) => matches(product, filter))
  const { lowest } = summarise(products)
  return lowest ? [lowest] : []
}

// ---------------------------------------------------------------- the band

/** The margins at the two ends of every band's track. One scale for all products, so they compare. */
export interface Scale {
  from: number
  to: number
}

/** Margins up to this far from zero are never extreme. */
const ORDINARY = 50
/** The shorter side of zero keeps at least this share of the longer one. */
const SHORT_SIDE = 0.25

const marginsOf = ({ worst, base, best }: StudioAnalysisResponse["scenarios"]) =>
  [worst, base, best].map((scenario) => scenario.profitMarginPercent)

/**
 * Fits the products' own margins, so the bands use the width there is. Up to a quarter of them can be
 * far beyond the rest without squashing it: their bands end at the edge and fade out there.
 */
export function scaleOf(products: readonly Product[]): Scale {
  const margins = products.flatMap(({ result }) => (result.kind === "ok" ? [marginsOf(result.data.scenarios)] : []))
  if (margins.length === 0) return { from: -ORDINARY, to: ORDINARY }
  const reaches = margins.map((three) => Math.max(...three.map(Math.abs))).sort((a, b) => a - b)
  const limit = Math.max(2 * reaches[Math.floor((reaches.length - 1) * 0.75)], ORDINARY)
  const all = margins.flat()
  const loss = Math.min(Math.max(...all.map((margin) => -margin), 0), limit)
  const profit = Math.min(Math.max(...all, 0), limit)
  // Everything at exactly zero: any scale will do.
  const longer = Math.max(loss, profit) || ORDINARY
  return { from: -Math.max(loss, longer * SHORT_SIDE), to: Math.max(profit, longer * SHORT_SIDE) }
}

/** Where a margin sits on the track, 0 to 100. Layout only; margins beyond an end sit on it. */
export function placeOf(margin: number, { from, to }: Scale): number {
  return Math.min(Math.max(((margin - from) / (to - from)) * 100, 0), 100)
}

export interface Band {
  from: number
  to: number
  base: number
  /** The band goes on beyond the end of the track. */
  cutLeft: boolean
  cutRight: boolean
  /** Base itself is beyond the end of the track. */
  beyond: "left" | "right" | null
}

/** From the lowest to the highest of the three margins, whatever they are called. */
export function bandOf({ scenarios }: StudioAnalysisResponse, scale: Scale): Band {
  const margins = marginsOf(scenarios)
  const low = Math.min(...margins)
  const high = Math.max(...margins)
  const base = scenarios.base.profitMarginPercent
  return {
    from: placeOf(low, scale),
    to: placeOf(high, scale),
    base: placeOf(base, scale),
    cutLeft: low < scale.from,
    cutRight: high > scale.to,
    beyond: base < scale.from ? "left" : base > scale.to ? "right" : null,
  }
}

// ---------------------------------------------------------------- the picture

/** The same scale with zero in the middle, so the zero line can run straight on through the list. */
export function evenScale({ from, to }: Scale): Scale {
  const reach = Math.max(-from, to)
  return { from: -reach, to: reach }
}

/** With no more products than this, each one gets a bar and its name. */
const MOST_NAMED = 6

/** Which products the picture names. With many, only the first few that need attention; the rest are dots. */
export function pictured<T extends Product>(products: readonly T[]): { named: T[]; dots: T[] } {
  const answered = products.filter(({ result }) => result.kind === "ok")
  if (answered.length <= MOST_NAMED) return { named: answered, dots: [] }
  const named = answered.filter((product) => RANK[groupOf(product)] < RANK.invalid).slice(0, MOST_NAMED - 1)
  return { named, dots: answered.filter((product) => !named.includes(product)) }
}

/** How high each dot is stacked, so that no two on one level are closer than `apart`. Every dot keeps its true place. */
export function levelsOf(places: readonly number[], apart: number): number[] {
  const last: number[] = []
  const levels = new Array<number>(places.length).fill(0)
  const order = places.map((_, index) => index).sort((a, b) => places[a] - places[b])
  for (const index of order) {
    const free = last.findIndex((place) => places[index] - place >= apart)
    const level = free === -1 ? last.length : free
    last[level] = places[index]
    levels[index] = level
  }
  return levels
}
