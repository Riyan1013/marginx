/**
 * Full costs form state: which fields each way of selling shows, how typed
 * text becomes an API request, and what a switch clears.
 *
 * No financial calculation happens here. The request is built only from the
 * fields the chosen selling method shows, so a value that is no longer on the
 * screen can never reach the calculation (the backend refuses it as well).
 */

import { type FieldNote, type InputKind, type NumberStyle, type TypedText, fieldState, readStoredNumber } from "../studio/number-input"
import type { QuotePair } from "../studio/quote"
import type { RateOrigin } from "../studio/rates"
import type { FullCostsRequest, SellingMethod } from "./types"

export { localToday, longDate } from "../studio/rates"

export const NOTICE = "Estimate. Tax and duty rules have not been professionally checked."

export const SELLING_METHODS: readonly { value: SellingMethod; label: string; detail: string }[] = [
  { value: "IN_US_DAP", label: "India to USA, buyer pays duty (DAP)", detail: "Your customer pays import duty on delivery." },
  { value: "IN_US_DDP", label: "India to USA, seller pays duty (DDP)", detail: "You pay import duty, so your customer has no duty to pay on delivery." },
  { value: "GB_GB_SELLER_VAT", label: "UK stock to UK customer, seller handles VAT", detail: "You receive the VAT and pay it to the tax office." },
  { value: "GB_GB_MARKETPLACE_VAT", label: "UK stock to UK customer, marketplace handles VAT", detail: "The marketplace keeps the VAT and pays it to the tax office." },
]

export const isIndia = (method: SellingMethod) => method.startsWith("IN_US")
export const sellingCurrency = (method: SellingMethod) => (isIndia(method) ? "USD" : "GBP")

// ---------------------------------------------------------------- fields

const NUMERIC = [
  "price", "vatRatePercent", "productCost", "freight", "fulfilment", "marketplaceFeePercent", "paymentFeePercent",
  "exchangeRate", "fxFeePercent", "returnRatePercent", "customsValue", "dutyRatePercent",
  "otherCosts", "packaging", "insurance", "insurancePercent", "brokeragePerShipment", "unitsPerShipment",
  "marketplaceFeePerOrder", "paymentFeePerOrder", "unitsPerOrder", "advertisingPerUnit", "advertisingPercent",
  "refundPercent", "feeRefundPercent", "returnShipping", "recoveredValue",
] as const

/** A field typed as a number. The names are the API's own. */
export type NumericKey = (typeof NUMERIC)[number]
export type FieldKey = NumericKey | "freightCurrency" | "otherCostsCurrency" | "packagingCurrency" | "feeBase" | "homeCurrency" | "rateEnteredOn"
/** Amounts that can be typed in either currency (India methods). */
export type CurrencyKey = "freightCurrency" | "otherCostsCurrency" | "packagingCurrency"

const CURRENCY_OF: Partial<Record<NumericKey, CurrencyKey>> = {
  freight: "freightCurrency",
  otherCosts: "otherCostsCurrency",
  packaging: "packagingCurrency",
}
export const currencyKeyOf = (key: NumericKey): CurrencyKey | undefined => CURRENCY_OF[key]

const UNIT_KEYS: readonly NumericKey[] = ["unitsPerShipment", "unitsPerOrder"]
export const isUnits = (key: NumericKey) => UNIT_KEYS.includes(key)
export const isPercent = (key: NumericKey) => key.endsWith("Percent")

export function inputKind(key: NumericKey): InputKind {
  if (isPercent(key)) return "percent"
  return key === "exchangeRate" || isUnits(key) ? "rate" : "money"
}

export type HomeCurrency = "GBP" | "INR" | "USD" | "EUR"
export type FeeBase = "price_with_tax" | "price_without_tax"

export interface FullForm {
  method: SellingMethod | null
  /** Stored-format (en-US) text of each number. */
  text: Record<NumericKey, string>
  freightCurrency: "INR" | "USD"
  otherCostsCurrency: "INR" | "USD"
  packagingCurrency: "INR" | "USD"
  feeBase: FeeBase
  homeCurrency: HomeCurrency
  rateIncludesMargin: boolean
  /** ISO date the rate was typed or confirmed. */
  rateEnteredOn: string
  /** Set while the rate is a reference or example rate; missing when the user typed it. */
  rateOrigin?: Exclude<RateOrigin, { kind: "typed" }>
}

export type TypedFields = Partial<Record<NumericKey, TypedText>>
export type FullErrors = Partial<Record<FieldKey, string>>

const blankText = () => Object.fromEntries(NUMERIC.map((key) => [key, ""])) as Record<NumericKey, string>

export function blankForm(method: SellingMethod | null, today = ""): FullForm {
  const text = blankText()
  if (method && !isIndia(method)) text.vatRatePercent = "20" // the UK standard rate, editable
  return {
    method,
    text,
    freightCurrency: "INR",
    otherCostsCurrency: "INR",
    packagingCurrency: "INR",
    feeBase: "price_with_tax",
    homeCurrency: "GBP",
    rateIncludesMargin: false,
    rateEnteredOn: today,
  }
}

/** Example figures (docs/COST-MODEL.md examples 1, 2, 3 and 9). */
export function exampleForm(method: SellingMethod, today: string): FullForm {
  const form = blankForm(method, today)
  const set = isIndia(method)
    ? {
        price: "100.00", productCost: "1,680.00", freight: "672.00", marketplaceFeePercent: "12", paymentFeePercent: "0",
        exchangeRate: "84", fxFeePercent: "2", returnRatePercent: "0",
        ...(method === "IN_US_DDP" ? { customsValue: "80.00", dutyRatePercent: "10" } : {}),
      }
    : {
        price: "120.00", productCost: "40.00", fulfilment: "8.00", marketplaceFeePercent: "10", paymentFeePercent: "0",
        returnRatePercent: "0",
      }
  return { ...form, text: { ...form.text, ...set }, ...(isIndia(method) ? { rateOrigin: { kind: "example" } } : {}) }
}

// ---------------------------------------------------------------- what is shown

export interface MoreGroup {
  title: string
  fields: FieldKey[]
}

export interface Layout {
  /** The short main form. Every field is needed; 0 is an answer. */
  main: FieldKey[]
  more: MoreGroup[]
}

/** The payout is converted to another home currency, so a rate and an FX fee apply. */
export const convertsPayout = (form: FullForm) =>
  form.method !== null && (isIndia(form.method) || form.homeCurrency !== "GBP")

export function layoutFor(form: FullForm): Layout {
  const method = form.method
  if (!method) return { main: [], more: [] }
  // A reference rate has its own date, so "Rate entered on" is only for a rate the user typed.
  const rate: FieldKey[] = [
    "exchangeRate",
    ...(form.rateOrigin?.kind === "reference" ? [] : (["rateEnteredOn"] as const)),
    ...(form.rateIncludesMargin ? [] : (["fxFeePercent"] as const)),
  ]
  const orderFees: MoreGroup = { title: "Fees per order", fields: ["marketplaceFeePerOrder", "paymentFeePerOrder", "unitsPerOrder"] }
  const advertising: MoreGroup = { title: "Advertising", fields: ["advertisingPerUnit", "advertisingPercent"] }
  const returns: MoreGroup = { title: "Return details", fields: ["refundPercent", "feeRefundPercent", "returnShipping", "recoveredValue"] }

  if (isIndia(method)) {
    const duty: FieldKey[] = ["customsValue", "dutyRatePercent"]
    const paysDuty = method === "IN_US_DDP"
    return {
      main: [
        "price", "productCost", "freight", "freightCurrency", ...(paysDuty ? duty : []),
        "marketplaceFeePercent", "paymentFeePercent", ...rate, "returnRatePercent",
      ],
      more: [
        { title: "Product and delivery", fields: ["otherCosts", "otherCostsCurrency", "packaging", "packagingCurrency", "fulfilment"] },
        {
          title: "Customs and insurance",
          fields: [...(paysDuty ? [] : duty), "insurance", "insurancePercent", "brokeragePerShipment", "unitsPerShipment"],
        },
        orderFees,
        advertising,
        returns,
      ],
    }
  }
  return {
    main: ["price", "vatRatePercent", "productCost", "fulfilment", "marketplaceFeePercent", "paymentFeePercent", "returnRatePercent"],
    more: [
      { title: "Product and delivery", fields: ["otherCosts", "packaging"] },
      orderFees,
      { title: "What fees are charged on", fields: ["feeBase"] },
      advertising,
      returns,
      { title: "Payout in another currency", fields: ["homeCurrency", ...(convertsPayout(form) ? rate : [])] },
    ],
  }
}

/** Fields that must be filled in: the main form, and a rate once the payout is converted. */
function isRequired(form: FullForm, key: FieldKey, main: FieldKey[]): boolean {
  return main.includes(key) || (convertsPayout(form) && (key === "exchangeRate" || key === "fxFeePercent"))
}

export function visibleFields(form: FullForm): FieldKey[] {
  const { main, more } = layoutFor(form)
  return [...main, ...more.flatMap((group) => group.fields)]
}

const isNumericKey = (key: FieldKey): key is NumericKey => (NUMERIC as readonly string[]).includes(key)

// ---------------------------------------------------------------- reading numbers

export interface ResolvedFull {
  /** Stored-format text of every field. */
  values: Record<NumericKey, string>
  /** What each input shows, in the chosen number style. */
  shown: Record<NumericKey, string>
  notes: Partial<Record<NumericKey, FieldNote>>
  inputErrors: FullErrors
}

export function resolveFull(form: FullForm, typed: TypedFields, style: NumberStyle): ResolvedFull {
  const out: ResolvedFull = { values: blankText(), shown: blankText(), notes: {}, inputErrors: {} }
  for (const key of NUMERIC) {
    const state = fieldState(form.text[key], typed[key], inputKind(key), style)
    out.values[key] = state.stored
    out.shown[key] = state.shown
    if (state.note) out.notes[key] = state.note
    if (state.error) out.inputErrors[key] = state.error
  }
  return out
}

/** Before a number-style switch: fixes every ambiguous field except `keep` at its current value. */
export function pinFull(form: FullForm, typed: TypedFields, resolved: ResolvedFull, keep?: NumericKey) {
  const text = { ...form.text }
  const nextTyped = { ...typed }
  for (const key of Object.keys(typed) as NumericKey[]) {
    if (key === keep || resolved.notes[key]?.kind !== "ambiguous") continue
    text[key] = resolved.values[key]
    delete nextTyped[key]
  }
  return { form: { ...form, text }, typed: nextTyped }
}

// ---------------------------------------------------------------- the request

export type BuildFull =
  | { kind: "empty" }
  /** Some needed fields are still blank; nothing typed is wrong. */
  | { kind: "missing"; missing: FieldKey[] }
  | { kind: "invalid"; errors: FullErrors; missing: FieldKey[] }
  | { kind: "ok"; request: FullCostsRequest }

export function buildFullRequest(form: FullForm, resolved: Pick<ResolvedFull, "values" | "inputErrors">): BuildFull {
  if (!form.method) return { kind: "empty" }
  const { main } = layoutFor(form)
  const visible = visibleFields(form)
  const typedSomething = visible.some((key) => isNumericKey(key) && key !== "vatRatePercent" && resolved.values[key].trim() !== "")
  if (!typedSomething) return { kind: "empty" }

  const errors: FullErrors = {}
  const missing: FieldKey[] = []
  const request: FullCostsRequest = { sellingMethod: form.method }
  for (const key of visible) {
    if (isNumericKey(key)) {
      const text = resolved.values[key].trim()
      if (resolved.inputErrors[key]) errors[key] = resolved.inputErrors[key]
      else if (text === "") {
        if (isRequired(form, key, main)) missing.push(key)
      } else {
        const plain = text.replace(/,/g, "") // stored text groups thousands with commas
        if (!isUnits(key)) request[key] = plain
        else if (/^[1-9]\d{0,6}$/.test(plain)) request[key] = Number(plain)
        else errors[key] = "Enter a whole number, 1 or more"
      }
    } else if (key === "rateEnteredOn") {
      if (form.rateEnteredOn) request.rateEnteredOn = form.rateEnteredOn
    } else if (key === "homeCurrency" || key === "feeBase") {
      request[key] = form[key]
    } else {
      // A currency goes with its amount.
      const amount = key === "freightCurrency" ? "freight" : key === "otherCostsCurrency" ? "otherCosts" : "packaging"
      if (resolved.values[amount].trim() !== "") request[key] = form[key]
    }
  }
  if (convertsPayout(form)) request.rateIncludesMargin = form.rateIncludesMargin

  if (Object.keys(errors).length > 0) return { kind: "invalid", errors, missing }
  if (missing.length > 0) return { kind: "missing", missing }
  return { kind: "ok", request }
}

// ---------------------------------------------------------------- changes that hide or change fields

export interface FormChange {
  form: FullForm
  typed: TypedFields
  notice: string | null
}

const KEPT_BETWEEN_COUNTRIES: readonly NumericKey[] = ["marketplaceFeePercent", "paymentFeePercent", "returnRatePercent"]

/**
 * Picks another way of selling. Between India and the UK the currency changes,
 * so amounts lose their meaning: everything is cleared except the three main
 * percentages, and the user is told, with the value of each rate that was kept
 * (`shown` is their text in the chosen number format). Within a country every
 * field stays on the screen, and a change in who pays duty is said out loud.
 */
export function switchMethod(form: FullForm, typed: TypedFields, values: Record<NumericKey, string>, method: SellingMethod, today: string, shown = values): FormChange {
  if (form.method === method) return { form, typed, notice: null }
  if (!form.method) return { form: blankForm(method, today), typed: {}, notice: null }

  if (isIndia(form.method) !== isIndia(method)) {
    const next = blankForm(method, today)
    const nextTyped: TypedFields = {}
    for (const key of KEPT_BETWEEN_COUNTRIES) {
      next.text[key] = form.text[key]
      if (typed[key]) nextTyped[key] = typed[key]
    }
    const usual = blankForm(form.method).text
    const cleared =
      form.feeBase !== "price_with_tax" ||
      form.homeCurrency !== "GBP" ||
      visibleFields(form).some((key) => isNumericKey(key) && !KEPT_BETWEEN_COUNTRIES.includes(key) && values[key].trim() !== usual[key])
    const kept = KEPT_BETWEEN_COUNTRIES.filter((key) => values[key].trim() !== "").map(
      (key) => `${labelFor(key, next).toLowerCase()} ${shown[key].trim()}%`,
    )
    const parts = [
      cleared
        ? `Prices and costs are now in ${sellingCurrency(method)}${isIndia(method) ? " and INR" : ""}, so your figures were cleared, including More costs.`
        : null,
      kept.length > 0 ? `Still in use from before: ${kept.join(", ")}. Check ${kept.length === 1 ? "that it still applies" : "that they still apply"}.` : null,
    ].filter(Boolean)
    return { form: next, typed: nextTyped, notice: parts.length > 0 ? parts.join(" ") : null }
  }

  const next = { ...form, method }
  const dutyTyped = isIndia(method) && (values.customsValue.trim() !== "" || values.dutyRatePercent.trim() !== "")
  const notice = !dutyTyped
    ? null
    : method === "IN_US_DAP"
      ? "The buyer now pays import duty. Customs value and duty rate moved to More costs, and the duty no longer reduces your profit."
      : "You now pay import duty, so it reduces your profit. Check the customs value and duty rate."
  return { form: next, typed, notice }
}

const without = (typed: TypedFields, ...keys: NumericKey[]): TypedFields => {
  const next = { ...typed }
  for (const key of keys) delete next[key]
  return next
}

/** The pair the rate is written for: always "1 selling = rate home". Null when nothing is converted. */
export function ratePair(form: FullForm): QuotePair | null {
  if (!form.method || !convertsPayout(form)) return null
  return { base: sellingCurrency(form.method), quoted: isIndia(form.method) ? "INR" : form.homeCurrency }
}

export const fullRateOrigin = (form: FullForm): RateOrigin => form.rateOrigin ?? { kind: "typed", date: form.rateEnteredOn }

/** A rate typed today: no longer a reference or example rate. */
export function rateTypedToday(form: FullForm, today: string): FullForm {
  const next = { ...form, rateEnteredOn: today }
  delete next.rateOrigin
  return next
}

/**
 * Puts the latest reference rate in the form. It never includes the provider's
 * fee, so "the rate already includes the fee" is switched off and the fee is
 * asked for on its own: counted once, never twice and never left out silently.
 */
export function withReferenceRate(form: FullForm, rate: string, rateOrigin: Extract<RateOrigin, { kind: "reference" }>): FullForm {
  return { ...form, rateOrigin, rateIncludesMargin: false, text: { ...form.text, exchangeRate: rate } }
}

/** UK: another payout currency. The old rate and FX fee belong to the old currency, so they are cleared. */
export function changeHomeCurrency(form: FullForm, typed: TypedFields, homeCurrency: HomeCurrency): Omit<FormChange, "notice"> {
  const next = { ...form, homeCurrency, rateIncludesMargin: false, text: { ...form.text, exchangeRate: "", fxFeePercent: "" } }
  delete next.rateOrigin
  return {
    form: next,
    typed: without(typed, "exchangeRate", "fxFeePercent"),
  }
}

/** Ticking "the rate includes the provider's margin" removes the FX fee field, and its value with it. */
export function changeRateIncludesMargin(form: FullForm, typed: TypedFields, on: boolean): Omit<FormChange, "notice"> {
  return {
    form: { ...form, rateIncludesMargin: on, text: { ...form.text, fxFeePercent: "" } },
    typed: without(typed, "fxFeePercent"),
  }
}

// ---------------------------------------------------------------- words

export function labelFor(key: FieldKey, form: FullForm): string {
  const india = form.method !== null && isIndia(form.method)
  switch (key) {
    case "price": return india ? "Selling price (without US sales tax)" : "Selling price (including VAT)"
    case "vatRatePercent": return "VAT rate in the price"
    case "productCost": return "Product cost"
    case "freight": return "Freight per unit"
    case "fulfilment": return india ? "Fulfilment in the USA, per unit" : "Fulfilment per unit"
    case "marketplaceFeePercent": return "Marketplace fee"
    case "paymentFeePercent": return "Payment fee"
    case "exchangeRate": return "Exchange rate"
    case "rateEnteredOn": return "Rate entered on"
    case "fxFeePercent": return "Currency conversion fee"
    case "returnRatePercent": return "Return rate"
    case "customsValue": return "Customs value per unit"
    case "dutyRatePercent": return "Duty rate"
    case "otherCosts": return "Other costs per unit"
    case "packaging": return "Packaging per unit"
    case "insurance": return "Insurance per unit"
    case "insurancePercent": return "Insurance, % of customs value"
    case "brokeragePerShipment": return "Customs brokerage per shipment"
    case "unitsPerShipment": return "Units per shipment"
    case "marketplaceFeePerOrder": return "Marketplace fee per order"
    case "paymentFeePerOrder": return "Payment fee per order"
    case "unitsPerOrder": return "Units per order"
    case "advertisingPerUnit": return "Advertising per unit"
    case "advertisingPercent": return india ? "Advertising, % of price" : "Advertising, % of price without VAT"
    case "refundPercent": return "Share of the price refunded"
    case "feeRefundPercent": return "Share of % fees returned to you"
    case "returnShipping": return "Return shipping you pay"
    case "recoveredValue": return "Value of returned stock"
    case "feeBase": return "Percentage fees are charged on"
    case "homeCurrency": return "Currency your payout ends up in"
    case "freightCurrency": return "Freight currency"
    case "otherCostsCurrency": return "Other costs currency"
    case "packagingCurrency": return "Packaging currency"
  }
}

/** One short sentence per field, where the name alone is not enough. */
export function hintFor(key: FieldKey, form: FullForm): string | undefined {
  const india = form.method !== null && isIndia(form.method)
  switch (key) {
    case "price": return india ? "What the customer pays, before any US sales tax." : "What the customer pays, VAT included."
    case "vatRatePercent": return "20% is the UK standard rate. Type 0 if you are not VAT-registered and charge no VAT."
    case "productCost": return india ? "What one unit costs you, without GST you get back." : "What one unit costs you in the UK, without VAT you can claim back."
    case "freight": return "Shipping one unit from India to the USA."
    case "fulfilment": return india ? "Storing, picking and delivery inside the USA, if you pay it." : "Picking, packing and delivery to the customer."
    case "marketplaceFeePercent": return "The marketplace's share of the price."
    case "paymentFeePercent": return "Card or payment charge. Type 0 if the marketplace fee includes it."
    case "fxFeePercent": return "What your bank or payout service takes when it converts your payout."
    case "customsValue":
      return form.method === "IN_US_DAP"
        ? "The value declared to customs, which duty is charged on. Shows the buyer's duty."
        : "The value declared to customs, which duty is charged on."
    case "dutyRatePercent": return "The percentage customs charges on the customs value."
    case "otherCosts":
      return india ? "Any other cost for one unit." : "Do not enter VAT here. VAT included in the price is removed automatically. If you cannot claim VAT back, include it in this cost."
    case "insurancePercent": return "Needs a customs value."
    case "brokeragePerShipment": return "What a customs agent charges to clear the shipment."
    case "unitsPerShipment": return "Shares the brokerage. Blank means 1."
    case "unitsPerOrder": return "Shares the fees per order. Blank means 1."
    case "marketplaceFeePerOrder": return "A fixed charge, on top of the percentage."
    case "refundPercent": return "Blank means 100%."
    case "feeRefundPercent": return "Blank means 100%."
    case "returnShipping": return "Blank means 0."
    case "recoveredValue": return "What it is worth to you again, up to the product cost. Blank means 0."
    case "homeCurrency": return "Choose another currency only if your payout is converted."
    default: return undefined
  }
}

/** The return assumptions in use, shown beside the return rate. Quotes what is typed; calculates nothing. */
export function returnAssumptions(form: FullForm, resolved: Pick<ResolvedFull, "values" | "shown">): string {
  const symbol = form.method && isIndia(form.method) ? "$" : "£"
  const typed = (key: NumericKey, usual: number) =>
    resolved.values[key].trim() === "" || readStoredNumber(resolved.values[key]) === usual ? null : resolved.shown[key].trim()
  const refund = typed("refundPercent", 100)
  const fees = typed("feeRefundPercent", 100)
  const shipping = typed("returnShipping", 0)
  const stock = typed("recoveredValue", 0)
  const parts = [
    refund ? `${refund}% of the price refunded` : "a full refund",
    fees ? `${fees}% of fees returned` : "fees returned",
    shipping ? `${symbol}${shipping} return shipping` : "no return shipping cost",
    stock ? `stock worth ${symbol}${stock}` : "stock not resold",
  ]
  const text = `Assumes ${parts.slice(0, 3).join(", ")}, and ${parts[3]}. Change under More costs.`
  const noReturns = readStoredNumber(resolved.values.returnRatePercent) === 0
  return noReturns && (refund || fees || shipping || stock) ? `${text} These count only when the return rate is above 0.` : text
}

/** Optional costs and settings that are in use, named on the closed "More costs" bar so none is hidden. */
export function moreInUse(form: FullForm, values: Record<NumericKey, string>): string[] {
  const names: string[] = []
  for (const key of layoutFor(form).more.flatMap((group) => group.fields)) {
    if (isNumericKey(key) ? values[key].trim() !== "" : key === "feeBase" ? form.feeBase !== "price_with_tax" : key === "homeCurrency" && form.homeCurrency !== "GBP") {
      names.push(labelFor(key, form))
      if (key === "exchangeRate" && form.rateIncludesMargin) names.push("Rate includes the provider's fee")
    }
  }
  return names
}
