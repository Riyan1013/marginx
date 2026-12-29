/**
 * A CSV file as products for the Full costs route. Two steps:
 *
 *   openFile   text -> separator, matched columns, number format, problems
 *   readRows   the same file, in one number format, with the shared values
 *
 * Numbers go through the same reader and the same request builder as the
 * single Full costs form. One number format is used for the whole file: a cell
 * clearly written the other way is an error, never read on its own terms.
 * No financial calculation happens here.
 */

import {
  type FullForm,
  type NumericKey,
  buildFullRequest,
  currencyKeyOf,
  inputKind,
  isPercent,
} from "../costmodel/form"
import type { FullCostsRequest, SellingMethod } from "../costmodel/types"
import { type NumberStyle, fieldState, readNumber, readStoredNumber } from "../studio/number-input"
import { type Column, type ColumnKey, countRecognised, isShared, matchColumns, shortLabel } from "./columns"
import { type CsvRow, type Separator, detectSeparator, isBlankRow, parseCsv, unsafeText } from "./csv"

export const MAX_PRODUCTS = 500
const MAX_CELL = 200

// ---------------------------------------------------------------- the number format

export interface FormatEvidence {
  /** Cells that can only be 1,234.56 or only 1.234,56, with the first of each. */
  dot: { count: number; example?: string; row?: number }
  comma: { count: number; example?: string; row?: number }
  /**
   * Cells such as "1,234" that could be either, by the format in which they
   * make sense: an amount is 1234 rather than 1.234, a rate or percentage is
   * 1.234 rather than 1234.
   */
  likelyDot: UnclearCells
  likelyComma: UnclearCells
}
export interface UnclearCells { count: number; example?: string; row?: number; asDot?: number; asComma?: number }

const noEvidence = (): FormatEvidence => ({ dot: { count: 0 }, comma: { count: 0 }, likelyDot: { count: 0 }, likelyComma: { count: 0 } })

/**
 * The file's number format, or null when the user has to say: nothing is
 * clear, or some cells point the other way. One mistyped "36,50" must not turn
 * every "1,680" in the file into 1.68.
 */
export function formatOf({ dot, comma, likelyDot, likelyComma }: FormatEvidence): NumberStyle | null {
  if (dot.count + comma.count === 0) return likelyDot.count + likelyComma.count === 0 ? "dot" : null // no separators: both read the same
  if (dot.count > 0) return comma.count + likelyComma.count > 0 ? null : "dot"
  return likelyDot.count > 0 ? null : "comma"
}

function gatherEvidence(rows: CsvRow[], columns: Column[]): FormatEvidence {
  const found = noEvidence()
  for (const row of rows) {
    if (row.problem) continue
    for (const { index, key } of columns) {
      if (!isNumericColumn(key)) continue
      const text = numberText(row.cells[index] ?? "", key)
      const reading = readNumber(text, inputKind(key), "dot")
      if (reading.kind !== "number") continue
      if (reading.alternative !== null) {
        const rate = isPercent(key) || key === "exchangeRate"
        const side = reading.value > reading.alternative !== rate ? found.likelyDot : found.likelyComma
        if (side.count === 0) Object.assign(side, { example: text, row: row.number, asDot: reading.value, asComma: reading.alternative })
        side.count += 1
      } else if (reading.written) {
        const side = found[reading.written]
        if (side.count === 0) Object.assign(side, { example: text, row: row.number })
        side.count += 1
      }
    }
  }
  return found
}

const isNumericColumn = (key: ColumnKey | null): key is NumericKey => key !== null && key !== "sku" && key !== "name"

/** "12%" is 12 in a percentage column. Any other sign stays, and is refused. */
const numberText = (cell: string, key: NumericKey) => (isPercent(key) ? cell.trim().replace(/\s*%$/, "") : cell.trim())

// ---------------------------------------------------------------- opening a file

export interface OpenedFile {
  method: SellingMethod
  separator: Separator | null
  headerRow: number
  columns: Column[]
  /** The product rows; blank rows are left out and listed. */
  rows: CsvRow[]
  blankRows: number[]
  evidence: FormatEvidence
  /** The format found, or null: ask. */
  format: NumberStyle | null
  /** Problems with the file as a whole. Nothing is calculated until they are gone. */
  problems: string[]
}

export function openFile(text: string, form: FullForm): OpenedFile {
  const method = form.method as SellingMethod
  const separator = detectSeparator(text, countRecognised)
  const nothing: OpenedFile = {
    method, separator, headerRow: 1, columns: [], rows: [], blankRows: [],
    evidence: noEvidence(), format: null, problems: [],
  }
  if (!separator) {
    return { ...nothing, problems: ["The first row does not hold column names separated by commas, semicolons or tabs."] }
  }
  const { rows: all, unclosedQuoteAt } = parseCsv(text, separator)
  if (unclosedQuoteAt !== null) {
    return { ...nothing, problems: [`A quote opened in row ${unclosedQuoteAt} is never closed, so the rows after it cannot be read.`] }
  }
  const at = all.findIndex((row) => !isBlankRow(row))
  const header = all[at]
  if (header.problem) return { ...nothing, headerRow: header.number, problems: [`Row ${header.number}, the column names: ${header.problem}`] }
  if (countRecognised(header.cells) === 0) {
    return { ...nothing, headerRow: header.number, problems: [`Row ${header.number} does not hold column names we recognise. The first row must name the columns, as in the template.`] }
  }

  const { columns, problems } = matchColumns(header.cells, form)
  const after = all.slice(at + 1)
  const rows = after.filter((row) => !isBlankRow(row))
  // Blank rows at the very end are how spreadsheets save a file, so they are not worth a word.
  const last = rows.at(-1)?.number ?? 0
  const blankRows = after.filter((row) => isBlankRow(row) && row.number < last).map((row) => row.number)
  if (rows.length === 0) problems.push("There are no products under the column names.")
  if (rows.length > MAX_PRODUCTS) {
    problems.push(`This file has ${rows.length.toLocaleString("en-US")} products. The limit is ${MAX_PRODUCTS}, so split it into smaller files. Nothing was left out or calculated.`)
  }
  const evidence = gatherEvidence(rows, columns)
  return { method, separator, headerRow: header.number, columns, rows, blankRows, evidence, format: formatOf(evidence), problems }
}

// ---------------------------------------------------------------- reading the rows

export interface Product {
  row: number
  sku: string
  name: string
  /** What is sent, or null when the row has errors. */
  request: FullCostsRequest | null
  /** The row as a Full costs form: the shared values with the file's own on top. */
  form: FullForm
  /** Stored text of the values that came from the file. */
  own: Partial<Record<NumericKey, string>>
  /** Shared fields with no value here or in the shared values. Each one is also in `errors`. */
  missing: NumericKey[]
  errors: string[]
  notes: string[]
}

export interface ReadFile {
  products: Product[]
  /** Worth checking, but nothing is stopped by it. */
  warnings: string[]
}

/** Quotes a cell in a message, kept short. */
const quoted = (text: string) => `"${text.length > 30 ? `${text.slice(0, 30)}…` : text}"`
const STYLE_EXAMPLE: Record<NumberStyle, string> = { dot: "1,234.56", comma: "1.234,56" }

/** Month names as Excel writes them, in English and German. */
const MONTH = "(?:jan|feb|m[aä]r|apr|ma[yi]|jun|jul|aug|sep|o[ck]t|nov|de[cz])"
const DATE = new RegExp(`^\\d{1,2}[-/. ]+${MONTH}|^${MONTH}\\p{L}*[-/. ]+\\d`, "iu")

function numberProblem(text: string, key: NumericKey): string {
  if (DATE.test(text)) return "looks like a date. Excel may have changed the number"
  if (text.startsWith("#")) return "is an error from the spreadsheet"
  if (/[$£€₹]|^[A-Z]{3}\s?\d|\d\s?[A-Z]{3}$/.test(text) || /\b(?:usd|inr|gbp|eur|rs)\b/i.test(text)) return "has a currency in it. Put only the number in the cell"
  if (text.includes("%") && !isPercent(key)) return "is a percentage, but this column needs an amount"
  if (/^-?\d[\d.,]*e[+-]?\d+$/i.test(text)) return "is in scientific notation. Write the number in full"
  return "is not a number we can read"
}

/** One cell in the file's number format: its stored text, or what is wrong with it. */
function readCell(cell: string, key: NumericKey, style: NumberStyle): { stored: string; error?: string; note?: string } {
  const text = numberText(cell, key)
  const kind = inputKind(key)
  const reading = readNumber(text, kind, style)
  if (reading.kind === "empty" && cell.trim() === "") return { stored: "" }
  if (reading.kind === "empty") return { stored: "", error: `${quoted(cell.trim())} has no number in it` }
  if (reading.kind === "invalid") return { stored: "", error: `${quoted(cell.trim())} ${numberProblem(cell.trim(), key)}` }
  if (/^[-\u2212]/.test(text)) return { stored: "", error: `${quoted(text)} is negative. Use 0 or more` }
  if (reading.written !== null && reading.written !== style) {
    return { stored: "", error: `${quoted(text)} does not fit the number format of this file (${STYLE_EXAMPLE[style]})` }
  }
  const { stored } = fieldState("", { text, editing: false }, kind, style)
  const kept = readStoredNumber(stored)
  if (kept === 0 && reading.value !== 0) return { stored: "", error: `${quoted(text)} is too small to use` }
  return kept === reading.value ? { stored } : { stored, note: `rounded to ${stored.replace(/,/g, "")}` }
}

/**
 * A quote in the wrong place makes one value swallow the lines after it, up to
 * the next quote. Then the row has the wrong number of values, or the value
 * holds as many separators as whole rows would. A name with a line break in it
 * does neither.
 */
function swallowedLines(row: CsvRow, width: number, separator: Separator | null): boolean {
  if (!row.lines || !separator) return false
  if (row.problem || row.cells.length !== width) return true
  return row.cells.some((cell) => {
    const breaks = cell.split(/\r\n|\r|\n/).length - 1
    return breaks > 0 && cell.split(separator).length - 1 >= breaks * (width - 1)
  })
}

const list = (rows: number[], most = 8) =>
  rows.length > most ? `${rows.slice(0, most).join(", ")} and ${rows.length - most} more` : rows.join(", ")

/**
 * Every row, read in one number format. `form` holds the shared values as
 * stored text. A row with a problem keeps its place, with the reasons.
 */
export function readRows(file: OpenedFile, form: FullForm, style: NumberStyle): ReadFile {
  const width = file.columns.length
  const skuAt = file.columns.find((column) => column.key === "sku")?.index ?? -1
  const nameAt = file.columns.find((column) => column.key === "name")?.index ?? -1
  const numeric = file.columns.filter((column): column is Column & { key: NumericKey } => isNumericColumn(column.key))
  // A value past the last named column, or one cell too many even if it is blank: the row may be out of step.
  const named = file.columns.reduce((last, column) => (column.header === "" ? last : column.index + 1), 0)
  const hasExtra = (row: CsvRow) => row.cells.length > width || row.cells.slice(named).some((cell) => cell.trim() !== "")
  const shifted = file.rows.filter((row) => !row.problem && hasExtra(row))
  const short: number[] = []

  const products = file.rows.map((row): Product => {
    const label = (at: number) => unsafeText((row.cells[at] ?? "").trim()).slice(0, MAX_CELL)
    const rowForm: FullForm = { ...form, text: { ...form.text } }
    const product: Product = { row: row.number, sku: label(skuAt), name: label(nameAt), request: null, form: rowForm, own: {}, missing: [], errors: [], notes: [] }
    if (swallowedLines(row, width, file.separator) && row.lines) {
      product.errors.push(`A quoted value here runs over lines ${row.lines[0]} to ${row.lines[1]} of the file, so a quote is probably missing or extra. The products on those lines were not read.`)
      return product
    }
    if (row.problem) {
      product.errors.push(row.problem)
      return product
    }
    if (hasExtra(row)) {
      product.errors.push(`${row.cells.length > width ? `This row has ${row.cells.length} values, but there are ${width} columns.` : "This row has a value under a column with no name."} ${file.separator === "," ? "Put quotes round values with a comma in them, such as \"36,50\"." : "Check for a separator inside a value."}`)
      return product
    }
    if (row.cells.length < width) {
      if (shifted.length > 0) {
        // Other rows have too many values, so a short one may be out of step as well.
        product.errors.push(`This row has ${row.cells.length} values, but there are ${width} columns.`)
        return product
      }
      short.push(row.number)
    }

    const bad = new Set<string>()
    for (const { index, key, currency } of numeric) {
      const cell = row.cells[index] ?? ""
      const read = readCell(cell, key, style)
      if (read.error) {
        product.errors.push(`${shortLabel(key, form)}: ${read.error}.`)
        bad.add(key)
      }
      if (read.note) product.notes.push(`${shortLabel(key, form)} ${read.note}.`)
      if (read.stored === "") continue // blank: the shared value stays
      rowForm.text[key] = read.stored
      product.own[key] = read.stored
      const currencyKey = currencyKeyOf(key)
      if (currencyKey && currency) rowForm[currencyKey] = currency as "INR" | "USD"
      if (key === "exchangeRate") {
        // The file's own rate: not the reference rate, and its date is not known.
        delete rowForm.rateOrigin
        rowForm.rateEnteredOn = ""
      }
    }

    const built = buildFullRequest(rowForm, { values: rowForm.text, inputErrors: {} })
    if (built.kind === "missing" || built.kind === "invalid") {
      for (const key of built.missing as NumericKey[]) {
        if (bad.has(key)) continue
        if (isShared(key)) product.missing.push(key)
        product.errors.push(isShared(key) ? `${shortLabel(key, form)}: not in this row, and no shared value is set.` : `${shortLabel(key, form)}: missing. Write 0 if there is none.`)
      }
    }
    if (built.kind === "invalid") for (const [key, message] of Object.entries(built.errors)) product.errors.push(`${shortLabel(key as NumericKey, form)}: ${message}.`)
    if (built.kind === "empty") product.errors.push("This row has no figures.")
    if (built.kind === "ok" && product.errors.length === 0) product.request = built.request
    if (/^\d(?:[.,]\d+)?e\+\d+$/i.test(product.sku)) product.notes.push("Excel may have shortened this SKU. Format the column as text.")
    return product
  })

  return { products, warnings: [...fileWarnings(file, products, short, shifted), ...duplicateSkus(products)] }
}

function fileWarnings(file: OpenedFile, products: Product[], short: number[], shifted: CsvRow[]): string[] {
  const warnings: string[] = []
  const rowWord = (count: number) => (count === 1 ? "Row" : "Rows")
  if (file.blankRows.length > 0) warnings.push(`${rowWord(file.blankRows.length)} ${list(file.blankRows)} ${file.blankRows.length === 1 ? "is" : "are"} blank and not counted.`)
  if (shifted.length > 0) {
    warnings.push(`${rowWord(shifted.length)} ${list(shifted.map((row) => row.number))} ${shifted.length === 1 ? "has" : "have"} more values than columns. This usually means a value holds an unquoted ${file.separator === ";" ? "semicolon" : file.separator === "," ? "comma, such as 36,50" : "tab"}. Check the other rows too.`)
  }
  if (short.length > 0) warnings.push(`${rowWord(short.length)} ${list(short)} ${short.length === 1 ? "is" : "are"} shorter than the column names. The missing values were read as blank.`)
  for (const { key, header } of file.columns) {
    if (!isNumericColumn(key) || (!isPercent(key) && key !== "exchangeRate")) continue
    const small = products.filter((product) => {
      const value = readStoredNumber(product.own[key] ?? "") ?? 0
      return value > 0 && value < 1
    })
    if (small.length === 0) continue
    const where = `"${header}" is below 1${isPercent(key) ? "%" : ""} in ${small.length === 1 ? "row" : "rows"} ${list(small.map((product) => product.row))}.`
    warnings.push(isPercent(key) ? `${where} If 0.12 means 12%, write 12 instead.` : `${where} The rate must be INR for 1 USD, such as 84.`)
  }
  const assumed = file.columns.filter((column) => column.assumed)
  if (assumed.length > 0) {
    warnings.push(`We assumed how to read ${assumed.map(({ header, as }) => `"${header}" (${as})`).join(", ")}. If that is wrong, say it in the column name, as the template does.`)
  }
  return warnings
}

function duplicateSkus(products: Product[]): string[] {
  const rowsBySku = new Map<string, Product[]>()
  for (const product of products) {
    if (product.sku === "") {
      product.notes.push("This row has no SKU.")
      continue
    }
    const same = rowsBySku.get(product.sku.toLowerCase())
    if (same) same.push(product)
    else rowsBySku.set(product.sku.toLowerCase(), [product])
  }
  const repeated = [...rowsBySku.values()].filter((same) => same.length > 1)
  for (const same of repeated) {
    for (const product of same) product.notes.push(`Same SKU as row ${list(same.filter((other) => other !== product).map((other) => other.row), 3)}.`)
  }
  if (repeated.length === 0) return []
  const named = repeated.slice(0, 3).map((same) => `${same[0].sku} (rows ${list(same.map((product) => product.row), 4)})`)
  const more = repeated.length > 3 ? `, and ${repeated.length - 3} more` : ""
  return [`${repeated.length === 1 ? "One SKU appears" : `${repeated.length} SKUs appear`} more than once: ${named.join(", ")}${more}. Each row is calculated on its own.`]
}
