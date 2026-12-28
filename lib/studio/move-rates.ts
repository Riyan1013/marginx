/**
 * Taking a new Base exchange rate when Best or Worst has a rate of its own:
 * what those rates become if they move by the same percentage, and undo.
 *
 * Only inputs are rewritten here; every result still comes from the engine.
 * Nothing is applied until the user chooses.
 */

import type { ScenarioKey } from "@/types/studio"
import type { FieldErrors, StudioForm } from "./form"
import { readStoredNumber, storedText } from "./number-input"
import { type QuotePair, invertRateText, isMarketDirection } from "./quote"
import type { RateOrigin } from "./rates"

/** Stored-format rate text per scenario; "" inherits from Base. */
export type Rates = Record<ScenarioKey, string>

const OWN = ["best", "worst"] as const
/** At least this many significant digits, however few decimals the new rate has. */
const MIN_DIGITS = 4

export const ratesOf = (form: StudioForm): Rates => ({
  best: form.best.exchangeRate,
  base: form.base.exchangeRate,
  worst: form.worst.exchangeRate,
})

const isRate = (text: string) => (readStoredNumber(text) ?? 0) > 0

/**
 * `rate` moved by the same percentage as Base went from `from` to `to`, rounded
 * like the new rate itself (88 with 84 -> 92.83 gives 97.25). All are written
 * for `pair`; the sum is always done the way the market writes the pair, so both
 * ways of writing a rate give the same one.
 */
export function moveRate(rate: string, from: string, to: string, pair: QuotePair): string {
  if (!isMarketDirection(pair)) {
    const market: QuotePair = { base: pair.quoted, quoted: pair.base }
    return invertRateText(moveRate(invertRateText(rate), invertRateText(from), invertRateText(to), market))
  }
  const [own, before, after] = [rate, from, to].map((text) => readStoredNumber(text) ?? 0)
  if (own <= 0 || before <= 0 || after <= 0) return rate
  const moved = (own * after) / before
  const decimals = Math.min(12, Math.max((to.split(".")[1] ?? "").length, MIN_DIGITS - 1 - Math.floor(Math.log10(moved)), 0))
  // 12 digits first, so a half is not lost to binary rounding (1.005 -> 1.01).
  const rounded = Math.round(Number((moved * 10 ** decimals).toPrecision(12))) / 10 ** decimals
  return storedText(rounded, "rate")
}

export interface MoveOffer {
  from: Rates
  /** The rates if Best and Worst move too. */
  moved: Rates
  /** The scenarios with a rate of their own that would move. */
  scenarios: ("best" | "worst")[]
}

/** What to ask before Base takes the rate `to`; null when there is nothing to choose. */
export function moveOffer(form: StudioForm, to: string, pair: QuotePair, errors: FieldErrors = {}): MoveOffer | null {
  const from = ratesOf(form)
  if (errors["base.exchangeRate"] || !isRate(from.base) || readStoredNumber(from.base) === readStoredNumber(to)) return null
  const moved = { ...from, base: to }
  const scenarios = OWN.filter((key) => {
    if (errors[`${key}.exchangeRate`] || !isRate(from[key])) return false
    moved[key] = moveRate(from[key], from.base, to, pair)
    return moved[key] !== from[key]
  })
  return scenarios.length > 0 ? { from, moved, scenarios } : null
}

/** Puts rates in the form; everything else stays. No origin: "Rate date not recorded", as in older saves. */
export function withRates(form: StudioForm, rates: Rates, rateOrigin: RateOrigin | undefined): StudioForm {
  const next: StudioForm = {
    ...form,
    base: { ...form.base, exchangeRate: rates.base },
    best: { ...form.best, exchangeRate: rates.best },
    worst: { ...form.worst, exchangeRate: rates.worst },
    rateOrigin,
  }
  if (!rateOrigin) delete next.rateOrigin
  return next
}

// ---------------------------------------------------------------- undo

export interface RateChange {
  pair: QuotePair
  before: Rates
  after: Rates
  /** Where the earlier Base rate came from. */
  origin: RateOrigin | undefined
}

/** Rates written for `from`, as they read for `to`; null when it is not the same two currencies. */
function rewrite(rates: Rates, from: QuotePair, to: QuotePair): Rates | null {
  if (from.base === to.base && from.quoted === to.quoted) return rates
  if (from.base !== to.quoted || from.quoted !== to.base) return null
  return { best: invertRateText(rates.best), base: invertRateText(rates.base), worst: invertRateText(rates.worst) }
}

/**
 * The change as it reads now, or null once it can no longer be undone: a rate
 * was edited or cleared since, or the currencies changed. Writing the rate the
 * other way round and saving keep it.
 */
export function undoable(change: RateChange | null, form: StudioForm, pair: QuotePair | null): RateChange | null {
  if (!change || !pair) return null
  const before = rewrite(change.before, change.pair, pair)
  const after = rewrite(change.after, change.pair, pair)
  const now = ratesOf(form)
  if (!before || !after || now.base !== after.base || OWN.some((key) => now[key] !== after[key])) return null
  return { pair, before, after, origin: change.origin }
}
