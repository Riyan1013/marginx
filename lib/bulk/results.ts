/** The answers of the bulk route: joined to their products, sorted, filtered and exported. Nothing is calculated here. */

import { type FullForm, type NumericKey, blankForm, exampleForm, inputKind, isIndia, isPercent } from "../costmodel/form"
import type { FullCostsResponse, SellingMethod } from "../costmodel/types"
import { type NumberStyle, formatNumber, plainNumber, readStoredNumber } from "../studio/number-input"
import { type ColumnKey, rowKeysFor, sharedKeysFor, shortLabel, templateHeader } from "./columns"
import { type CsvCell, type Separator, writeCsv } from "./csv"
import type { Product } from "./read"

export type Risk = "loses_money" | "at_risk" | "healthy"
export type Group = Risk | "error"
type Status = FullCostsResponse["result"]["status"]

/** One row as the server sends it (backend/finance/fullcosts/bulk/schemas.py). Money is a decimal string. */
export interface BulkAnswer {
  row: number
  risk: Risk | null
  result: { profit: string; status: Status; statusNote: string | null; marginPercent: string; breakEvenPrice: string | null } | null
  riskTest: { freight: string; exchangeRate: string | null; profit: string; status: Status; statusNote: string | null } | null
  errors: { field: string; message: string }[]
}

export interface ResultRow {
  product: Product
  group: Group
  errors: string[]
  result: BulkAnswer["result"]
  riskTest: BulkAnswer["riskTest"]
}

export const GROUP_LABELS: Record<Group, string> = { error: "Error", loses_money: "Loses money", at_risk: "At risk", healthy: "Healthy" }

/** What the labels mean, on the page and in the Excel file. */
export const GROUP_MEANINGS: Record<Group, string> = {
  loses_money: "A loss with today's figures.",
  at_risk: "No loss today, but no profit left in the risk test.",
  healthy: "A profit today and in the risk test.",
  error: "The row could not be calculated. The reason is in its notes.",
}

export const riskTestText = (method: SellingMethod) =>
  isIndia(method)
    ? "Every product is calculated twice: with your figures, and in a risk test where freight costs 50% more and the US dollar is 5% weaker against the rupee."
    : "Every product is calculated twice: with your figures, and in a risk test where fulfilment costs 50% more. UK sales have no separate freight cost, so fulfilment is tested instead. You are paid in GBP, so there is no currency change."

/** What to call a product: its name, or else its SKU or row. */
export const productTitle = ({ name, sku, row }: Product) => name || sku || `Row ${row}`

/** Every product keeps a row: with its figures, or with the reason there are none. */
export function joinResults(products: readonly Product[], answers: ReadonlyMap<number, BulkAnswer>): ResultRow[] {
  return products.map((product) => {
    const answer = answers.get(product.row)
    const failed = (errors: string[]): ResultRow => ({ product, group: "error", errors, result: null, riskTest: null })
    if (product.errors.length > 0 || !product.request) return failed(product.errors)
    if (!answer) return failed(["No answer came back for this row. Calculate again."])
    if (!answer.risk || !answer.result || !answer.riskTest) {
      return failed(answer.errors.map(({ field, message }) => (field === "" ? message : `${shortLabel(field as ColumnKey, product.form)}: ${message}`)))
    }
    return { product, group: answer.risk, errors: [], result: answer.result, riskTest: answer.riskTest }
  })
}

export type Counts = Record<Group, number>

export function countGroups(rows: readonly ResultRow[]): Counts {
  const counts: Counts = { loses_money: 0, at_risk: 0, healthy: 0, error: 0 }
  for (const row of rows) counts[row.group] += 1
  return counts
}

/** "500 products: 12 lose money, 31 at risk, 457 healthy, 0 errors". */
export function summaryText(rows: readonly ResultRow[]): string {
  const counts = countGroups(rows)
  return (
    `${rows.length} ${rows.length === 1 ? "product" : "products"}: ` +
    `${counts.loses_money} ${counts.loses_money === 1 ? "loses" : "lose"} money, ${counts.at_risk} at risk, ` +
    `${counts.healthy} healthy, ${counts.error} ${counts.error === 1 ? "error" : "errors"}`
  )
}

// ---------------------------------------------------------------- sorting and filtering

export type SortKey = "worst" | "row" | "sku" | "profit" | "margin" | "breakEven" | "tested"
export interface Sort {
  key: SortKey
  descending: boolean
}

const ORDER: Record<Group, number> = { error: 0, loses_money: 1, at_risk: 2, healthy: 3 }
const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" })

/** The figure a row is sorted by, or null when it has none. */
function figure(row: ResultRow, key: SortKey): number | null {
  if (key === "row") return row.product.row
  if (!row.result || !row.riskTest) return null
  if (key === "margin") return Number(row.result.marginPercent)
  if (key === "tested") return Number(row.riskTest.profit)
  if (key === "breakEven") return row.result.breakEvenPrice === null ? null : Number(row.result.breakEvenPrice)
  return Number(row.result.profit)
}

/**
 * Worst first: errors, then losses by today's profit, then the others by their
 * profit in the risk test. Rows without the chosen figure always come last.
 */
export function sortRows(rows: readonly ResultRow[], { key, descending }: Sort): ResultRow[] {
  const turn = descending ? -1 : 1
  return [...rows].sort((a, b) => {
    const byRow = a.product.row - b.product.row
    if (key === "worst") {
      const byGroup = ORDER[a.group] - ORDER[b.group]
      if (byGroup !== 0) return byGroup * turn
      const by = a.group === "loses_money" ? "profit" : "tested"
      return ((figure(a, by) ?? 0) - (figure(b, by) ?? 0)) * turn || byRow
    }
    if (key === "sku") return names.compare(a.product.sku, b.product.sku) * turn || byRow
    const [x, y] = [figure(a, key), figure(b, key)]
    if (x === null || y === null) return x === y ? byRow : x === null ? 1 : -1
    return (x - y) * turn || byRow
  })
}

export function filterRows(rows: readonly ResultRow[], group: Group | "all", search: string): ResultRow[] {
  const wanted = search.trim().toLowerCase()
  return rows.filter(
    (row) =>
      (group === "all" || row.group === group) &&
      (wanted === "" || row.product.sku.toLowerCase().includes(wanted) || row.product.name.toLowerCase().includes(wanted)),
  )
}

// ---------------------------------------------------------------- files to download

/** A decimal string from the server in the file's number format, with no grouping. */
const exported = (value: string, style: NumberStyle): CsvCell => ({ number: style === "dot" ? value : value.replace(".", ",") })
const text = (value: string): CsvCell => ({ text: value })

/** What is worth knowing about a row besides its figures. */
export const notesOf = ({ result, product }: ResultRow): string[] =>
  [result?.statusNote, result?.breakEvenPrice === null ? "No price covers these costs." : null, ...product.notes].filter((note): note is string => Boolean(note))

/** Fees that only a file can set. They get a column when a product uses them. */
const FILE_FEES = ["marketplaceFeePerOrder", "paymentFeePerOrder", "unitsPerOrder", "brokeragePerShipment", "unitsPerShipment", "feeRefundPercent"] as const satisfies readonly NumericKey[]

/** The exchange rate and fees to show for each product. */
export function usedKeys(rows: readonly ResultRow[]): NumericKey[] {
  if (rows.length === 0) return []
  const shared = sharedKeysFor(blankForm(rows[0].product.form.method))
  const first = shared.filter((key) => key === "exchangeRate")
  return [...first, ...shared.filter((key) => key !== "exchangeRate"), ...FILE_FEES.filter((key) => rows.some((row) => usedValue(row, key) !== ""))]
}

/** The value that was sent for a calculated product, as a plain decimal. "" when there was none. */
export const usedValue = ({ product, result }: ResultRow, key: NumericKey): string => (result ? String(product.request?.[key] ?? "") : "")

/** "Marketplace fee used (%)". */
export const usedLabel = (key: NumericKey, rows: readonly ResultRow[]): string =>
  templateHeader(key, blankForm(rows[0].product.form.method)).replace(/ \(|$/, (end) => ` used${end}`)

/** The column that names them. */
export const OWN_COLUMN = "Fees and rates from your file"

/** Which of these values the file set for this product. The others are the shared values. */
export const ownLabels = ({ product }: ResultRow, keys: readonly NumericKey[]): string =>
  keys.filter((key) => product.own[key] !== undefined).map((key) => shortLabel(key, product.form)).join(", ") || "None"

/** Every row, worst first, in the separator and number format of the file that was uploaded. */
export function exportResults(rows: readonly ResultRow[], currency: string, style: NumberStyle, separator: Separator): string {
  const keys = usedKeys(rows)
  const header = [
    "SKU", "Product name", "Row in your file", "Result", `Profit now (${currency})`, "Margin now (%)",
    `Break-even price (${currency})`, `Profit in risk test (${currency})`, "Errors", "Notes",
    ...keys.map((key) => usedLabel(key, rows)), OWN_COLUMN,
  ].map(text)
  const body = sortRows(rows, { key: "worst", descending: false }).map((row) => {
    const { product, group, errors, result, riskTest } = row
    return [
      text(product.sku),
      text(product.name),
      { number: String(product.row) },
      text(GROUP_LABELS[group]),
      result ? exported(result.profit, style) : text(""),
      result ? exported(result.marginPercent, style) : text(""),
      result?.breakEvenPrice ? exported(result.breakEvenPrice, style) : text(""),
      riskTest ? exported(riskTest.profit, style) : text(""),
      text(errors.join(" ")),
      text(notesOf(row).join(" ")),
      ...keys.map((key) => (usedValue(row, key) === "" ? text("") : exported(usedValue(row, key), style))),
      text(result ? ownLabels(row, keys) : ""),
    ]
  })
  return writeCsv([header, ...body], separator)
}

const SECOND_EXAMPLE: Partial<Record<NumericKey, string>> = {
  price: "45", productCost: "900", freight: "380", customsValue: "30", dutyRatePercent: "8", fulfilment: "3.2", marketplaceFeePercent: "15",
}
const SECOND_EXAMPLE_UK: Partial<Record<NumericKey, string>> = { ...SECOND_EXAMPLE, price: "36", productCost: "9.5" }

/**
 * The template for one way of selling: clear names and two example rows. The
 * first leaves the shared columns blank, the second overrides one of them.
 */
export function templateCsv(form: FullForm, today: string, style: NumberStyle): string {
  const method = form.method as SellingMethod
  const own = rowKeysFor(form)
  const shared = sharedKeysFor(form)
  const first = exampleForm(method, today).text
  const second = isIndia(method) ? SECOND_EXAMPLE : SECOND_EXAMPLE_UK
  const cell = (stored: string | undefined, key: NumericKey): CsvCell => {
    const value = stored ? readStoredNumber(stored) : null
    return value === null ? text("") : { number: plainNumber(value, inputKind(key), style) }
  }
  return writeCsv(
    [
      [text("SKU"), text("Product name"), ...[...own, ...shared].map((key) => text(templateHeader(key, form)))],
      [text("WALLET-01"), text("Leather wallet"), ...own.map((key) => cell(first[key], key)), ...shared.map(() => text(""))],
      [text("SCARF-02"), text("Cotton scarf"), ...own.map((key) => cell(second[key], key)), ...shared.map((key) => cell(second[key], key))],
    ],
    style === "dot" ? "," : ";",
  )
}

/** A value from the file as the page shows it, in the number format chosen for the app. */
export function shownValue(stored: string | undefined, key: NumericKey, style: NumberStyle): string {
  const value = stored === undefined ? null : readStoredNumber(stored)
  return value === null ? "" : `${formatNumber(value, inputKind(key), style)}${isPercent(key) ? "%" : ""}`
}
