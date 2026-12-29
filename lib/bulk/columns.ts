/**
 * Which column of a file holds which Full costs field. Names are matched
 * exactly (after ignoring case, spaces and punctuation), never by likeness: a
 * wrong match would be a wrong price. The currency in a column name is checked
 * too, because an amount read in the wrong currency is about 90 times off.
 */

import {
  type FullForm,
  type NumericKey,
  blankForm,
  currencyKeyOf,
  isIndia,
  isPercent,
  isUnits,
  labelFor,
  layoutFor,
  sellingCurrency,
  visibleFields,
} from "../costmodel/form"
import type { SellingMethod } from "../costmodel/types"

export type ColumnKey = NumericKey | "sku" | "name"

/** Set once for the whole file; a value in the file overrides it. */
export const SHARED_KEYS = ["marketplaceFeePercent", "paymentFeePercent", "exchangeRate", "fxFeePercent", "returnRatePercent", "vatRatePercent"] as const satisfies readonly NumericKey[]
export const isShared = (key: NumericKey) => (SHARED_KEYS as readonly NumericKey[]).includes(key)

export const NUMERIC_KEYS = Object.keys(blankForm(null).text) as NumericKey[]
const isNumeric = (key: ColumnKey): key is NumericKey => key !== "sku" && key !== "name"

/** The shared fields this way of selling uses. */
export const sharedKeysFor = (form: FullForm): NumericKey[] => {
  const main = layoutFor(form).main
  return SHARED_KEYS.filter((key) => main.includes(key))
}
/** The fields every row needs in the file itself. */
export const rowKeysFor = (form: FullForm): NumericKey[] =>
  layoutFor(form).main.filter((key): key is NumericKey => (NUMERIC_KEYS as string[]).includes(key) && !isShared(key as NumericKey))

// ---------------------------------------------------------------- names

const ALIASES: Partial<Record<ColumnKey, string[]>> = {
  sku: ["sku", "product sku", "seller sku", "item code", "product code", "article number"],
  name: ["product", "product name", "name", "title", "product title", "item name"],
  price: ["price", "selling price", "sale price", "price without sales tax", "selling price without sales tax", "price including vat", "price incl vat", "price inc vat", "selling price incl vat", "selling price inc vat"],
  productCost: ["product cost", "product cost per unit", "unit cost", "cost per unit", "cost price"],
  freight: ["freight", "freight per unit", "freight cost", "freight cost per unit"],
  fulfilment: ["fulfilment", "fulfillment", "fulfilment per unit", "fulfillment per unit", "fulfilment cost", "fulfillment cost"],
  marketplaceFeePercent: ["marketplace fee", "platform fee"],
  exchangeRate: ["exchange rate", "exchange rate inr per usd", "exchange rate inr per 1 usd", "inr per usd"],
  fxFeePercent: ["conversion fee", "fx fee"],
  returnRatePercent: ["returns rate"],
  vatRatePercent: ["vat rate"], // "VAT" alone is more often an amount
  customsValue: ["customs value"],
  dutyRatePercent: ["import duty rate", "customs duty rate"],
  otherCosts: ["other costs"],
  packaging: ["packaging"],
  insurance: ["insurance"],
  advertisingPerUnit: ["advertising"],
}

const CODES = ["inr", "usd", "gbp", "eur"]

/** "Marketplace fee (%)" -> "marketplace fee percent". */
export function plainName(header: string): string {
  return header
    .normalize("NFKC")
    .toLowerCase()
    .replace(/%/g, " percent ")
    .replace(/₹/g, " inr ")
    .replace(/£/g, " gbp ")
    .replace(/€/g, " eur ")
    .replace(/\$/g, " usd ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

const NAMES = new Map<string, ColumnKey>()
for (const method of ["IN_US_DDP", "GB_GB_SELLER_VAT"] as const) {
  for (const key of NUMERIC_KEYS) NAMES.set(plainName(labelFor(key, blankForm(method))), key)
}
for (const [key, names] of Object.entries(ALIASES)) for (const name of names) NAMES.set(name, key as ColumnKey)

const withoutWords = (name: string, drop: string[]) => name.split(" ").filter((word) => !drop.includes(word)).join(" ")

/** The field a column name stands for, and the currencies it mentions. Null when it is not known. */
export function recognise(header: string): { key: ColumnKey; currencies: string[] } | null {
  const name = plainName(header)
  const exact = NAMES.get(name)
  if (exact) return { key: exact, currencies: [] }
  const currencies = name.split(" ").filter((word) => CODES.includes(word))
  const amount = NAMES.get(withoutWords(name, CODES))
  if (amount && currencies.length > 0) {
    // "Marketplace fee (USD)" is an amount, not our percentage.
    const money = isNumeric(amount) && !isPercent(amount) && !isUnits(amount) && amount !== "exchangeRate"
    return money ? { key: amount, currencies: currencies.map((code) => code.toUpperCase()) } : null
  }
  const share = NAMES.get(withoutWords(name, ["percent", "pct"]))
  return share && isNumeric(share) && isPercent(share) ? { key: share, currencies: [] } : null
}

// ---------------------------------------------------------------- currencies

/** The currencies a field can be typed in. The first is used when the column name has none. Empty: not an amount. */
export function currenciesOf(key: NumericKey, method: SellingMethod): string[] {
  if (isPercent(key) || isUnits(key) || key === "exchangeRate") return []
  if (!isIndia(method)) return ["GBP"]
  if (key === "productCost") return ["INR"]
  return currencyKeyOf(key) ? ["INR", "USD"] : [sellingCurrency(method)]
}

// ---------------------------------------------------------------- matching a header row

export interface Column {
  index: number
  header: string
  key: ColumnKey | null
  /** Amounts: the currency the column is read in. */
  currency?: string
  /** How the numbers are read: "in INR", "as a percentage". */
  as?: string
  /** The name does not say so itself. */
  assumed?: boolean
  /** Why the column is not used. */
  reason?: string
}

export interface MatchedColumns {
  columns: Column[]
  /** Problems that stop the file from being calculated. */
  problems: string[]
}

/** The field's name without its explanation: "Selling price". */
export const shortLabel = (key: ColumnKey, form: FullForm): string =>
  key === "sku" ? "SKU" : key === "name" ? "Product name" : labelFor(key, form).replace(/ \(.*\)$/, "")

export function matchColumns(header: string[], form: FullForm): MatchedColumns {
  const method = form.method as SellingMethod
  const visible = visibleFields(form)
  const problems: string[] = []
  const columns = header.map((raw, index): Column => {
    const text = raw.trim()
    if (text === "") return { index, header: "", key: null, reason: "It has no name" }
    const found = recognise(text)
    if (!found) return { index, header: text, key: null, reason: "Name not recognised" }
    const { key, currencies } = found
    if (!isNumeric(key)) return { index, header: text, key }
    if (!visible.includes(key)) return { index, header: text, key: null, reason: "Not used for this way of selling" }
    const name = plainName(text)
    const allowed = currenciesOf(key, method)
    if (allowed.length === 0) {
      // "Marketplace fee" could also be an amount. "Return rate" could not.
      const said = !isPercent(key) || /\b(?:percent|pct|rate|share)\b/.test(name)
      return { index, header: text, key, ...(said ? {} : { as: "as a percentage", assumed: true }) }
    }
    if (key === "price" && (isIndia(method) ? /\bvat\b/ : /\b(?:without|sales)\b/).test(name)) {
      problems.push(`The column "${text}" does not fit this way of selling: the price must be ${isIndia(method) ? "in USD, without US sales tax" : "in GBP, including VAT"}.`)
    }
    const vat = key === "price" && !isIndia(method) ? ", including VAT" : ""
    const currency = currencies[0] ?? allowed[0]
    const as = `in ${currency}${vat}`
    if (currencies.length === 0) return { index, header: text, key, currency, as, assumed: isIndia(method) || (vat !== "" && !/\bvat\b/.test(name)) }
    if (currencies.length > 1 || !allowed.includes(currency)) {
      problems.push(`The column "${text}" is in ${currencies.join(" and ")}, but ${shortLabel(key, form)} must be in ${allowed.join(" or ")}.`)
    }
    return { index, header: text, key, currency, as, ...(vat !== "" && !/\bvat\b/.test(name) ? { assumed: true } : {}) }
  })

  const byKey = new Map<ColumnKey, Column[]>()
  for (const column of columns) if (column.key) byKey.set(column.key, [...(byKey.get(column.key) ?? []), column])
  for (const [key, same] of byKey) {
    if (same.length > 1) problems.push(`${same.length} columns hold ${shortLabel(key, form)}: ${same.map((c) => `"${c.header}"`).join(" and ")}. Keep one.`)
  }
  const missing = (["sku", ...rowKeysFor(form)] as ColumnKey[]).filter((key) => !byKey.has(key))
  if (missing.length > 0) {
    problems.push(`Missing ${missing.length === 1 ? "column" : "columns"}: ${missing.map((key) => templateHeader(key, form)).join(", ")}.`)
  }
  return { columns, problems }
}

export const countRecognised = (header: string[]) => header.filter((name) => recognise(name) !== null).length

// ---------------------------------------------------------------- the template

/** Every column name a file can use for this way of selling. */
export function usableColumns(form: FullForm): { needed: string[]; overrides: string[]; optional: string[] } {
  const needed = rowKeysFor(form)
  const overrides = sharedKeysFor(form)
  const optional = NUMERIC_KEYS.filter((key) => visibleFields(form).includes(key) && !needed.includes(key) && !overrides.includes(key))
  const names = (keys: NumericKey[]) => keys.map((key) => templateHeader(key, form))
  return { needed: ["SKU", ...names(needed)], overrides: names(overrides), optional: ["Product name", ...names(optional)] }
}

/** The column name the template uses: the field, and its currency or unit. */
export function templateHeader(key: ColumnKey, form: FullForm): string {
  if (!isNumeric(key)) return shortLabel(key, form)
  const method = form.method as SellingMethod
  if (key === "exchangeRate") return "Exchange rate (INR per USD)"
  if (key === "vatRatePercent") return "VAT rate (%)"
  if (isPercent(key)) return shortLabel(key, form).includes("%") ? shortLabel(key, form) : `${shortLabel(key, form)} (%)`
  if (isUnits(key)) return shortLabel(key, form)
  const price = key === "price" && !isIndia(method) ? "Selling price incl VAT" : shortLabel(key, form)
  return `${price} (${currenciesOf(key, method)[0]})`
}
