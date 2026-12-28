/**
 * Scenario Studio form state: what the user typed (strings), how it becomes an
 * API request, and how API validation errors map back onto fields.
 * The backend is the authority on bounds; the checks here only give instant
 * feedback for blank and non-numeric input.
 */

import type {
  ApiErrorItem,
  ExchangeRateQuote,
  NumericField,
  ScenarioKey,
  ScenarioOverrides,
  StudioAnalysisRequest,
} from "@/types/studio"
import { defaultMarketFor } from "@/lib/markets"
import { type InputKind, formatInputNumber, parseInputNumber } from "./format"
import { type FieldNote, type NumberStyle, type TypedText, fieldState } from "./number-input"
import { DEFAULT_QUOTE, conventionalQuote, flipQuote, invertRateText, quotePair } from "./quote"
import type { RateOrigin } from "./rates"

export const NUMERIC_FIELDS: readonly NumericField[] = [
  "productCost",
  "otherFixedCosts",
  "shippingCost",
  "sellingPrice",
  "platformFeePercent",
  "paymentFeePercent",
  "exchangeRate",
]

/** Which currency (or unit) each field is expressed in. */
export type FieldUnit = "source" | "target" | "percent" | "rate"

export const FIELD_META: Record<NumericField, { label: string; unit: FieldUnit }> = {
  productCost: { label: "Product cost", unit: "source" },
  otherFixedCosts: { label: "Other fixed costs", unit: "source" },
  shippingCost: { label: "Shipping cost", unit: "target" },
  sellingPrice: { label: "Selling price", unit: "target" },
  platformFeePercent: { label: "Platform fee", unit: "percent" },
  paymentFeePercent: { label: "Payment processing fee", unit: "percent" },
  exchangeRate: { label: "Exchange rate", unit: "rate" },
}

export function inputKind(field: NumericField): InputKind {
  const unit = FIELD_META[field].unit
  return unit === "percent" ? "percent" : unit === "rate" ? "rate" : "money"
}

export type FieldValues = Record<NumericField, string>

export interface StudioForm {
  productName: string
  /** Market ids (ISO 3166 alpha-2): presentation only, never sent to the engine. */
  sourceMarket: string
  targetMarket: string
  /** ISO 4217 codes: what the engine calculates with. */
  sourceCurrency: string
  targetCurrency: string
  /** How every exchangeRate below is written. */
  exchangeRateQuote: ExchangeRateQuote
  base: FieldValues
  best: FieldValues
  worst: FieldValues
  /** Where the Base exchange rate came from; missing in analyses saved before this was recorded. Never sent. */
  rateOrigin?: RateOrigin
}

/** Address of one input: a top-level text field or `<scenario>.<field>`. */
export type FieldPath =
  | "productName"
  | "sourceCurrency"
  | "targetCurrency"
  | `${ScenarioKey}.${NumericField}`

export type FieldErrors = Partial<Record<FieldPath, string>>

/** Address of one numeric input. */
export type NumericPath = `${ScenarioKey}.${NumericField}`

export function isNumericPath(path: FieldPath): path is NumericPath {
  return path.includes(".")
}

/** Text the user typed into numeric fields, kept so it can be read again in another number style. */
export type TypedInputs = Partial<Record<NumericPath, TypedText>>

export function blankValues(): FieldValues {
  return {
    productCost: "",
    otherFixedCosts: "",
    shippingCost: "",
    sellingPrice: "",
    platformFeePercent: "",
    paymentFeePercent: "",
    exchangeRate: "",
  }
}

type Route = Pick<StudioForm, "sourceMarket" | "targetMarket" | "sourceCurrency" | "targetCurrency" | "exchangeRateQuote">

const DEFAULT_ROUTE: Route = {
  sourceMarket: "IN",
  targetMarket: "US",
  sourceCurrency: "INR",
  targetCurrency: "USD",
  exchangeRateQuote: DEFAULT_QUOTE,
}

/** A blank analysis that keeps the chosen markets, currencies and quote. */
export function emptyForm(route: Route = DEFAULT_ROUTE): StudioForm {
  return {
    productName: "",
    sourceMarket: route.sourceMarket,
    targetMarket: route.targetMarket,
    sourceCurrency: route.sourceCurrency,
    targetCurrency: route.targetCurrency,
    exchangeRateQuote: route.exchangeRateQuote,
    base: blankValues(),
    best: blankValues(),
    worst: blankValues(),
  }
}

export function getValue(form: StudioForm, path: FieldPath): string {
  if (path === "productName" || path === "sourceCurrency" || path === "targetCurrency") {
    return form[path]
  }
  const [scenario, field] = path.split(".") as [ScenarioKey, NumericField]
  return form[scenario][field]
}

export function setValue(form: StudioForm, path: FieldPath, value: string): StudioForm {
  if (path === "productName" || path === "sourceCurrency" || path === "targetCurrency") {
    return { ...form, [path]: value }
  }
  const [scenario, field] = path.split(".") as [ScenarioKey, NumericField]
  return { ...form, [scenario]: { ...form[scenario], [field]: value } }
}

/** Formats a numeric input on blur ("36" -> "36.00"); other paths are trimmed. */
export function tidyValue(path: FieldPath, value: string): string {
  if (path === "productName") return value.trim()
  if (path === "sourceCurrency" || path === "targetCurrency") return value.trim().toUpperCase()
  const field = path.split(".")[1] as NumericField
  return formatInputNumber(value.trim(), inputKind(field))
}

export interface ResolvedForm {
  /** Stored-format text for every field: what requests are built from and what Save writes. */
  values: StudioForm
  /** What each input shows, in the chosen number style. */
  shown: StudioForm
  notes: Partial<Record<NumericPath, FieldNote>>
  /** Typed text that is not a number: never sent. */
  inputErrors: FieldErrors
}

const ALL_SCENARIOS: readonly ScenarioKey[] = ["base", "best", "worst"]

/**
 * Combines the stored form with what the user typed. Fields the user has not
 * typed in keep their stored text, so a style switch only changes how they look.
 */
export function resolveForm(form: StudioForm, typed: TypedInputs, style: NumberStyle): ResolvedForm {
  const values: StudioForm = { ...form }
  const shown: StudioForm = { ...form }
  const notes: ResolvedForm["notes"] = {}
  const inputErrors: FieldErrors = {}
  for (const scenario of ALL_SCENARIOS) {
    values[scenario] = { ...form[scenario] }
    shown[scenario] = { ...form[scenario] }
    for (const field of NUMERIC_FIELDS) {
      const path: NumericPath = `${scenario}.${field}`
      const state = fieldState(form[scenario][field], typed[path], inputKind(field), style)
      values[scenario][field] = state.stored
      shown[scenario][field] = state.shown
      if (state.note) notes[path] = state.note
      if (state.error) inputErrors[path] = state.error
    }
  }
  return { values, shown, notes, inputErrors }
}

/** Keeps typed text only for the fields a change (market, swap, flip, clear) left as they were. */
export function keepTyped(typed: TypedInputs, before: StudioForm, after: StudioForm): TypedInputs {
  const kept: TypedInputs = {}
  for (const [path, entry] of Object.entries(typed) as [NumericPath, TypedText][]) {
    if (getValue(before, path) === getValue(after, path)) kept[path] = entry
  }
  return kept
}

/**
 * Before the number style changes: every ambiguous typed field except `keep`
 * (the one whose note asked for the switch) is fixed at its current value, so
 * a switch re-reads only the field being corrected.
 */
export function pinAmbiguous(
  form: StudioForm,
  typed: TypedInputs,
  resolved: Pick<ResolvedForm, "values" | "notes">,
  keep?: NumericPath,
): { form: StudioForm; typed: TypedInputs } {
  let nextForm = form
  const nextTyped: TypedInputs = { ...typed }
  for (const path of Object.keys(typed) as NumericPath[]) {
    if (path === keep || resolved.notes[path]?.kind !== "ambiguous") continue
    nextForm = setValue(nextForm, path, getValue(resolved.values, path))
    delete nextTyped[path]
  }
  return { form: nextForm, typed: nextTyped }
}

export type BuildResult =
  | { kind: "empty" }
  | { kind: "invalid"; errors: FieldErrors }
  | { kind: "ok"; request: StudioAnalysisRequest }

const CURRENCY_PATTERN = /^[A-Z]{3}$/

/**
 * Turns the typed form into an API request, or explains why it cannot yet.
 * `supported` (the engine's currency codes, when known) flags unsupported
 * currencies before the request is sent; the backend checks again either way.
 * `form` holds stored-format text (see resolveForm), read the way it always was.
 */
export function buildRequest(
  form: StudioForm,
  supported: ReadonlySet<string> | null = null,
  /** Typed text that is not a number (from resolveForm): those fields are never sent. */
  inputErrors: FieldErrors = {},
): BuildResult {
  if (NUMERIC_FIELDS.every((field) => form.base[field].trim() === "")) {
    return { kind: "empty" }
  }

  const errors: FieldErrors = {}

  for (const side of ["sourceCurrency", "targetCurrency"] as const) {
    const code = form[side]
    if (!CURRENCY_PATTERN.test(code)) errors[side] = "Choose a market"
    else if (supported && !supported.has(code)) errors[side] = `${code} is not supported by the engine yet`
  }
  if (!errors.targetCurrency && form.targetCurrency === form.sourceCurrency) {
    errors.targetCurrency = `Both markets use ${form.sourceCurrency}. Pick markets with different currencies: the Studio models a sale across two currencies.`
  }

  const base: Partial<Record<NumericField, number>> = {}
  for (const field of NUMERIC_FIELDS) {
    const typedError = inputErrors[`base.${field}`]
    if (typedError) {
      errors[`base.${field}`] = typedError
      continue
    }
    const text = form.base[field].trim()
    if (text === "") {
      errors[`base.${field}`] = "Required"
      continue
    }
    const value = parseInputNumber(text)
    if (value === null) errors[`base.${field}`] = "Enter a number"
    else base[field] = value
  }

  const overrides = (scenario: "best" | "worst"): ScenarioOverrides => {
    const result: ScenarioOverrides = {}
    for (const field of NUMERIC_FIELDS) {
      const typedError = inputErrors[`${scenario}.${field}`]
      if (typedError) {
        errors[`${scenario}.${field}`] = typedError
        continue
      }
      const text = form[scenario][field].trim()
      if (text === "") continue // blank inherits from Base
      const value = parseInputNumber(text)
      if (value === null) errors[`${scenario}.${field}`] = "Enter a number"
      else result[field] = value
    }
    return result
  }
  const best = overrides("best")
  const worst = overrides("worst")

  if (Object.keys(errors).length > 0) return { kind: "invalid", errors }

  const productName = form.productName.trim()
  return {
    kind: "ok",
    request: {
      ...(productName ? { productName } : {}),
      sourceCurrency: form.sourceCurrency,
      targetCurrency: form.targetCurrency,
      exchangeRateQuote: form.exchangeRateQuote,
      base: base as StudioAnalysisRequest["base"],
      best,
      worst,
    },
  }
}

/** The value a scenario actually uses for a field: its override, else Base. */
export function effectiveText(form: StudioForm, scenario: ScenarioKey, field: NumericField): string {
  const own = form[scenario][field].trim()
  return own === "" ? form.base[field] : own
}

/** True when an override is set and differs numerically from Base. */
export function isOverridden(form: StudioForm, scenario: "best" | "worst", field: NumericField): boolean {
  const own = parseInputNumber(form[scenario][field])
  if (own === null) return false
  return own !== parseInputNumber(form.base[field])
}

const TOP_LEVEL: readonly string[] = ["productName", "sourceCurrency", "targetCurrency"]
const SCENARIOS: readonly string[] = ["base", "best", "worst"]

/** Friendlier wording for backend (Pydantic) messages. */
function friendly(item: ApiErrorItem): string {
  if (item.type === "missing") return "Required"
  if (item.type === "string_pattern_mismatch") return "Use a 3-letter currency code"
  if (item.type === "extra_forbidden") return "Not a recognised field"
  return item.msg
    // The API's lower bound for prices and rates is a tiny positive number.
    .replace("greater than or equal to 0.000001", "greater than 0")
    .replace(/^Value error, /, "")
    .replace(/^Input should be /, "Must be ")
    .replace(/^./, (first) => first.toUpperCase())
}

/** Maps a 422 detail list onto field paths; anything unmappable becomes a general message. */
export function errorsFromApi(detail: ApiErrorItem[]): { errors: FieldErrors; messages: string[] } {
  const errors: FieldErrors = {}
  const messages: string[] = []
  for (const item of detail) {
    const [, first, second] = item.loc
    let path: FieldPath | null = null
    if (item.loc.length === 2 && typeof first === "string" && TOP_LEVEL.includes(first)) {
      path = first as FieldPath
    } else if (
      item.loc.length === 3 &&
      typeof first === "string" &&
      SCENARIOS.includes(first) &&
      typeof second === "string" &&
      (NUMERIC_FIELDS as readonly string[]).includes(second)
    ) {
      path = `${first}.${second}` as FieldPath
    }
    if (path && !errors[path]) errors[path] = friendly(item)
    else if (!path) messages.push(friendly(item))
  }
  return { errors, messages }
}

// ---------------------------------------------------------------- route changes
// Amounts are typed in a currency, so changing a currency invalidates them. These
// helpers clear exactly what no longer has a meaning, and say what they cleared.

const SOURCE_FIELDS: readonly NumericField[] = ["productCost", "otherFixedCosts"]
const TARGET_FIELDS: readonly NumericField[] = ["sellingPrice", "shippingCost"]
const SCENARIO_LIST: readonly ScenarioKey[] = ["base", "best", "worst"]

function clearFields(form: StudioForm, fields: readonly NumericField[]): StudioForm {
  const next = { ...form }
  for (const scenario of SCENARIO_LIST) {
    next[scenario] = { ...form[scenario] }
    for (const field of fields) next[scenario][field] = ""
  }
  return next
}

function hasAny(form: StudioForm, fields: readonly NumericField[]): boolean {
  return SCENARIO_LIST.some((scenario) => fields.some((field) => form[scenario][field].trim() !== ""))
}

function listLabels(fields: readonly NumericField[]): string {
  const labels = fields.map((field) => FIELD_META[field].label.toLowerCase())
  return labels.length <= 1 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`
}

export interface RouteChange {
  form: StudioForm
  /** What was cleared or kept, for a notice; null when nothing changed meaning. */
  notice: string | null
}

/** Picks a new source or target market (and its currency). */
export function changeMarket(form: StudioForm, side: "source" | "target", market: string, currency: string): RouteChange {
  const marketKey = side === "source" ? "sourceMarket" : "targetMarket"
  const currencyKey = side === "source" ? "sourceCurrency" : "targetCurrency"
  const previous = form[currencyKey]
  if (currency === previous) return { form: { ...form, [marketKey]: market }, notice: null }

  const moneyFields = side === "source" ? SOURCE_FIELDS : TARGET_FIELDS
  const clearedMoney = moneyFields.filter((field) => hasAny(form, [field]))
  const clearedRate = hasAny(form, ["exchangeRate"])
  const next = clearFields({ ...form, [marketKey]: market, [currencyKey]: currency }, [...moneyFields, "exchangeRate"])
  next.exchangeRateQuote = conventionalQuote(next.sourceCurrency, next.targetCurrency)
  delete next.rateOrigin // the rate it described is cleared
  const what = [
    clearedMoney.length > 0 && `${listLabels(clearedMoney)} (entered in ${previous})`,
    clearedRate && `the ${previous} exchange rate`,
  ].filter(Boolean)
  const notice =
    what.length > 0
      ? `${side === "source" ? "Source" : "Target"} currency is now ${currency}: cleared ${what.join(" and ")}.${
          next.sourceCurrency === next.targetCurrency
            ? ""
            : ` Enter ${clearedMoney.length > 0 ? `amounts in ${currency} and ` : ""}the ${next.sourceCurrency}/${next.targetCurrency} rate.`
        }`
      : null
  return { form: next, notice }
}

/**
 * Swaps source and target. Costs and prices were in the other currency, so they
 * are cleared. The Base exchange rate is the same pair, so it is kept and the
 * quote flips with it ("1 USD = 84 INR" stays "1 USD = 84 INR"). Best and Worst
 * rate overrides are cleared: a move that helped the old direction hurts the new
 * one, so they would land in the wrong scenarios.
 */
export function swapMarkets(form: StudioForm): RouteChange {
  const moneyFields = [...SOURCE_FIELDS, ...TARGET_FIELDS]
  const cleared = moneyFields.filter((field) => hasAny(form, [field]))
  const hadRateOverrides = form.best.exchangeRate.trim() !== "" || form.worst.exchangeRate.trim() !== ""
  const swapped = clearFields(
    {
      ...form,
      sourceMarket: form.targetMarket,
      targetMarket: form.sourceMarket,
      sourceCurrency: form.targetCurrency,
      targetCurrency: form.sourceCurrency,
      exchangeRateQuote: flipQuote(form.exchangeRateQuote),
    },
    moneyFields,
  )
  const next = {
    ...swapped,
    best: { ...swapped.best, exchangeRate: "" },
    worst: { ...swapped.worst, exchangeRate: "" },
  }
  const pair = quotePair(next.exchangeRateQuote, next.sourceCurrency, next.targetCurrency)
  const parts = [
    `Costs are now in ${next.sourceCurrency} and sales in ${next.targetCurrency}.`,
    cleared.length > 0 && `Cleared ${listLabels(cleared)}.`,
    hadRateOverrides && "Cleared the Best and Worst exchange rates: a rate move that helped before now hurts.",
    `The Base exchange rate is kept as 1 ${pair.base} = ${form.base.exchangeRate.trim() || "…"} ${pair.quoted}.`,
  ]
  const notice = cleared.length > 0 || hadRateOverrides ? parts.filter(Boolean).join(" ") : null
  return { form: next, notice }
}

/** Puts a new Base rate in the form, with where it came from. Best and Worst keep any rate of their own. */
export function withRate(form: StudioForm, rate: string, rateOrigin: RateOrigin): StudioForm {
  return { ...form, base: { ...form.base, exchangeRate: rate }, rateOrigin }
}

/** Writes every typed rate the other way round (1 / rate). Same rate, same results. */
export function flipRateQuote(form: StudioForm): StudioForm {
  const next = { ...form, exchangeRateQuote: flipQuote(form.exchangeRateQuote) }
  for (const scenario of SCENARIO_LIST) {
    next[scenario] = { ...form[scenario], exchangeRate: invertRateText(form[scenario].exchangeRate) }
  }
  return next
}

/** Fills in markets and quote for a form saved before they existed. */
export function withRouteDefaults(
  form: Omit<StudioForm, "sourceMarket" | "targetMarket" | "exchangeRateQuote"> & Partial<StudioForm>,
): StudioForm {
  return {
    ...form,
    sourceMarket: form.sourceMarket ?? defaultMarketFor(form.sourceCurrency)?.id ?? "",
    targetMarket: form.targetMarket ?? defaultMarketFor(form.targetCurrency)?.id ?? "",
    // Older saves were always written source-per-target: keep that meaning.
    exchangeRateQuote: form.exchangeRateQuote ?? DEFAULT_QUOTE,
  }
}
