/**
 * Etsy's fees in the Full costs form.
 *
 * MarginX is not connected with or endorsed by Etsy. The fees, their sources
 * and every conversion come from the backend (backend/finance/fullcosts/feepresets); this
 * file only decides which box shows Etsy's figure and which shows the user's.
 *
 * A box the user typed in is theirs ("own") until they press its reset or
 * choose Etsy again. The other boxes are blank in the form itself and are
 * filled by `withEtsyFees` on the way to the screen and the calculation, so an
 * answer that arrives late can never replace something typed meanwhile.
 */

import { type FieldState, type NumberStyle, type TypedText, fieldState, readStoredNumber, storedText } from "../studio/number-input"
import {
  type BuildFull,
  type FeeBase,
  type FormChange,
  type FullForm,
  type NumericKey,
  type ResolvedFull,
  type TypedFields,
  inputKind,
  isIndia,
  switchMethod,
} from "./form"
import type { FullCostsRequest, SellingMethod } from "./types"

/** The four boxes Etsy's fees fill in. The conversion fee and the return rate are never among them. */
export const FEE_KEYS = ["marketplaceFeePercent", "marketplaceFeePerOrder", "paymentFeePercent", "paymentFeePerOrder"] as const
export type FeeKey = (typeof FEE_KEYS)[number]
export const isFeeKey = (key: string): key is FeeKey => (FEE_KEYS as readonly string[]).includes(key)

export type OffsiteAds = "none" | "15" | "12"

export interface EtsyFeesRequest {
  sellingMethod: SellingMethod
  offsiteAds: OffsiteAds
  taxOnFeesPercent?: string
  exchangeRate?: string
  unitsPerOrder?: number
  price?: string
}

export interface EtsyFeesResponse {
  sellingMethod: SellingMethod
  country: "IN" | "GB"
  /** value null: it cannot be worked out, and `detail` says why. */
  fees: Record<FeeKey, { value: string | null; detail: string }>
  feeBase: FeeBase
  rateUnavailable: boolean
  warnings: string[]
  checkedOn: string
  checkIsOld: boolean
  sources: { title: string; url: string; pageDate: string | null }[]
}

export interface OffsiteAdRequest {
  costs: FullCostsRequest
  offsiteAds: OffsiteAds
  taxOnFeesPercent?: string
}

export interface OffsiteAdResponse {
  adPercent: string
  sellingCurrency: string
  /** Only when no Offsite Ads fee is chosen: the same sale, had it come from an ad. */
  profit: string | null
  status: "PROFITABLE" | "BREAK_EVEN" | "LOSS" | null
  notes: string[]
}

export interface Marketplace {
  name: "other" | "etsy"
  ads: OffsiteAds
  /** Tax on Etsy's fees, as typed. Blank: a tax ID is on file, so none. */
  tax?: TypedText
  own: readonly FeeKey[]
  answer: EtsyFeesResponse | null
  /** The request `answer` belongs to; also set when that request failed. */
  answeredFor: string | null
  failed: boolean
  /** What percentage fees were charged on before Etsy was chosen. Leaving Etsy brings it back. */
  baseBefore: FeeBase
}

export const OTHER: Marketplace = { name: "other", ads: "none", own: [], answer: null, answeredFor: null, failed: false, baseBefore: "price_with_tax" }

const countryOf = (method: SellingMethod) => (isIndia(method) ? "IN" : "GB")

/** Etsy's answer, if it is for the country on the screen. */
export function currentAnswer(form: FullForm, market: Marketplace): EtsyFeesResponse | null {
  const { answer } = market
  return market.name === "etsy" && answer && form.method && answer.country === countryOf(form.method) ? answer : null
}

/** The form with Etsy's figure in every fee box the user did not type in. */
export function withEtsyFees(form: FullForm, market: Marketplace): FullForm {
  const answer = currentAnswer(form, market)
  if (!answer) return form
  const text = { ...form.text }
  for (const key of FEE_KEYS) {
    if (market.own.includes(key)) continue
    const { value } = answer.fees[key]
    text[key] = value === null ? "" : storedText(Number(value), inputKind(key))
  }
  return { ...form, text }
}

/** Etsy's figure for a box that now holds something else; null when they agree or Etsy's is not known. */
export function changedFrom(key: FeeKey, form: FullForm, market: Marketplace, values: Record<NumericKey, string>): number | null {
  const value = currentAnswer(form, market)?.fees[key].value ?? null
  if (value === null || !market.own.includes(key)) return null
  return readStoredNumber(values[key]) === Number(value) ? null : Number(value)
}

// ---------------------------------------------------------------- asking for the fees

export function taxState(market: Marketplace, style: NumberStyle): FieldState {
  const state = fieldState("", market.tax, "percent", style)
  const value = readStoredNumber(state.stored)
  return state.error === null && value !== null && (value < 0 || value > 100) ? { ...state, error: "Enter a percentage from 0 to 100" } : state
}

const plain = (text: string) => text.trim().replace(/,/g, "")

/** What the fees depend on. Null: not Etsy, or the tax rate is not a percentage yet. */
export function etsyRequest(form: FullForm, resolved: ResolvedFull, market: Marketplace, style: NumberStyle): EtsyFeesRequest | null {
  if (market.name !== "etsy" || !form.method) return null
  const tax = taxState(market, style)
  if (tax.error) return null
  const request: EtsyFeesRequest = { sellingMethod: form.method, offsiteAds: market.ads }
  if (tax.stored !== "") request.taxOnFeesPercent = plain(tax.stored)
  /** A usable number, or null: a wrong one is marked in its own field. */
  const number = (key: NumericKey, low: number, high: number) => {
    const value = resolved.inputErrors[key] ? null : readStoredNumber(resolved.values[key])
    return value !== null && value >= low && value <= high ? plain(resolved.values[key]) : null
  }
  const rate = isIndia(form.method) ? number("exchangeRate", 0.000001, 10_000_000) : null
  if (rate !== null) request.exchangeRate = rate
  const units = number("unitsPerOrder", 1, 1_000_000)
  if (units !== null && /^\d+$/.test(units)) request.unitsPerOrder = Number(units)
  const price = market.ads === "none" ? null : number("price", 0.000001, 1_000_000_000_000) // only the cap needs it
  if (price !== null) request.price = price
  return request
}

/** The calculation, stopped while an Etsy fee is still unknown: a blank box must not count as 0 unnoticed. */
export function buildWithEtsy(built: BuildFull, form: FullForm, resolved: ResolvedFull, market: Marketplace, style: NumberStyle): BuildFull {
  if (market.name !== "etsy" || (built.kind !== "ok" && built.kind !== "missing")) return built
  if (taxState(market, style).error) return { kind: "invalid", errors: {}, missing: [] }
  const answer = currentAnswer(form, market)
  const known = built.kind === "missing" ? built.missing : []
  const unknown = FEE_KEYS.filter(
    (key) =>
      !known.includes(key) &&
      resolved.values[key].trim() === "" &&
      // Blank on purpose: only when the user cleared a figure of Etsy's, which the form marks.
      ((answer?.fees[key].value ?? null) === null || !market.own.includes(key)) &&
      !(key === "paymentFeePerOrder" && known.includes("exchangeRate")), // the rate fills it in
  )
  return unknown.length > 0 ? { kind: "missing", missing: [...known, ...unknown] } : built
}

/** Asks what an Offsite Ad does to this result. Null when the ad fee is not in the marketplace fee box. */
export function offsiteAdRequest(built: BuildFull, market: Marketplace, style: NumberStyle): OffsiteAdRequest | null {
  if (market.name !== "etsy" || built.kind !== "ok") return null
  if (market.ads !== "none" && market.own.includes("marketplaceFeePercent")) return null
  const tax = plain(taxState(market, style).stored)
  return { costs: built.request, offsiteAds: market.ads, ...(tax === "" ? {} : { taxOnFeesPercent: tax }) }
}

// ---------------------------------------------------------------- choosing, undoing, resetting

/** What the fee boxes held before a choice of marketplace. */
export interface Undo {
  text: Record<FeeKey, string>
  typed: TypedFields
  feeBase: FeeBase
  market: Marketplace
}

export interface MarketChange {
  form: FullForm
  typed: TypedFields
  market: Marketplace
}

const pick = <T,>(from: Partial<Record<NumericKey, T>>) =>
  Object.fromEntries(FEE_KEYS.filter((key) => from[key] !== undefined).map((key) => [key, from[key]])) as Partial<Record<FeeKey, T>>

function blankFees(form: FullForm, typed: TypedFields, keys: readonly FeeKey[]): Pick<MarketChange, "form" | "typed"> {
  const text = { ...form.text }
  const nextTyped = { ...typed }
  for (const key of keys) {
    text[key] = ""
    delete nextTyped[key]
  }
  return { form: { ...form, text }, typed: nextTyped }
}

/**
 * Etsy: its fees replace whatever is in the four boxes, and its percentages are
 * on the price with VAT. Other: Etsy's figures leave, typed ones stay, and the
 * fee base is again what it was before Etsy.
 */
export function chooseMarketplace(
  form: FullForm, typed: TypedFields, resolved: Pick<ResolvedFull, "values" | "inputErrors">, market: Marketplace, name: Marketplace["name"],
): MarketChange & { undo: Undo } {
  const undo: Undo = { text: pick(form.text) as Record<FeeKey, string>, typed: {}, feeBase: form.feeBase, market }
  for (const key of FEE_KEYS) {
    // Kept as the number it was read as: "1,125" would mean something else in the other number format.
    if (typed[key] && !resolved.inputErrors[key]) undo.text[key] = resolved.values[key]
    else if (typed[key]) undo.typed[key] = typed[key]
  }
  if (name === "other") {
    const feeBase = form.feeBase === "price_with_tax" ? market.baseBefore : form.feeBase
    return { form: { ...form, feeBase }, typed, market: OTHER, undo }
  }
  const blank = blankFees(form, typed, FEE_KEYS)
  return { form: { ...blank.form, feeBase: "price_with_tax" }, typed: blank.typed, market: { ...OTHER, name, baseBefore: form.feeBase }, undo }
}

export function undoMarketplace(form: FullForm, typed: TypedFields, undo: Undo): MarketChange {
  const blank = blankFees(form, typed, FEE_KEYS)
  return {
    form: { ...blank.form, feeBase: undo.feeBase, text: { ...blank.form.text, ...undo.text } },
    typed: { ...blank.typed, ...undo.typed },
    market: undo.market,
  }
}

/** The user typed in a fee box: it is theirs from now on. */
export const ownFee = (market: Marketplace, key: FeeKey): Marketplace =>
  market.name !== "etsy" || market.own.includes(key) ? market : { ...market, own: [...market.own, key] }

export function resetFee(form: FullForm, typed: TypedFields, market: Marketplace, key: FeeKey): MarketChange {
  return { ...blankFees(form, typed, [key]), market: { ...market, own: market.own.filter((own) => own !== key) } }
}

/** The user asks for Etsy's fees again: a box they left blank is waiting for them, a typed one stays. */
export function askEtsyAgain(form: FullForm, typed: TypedFields, resolved: Pick<ResolvedFull, "values">, market: Marketplace): MarketChange {
  const own = market.own.filter((key) => resolved.values[key].trim() !== "")
  return { ...blankFees(form, typed, market.own.filter((key) => !own.includes(key))), market: { ...market, own, answeredFor: null } }
}

/** Another whole form (the example): Etsy stays chosen, so its fees replace the example's. */
export function loadWithEtsy(form: FullForm, market: Marketplace): MarketChange {
  if (market.name !== "etsy") return { form, typed: {}, market }
  return { ...blankFees(form, {}, FEE_KEYS), market: { ...market, own: [] } }
}

/**
 * Another way of selling. Etsy's fees follow the seller's country. Percentages
 * the user typed stay theirs; amounts are cleared with the old currency, as for
 * every other cost, and Etsy's take their place. A tax rate on the fees is the
 * old country's, so it is cleared too.
 */
export function switchMethodWithEtsy(
  form: FullForm, typed: TypedFields, resolved: Pick<ResolvedFull, "values" | "shown">, market: Marketplace, method: SellingMethod, today: string,
): FormChange & { market: Marketplace } {
  // Etsy's own figures are not "still in use from before": only what the user typed is.
  const values = { ...resolved.values }
  if (market.name === "etsy") for (const key of FEE_KEYS) if (!market.own.includes(key)) values[key] = ""
  const change = switchMethod(form, typed, values, method, today, resolved.shown)
  if (market.name !== "etsy" || !form.method || countryOf(form.method) === countryOf(method)) return { ...change, market }
  const own = market.own.filter((key) => key.endsWith("Percent") && values[key].trim() !== "")
  const fees = [
    `Etsy's fees change to the ones for sellers in ${isIndia(method) ? "India" : "the UK"}.`,
    market.tax?.text.trim() ? "The tax rate on them was cleared, because it was for the other country." : null,
  ]
  return {
    ...blankFees(change.form, change.typed, market.own.filter((key) => !own.includes(key))),
    notice: [change.notice, ...fees].filter(Boolean).join(" "),
    market: { ...market, own, tax: undefined, baseBefore: "price_with_tax" },
  }
}
