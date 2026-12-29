/**
 * The results as an Excel workbook, written here without a package. Loaded only
 * when someone exports. Only one fixed layout is written and nothing is read, so
 * this stays small: text -> XML parts -> an uncompressed ZIP file.
 *
 * Every figure comes from the server's answers. The one subtraction, "Change in
 * risk test", is an Excel formula; its stored value is for Protected View.
 */

import { type FullForm, type NumericKey, NOTICE, SELLING_METHODS, fullRateOrigin, isIndia, isPercent, isUnits, longDate, sellingCurrency } from "../costmodel/form"
import type { SellingMethod } from "../costmodel/types"
import { originText } from "../studio/rates"
import { sharedKeysFor, shortLabel } from "./columns"
import {
  type Group, type ResultRow, GROUP_LABELS, GROUP_MEANINGS, OWN_COLUMN, countGroups, notesOf, ownLabels, productTitle, riskTestText, sortRows, usedKeys, usedLabel, usedValue,
} from "./results"

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
/** Rows in "Needs attention first" and products in the chart. */
const TOP = 10

// ---------------------------------------------------------------- text and numbers

/** The most characters Excel keeps in one cell. */
const MAX_TEXT = 32_767

/** Without the characters that XML does not allow (half of an emoji too), and cut to one cell. */
const allowed = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .slice(0, MAX_TEXT)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Surrogate}/gu, "")

/**
 * Text as XML. Every text in the workbook goes through here. "_x0041_" is
 * protected, because Excel would read it as a coded "A".
 */
export function xmlText(text: string): string {
  return allowed(text)
    .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** A decimal as Excel stores it. Anything else must fail, never end up as text in a figure's place. */
function xmlNumber(value: string): string {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error("not a plain number")
  return Number(value) === 0 ? "0" : value
}

/** "12.5" percent is 0.125 in Excel. The point moves in the text, so nothing is rounded. */
export function asFraction(percent: string): string {
  const [whole, digits = ""] = percent.replace("-", "").split(".")
  const all = whole.padStart(3, "0") + digits
  const at = all.length - digits.length - 2
  return `${percent.startsWith("-") ? "-" : ""}${all.slice(0, at)}.${all.slice(at)}`
}

/** What Excel's ROUND(test - now, 2) gives for two amounts in cents. */
const change = (now: string, test: string) => ((Math.round(Number(test) * 100) - Math.round(Number(now) * 100)) / 100).toFixed(2)

/** Days since 1900 as Excel counts them. */
const serial = (iso: string) => String(Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + 25_569)

// ---------------------------------------------------------------- looks

const NAVY = "16213A"
const INK = "1F2937"
const LINE = "E5E7EB"
const LOOK: Record<Group, { ink: string; fill: string }> = {
  loses_money: { ink: "9F1D12", fill: "FDE4E1" },
  at_risk: { ink: "8A5200", fill: "FFF1CF" },
  healthy: { ink: "0F6B3A", fill: "DDF5E6" },
  error: { ink: "4B5563", fill: LINE },
}

interface Look {
  size?: number
  bold?: boolean
  ink?: string
  fill?: string
  /** A line under the cell, or white lines beside a tile. */
  border?: "line" | "tile"
  format?: string
  right?: boolean
  indent?: number
  wrap?: boolean
  /** Stays text when someone edits the cell, even if it starts with "=". */
  literal?: boolean
}

/** Collects the looks that are used, and writes styles.xml. */
class Styles {
  private readonly lists = { font: [`<font><sz val="10"/><color rgb="FF${INK}"/><name val="Arial"/><family val="2"/></font>`], fill: ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], border: ["<border><left/><right/><top/><bottom/><diagonal/></border>"], format: [] as string[], xf: ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'] }

  private at(list: keyof Styles["lists"], xml: string): number {
    const found = this.lists[list].indexOf(xml)
    return found >= 0 ? found : this.lists[list].push(xml) - 1
  }

  id(look: Look): number {
    const font = this.at("font", `<font>${look.bold ? "<b/>" : ""}<sz val="${look.size ?? 10}"/><color rgb="FF${look.ink ?? INK}"/><name val="Arial"/><family val="2"/></font>`)
    const fill = look.fill ? this.at("fill", `<fill><patternFill patternType="solid"><fgColor rgb="FF${look.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0
    const white = '<color rgb="FFFFFFFF"/>'
    const border =
      look.border === "line" ? this.at("border", `<border><left/><right/><top/><bottom style="thin"><color rgb="FF${LINE}"/></bottom><diagonal/></border>`)
      : look.border === "tile" ? this.at("border", `<border><left style="thick">${white}</left><right style="thick">${white}</right><top/><bottom/><diagonal/></border>`)
      : 0
    const format = look.format === "@" ? 49 : look.format ? 164 + this.at("format", look.format) : 0
    const alignment = `<alignment horizontal="${look.right ? "right" : "left"}" vertical="center"${look.wrap ? ' wrapText="1"' : ""}${look.indent ? ` indent="${look.indent}"` : ""}/>`
    return this.at("xf", `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${look.literal ? ' quotePrefix="1"' : ""} applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${alignment}</xf>`)
  }

  xml(): string {
    const { font, fill, border, format, xf } = this.lists
    const list = (name: string, items: string[]) => (items.length > 0 ? `<${name} count="${items.length}">${items.join("")}</${name}>` : "")
    const marks = GROUPS.map((group) => `<dxf><font><b/><color rgb="FF${LOOK[group].ink}"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF${LOOK[group].fill}"/><bgColor rgb="FF${LOOK[group].fill}"/></patternFill></fill></dxf>`)
    return `<styleSheet xmlns="${MAIN}">${list("numFmts", format.map((code, n) => `<numFmt numFmtId="${164 + n}" formatCode="${xmlText(code)}"/>`))}${list("fonts", font)}${list("fills", fill)}${list("borders", border)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list("cellXfs", xf)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${list("dxfs", marks)}</styleSheet>`
  }
}

const GROUPS: readonly Group[] = ["loses_money", "at_risk", "healthy", "error"]

const symbolFormat = (currency: string) => (currency === "GBP" ? "[$£-809]" : "[$$-409]")
/** The currency is fixed in the format; the separators are those of the reader's computer. */
const moneyFormat = (currency: string) => `${symbolFormat(currency)}#,##0.00;[Red]-${symbolFormat(currency)}#,##0.00`
/** A typed fee can be smaller than a cent: 0.004 must not look like 0.00. */
const feeFormat = (currency: string) => `${symbolFormat(currency)}#,##0.00####`
const MARGIN_FORMAT = "0.00%;[Red]-0.00%"
const PERCENT_FORMAT = "0.00####%"
const RATE_FORMAT = "0.00##########"

const TITLE: Look = { size: 20, bold: true, ink: NAVY }
const QUIET: Look = { ink: "6B7280" }
const HEADING: Look = { size: 13, bold: true, ink: NAVY }
const HEAD: Look = { bold: true, ink: "FFFFFF", fill: NAVY, wrap: true }
const BODY: Look = { border: "line" }
const LITERAL: Look = { ...BODY, literal: true }

// ---------------------------------------------------------------- sheets

type Value = { text: string } | { number: string } | { formula: string; number: string } | null
interface Cell {
  value: Value
  look: Look
}
const text = (value: string, look: Look = LITERAL): Cell => ({ value: { text: value }, look })
const number = (value: string, look: Look): Cell => ({ value: { number: value }, look: { ...look, right: look.right ?? true } })
const blank = (look: Look = BODY): Cell => ({ value: null, look })

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

const letter = (column: number): string => (column > 26 ? letter(Math.floor((column - 1) / 26)) : "") + String.fromCharCode(65 + ((column - 1) % 26))

/** The rows of one sheet, written from the top down. */
class Sheet {
  private rows = ""
  last = 0
  private readonly styles: Styles

  constructor(styles: Styles) {
    this.styles = styles
  }

  /** Writes a row, `cells` starting at column `from`, and gives its number. With `fit`, Excel may change the height. */
  add(cells: readonly Cell[], { from = 2, height = 21, skip = 0, fit = false }: { from?: number; height?: number; skip?: number; fit?: boolean } = {}): number {
    const row = this.last + 1 + skip
    const xml = cells.map(({ value, look }, n) => {
      const start = `<c r="${letter(from + n)}${row}" s="${this.styles.id(look)}"`
      if (!value || ("text" in value && allowed(value.text) === "")) return `${start}/>`
      if ("text" in value) return `${start} t="inlineStr"><is><t xml:space="preserve">${xmlText(value.text)}</t></is></c>`
      return `${start}>${"formula" in value ? `<f>${xmlText(value.formula)}</f>` : ""}<v>${xmlNumber(value.number)}</v></c>`
    })
    this.rows += `<row r="${row}" ht="${height}"${fit ? "" : ' customHeight="1"'}>${xml.join("")}</row>`
    this.last = row
    return row
  }

  xml({ widths, view = "", after = "", landscape = true, onePage = false }: { widths: number[]; view?: string; after?: string; landscape?: boolean; onePage?: boolean }): string {
    const columns = widths.map((width, n) => `<col min="${n + 1}" max="${n + 1}" width="${width}" customWidth="1"/>`).join("")
    const [beforeMargins, afterSetup = ""] = after.split("|")
    return `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${view}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15" customHeight="1"/><cols>${columns}</cols><sheetData>${this.rows}</sheetData>${beforeMargins}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${landscape ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="${onePage ? 1 : 0}"/>${afterSetup}</worksheet>`
  }
}

/** Colours the result labels in a range, also after sorting. */
const labelColours = (range: string) =>
  `<conditionalFormatting sqref="${range}">${GROUPS.map((group, n) => `<cfRule type="cellIs" dxfId="${n}" priority="${n + 1}" operator="equal"><formula>"${GROUP_LABELS[group]}"</formula></cfRule>`).join("")}</conditionalFormatting>`

export interface Exported {
  rows: readonly ResultRow[]
  /** The shared values the results were calculated with. */
  shared: FullForm
  /** The day they were calculated (YYYY-MM-DD). */
  date: string
}

function productsSheet(styles: Styles, rows: readonly ResultRow[], currency: string): { xml: string; range: string } {
  const sheet = new Sheet(styles)
  const money: Look = { ...BODY, format: moneyFormat(currency) }
  const figure = (value: string | null | undefined, look: Look) => (value === null || value === undefined ? blank() : number(value, look))
  const keys = usedKeys(rows)
  const used = (key: NumericKey) => (row: ResultRow) => {
    const value = usedValue(row, key)
    if (value === "") return blank()
    if (isPercent(key)) return number(asFraction(value), { ...BODY, format: PERCENT_FORMAT })
    if (key === "exchangeRate") return number(value, { ...BODY, format: RATE_FORMAT })
    return number(value, isUnits(key) ? BODY : { ...BODY, format: feeFormat(currency) })
  }
  const columns: { name: string; width: number; left?: boolean; cell: (row: ResultRow, at: number) => Cell }[] = [
    { name: "Result", width: 15, left: true, cell: (row) => text(GROUP_LABELS[row.group], { ...BODY, bold: true }) },
    { name: "SKU", width: 20, left: true, cell: (row) => text(row.product.sku, { ...LITERAL, format: "@" }) },
    { name: "Product", width: 32, left: true, cell: (row) => text(row.product.name) },
    { name: "Profit now", width: 14, cell: (row) => figure(row.result?.profit, money) },
    { name: "Margin now", width: 13, cell: (row) => figure(row.result && asFraction(row.result.marginPercent), { ...BODY, format: MARGIN_FORMAT }) },
    { name: "Break-even price", width: 14, cell: (row) => (row.result && row.result.breakEvenPrice === null ? text("None", { ...BODY, right: true }) : figure(row.result?.breakEvenPrice, money)) },
    { name: "Profit in risk test", width: 15, cell: (row) => figure(row.riskTest?.profit, money) },
    {
      name: "Change in risk test", width: 15,
      cell: ({ result, riskTest }, at) => (result && riskTest ? { value: { formula: `ROUND(G${at}-D${at},2)`, number: change(result.profit, riskTest.profit) }, look: { ...money, right: true } } : blank()),
    },
    ...keys.map((key) => ({ name: usedLabel(key, rows).replace(" (%)", ""), width: 15, cell: used(key) })),
    { name: OWN_COLUMN, width: 30, left: true, cell: (row) => (row.result ? text(ownLabels(row, keys), { ...LITERAL, indent: 1 }) : blank()) },
    { name: "Row in your file", width: 11, cell: (row) => number(String(row.product.row), BODY) },
    { name: "Notes", width: 60, left: true, cell: (row) => text([...row.errors, ...notesOf(row), ...(row.riskTest?.statusNote ? [`Risk test: ${row.riskTest.statusNote}`] : [])].join(" "), { ...LITERAL, wrap: true, indent: 1 }) },
  ]
  sheet.add(columns.map(({ name, left }) => text(name, { ...HEAD, right: !left, indent: name === "Notes" || name === OWN_COLUMN ? 1 : 0 })), { from: 1, height: 46 })
  for (const row of rows) {
    const at = sheet.last + 1
    const cells = columns.map((column) => column.cell(row, at))
    const notes = cells[cells.length - 1].value
    const lines = notes && "text" in notes ? Math.min(29, Math.ceil(notes.text.length / 58)) : 1
    sheet.add(cells, { from: 1, height: Math.max(21, lines * 14), fit: true })
  }
  const range = `A1:${letter(columns.length)}${sheet.last}`
  return {
    range: `$A$1:$${letter(columns.length)}$${sheet.last}`,
    xml: sheet.xml({
      widths: columns.map((column) => column.width),
      view: '<pane xSplit="3" ySplit="1" topLeftCell="D2" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="D2" sqref="D2"/>',
      // No green corner on an SKU like 00123: it is meant to be text.
      after: `<autoFilter ref="${range}"/>${labelColours(`A2:A${sheet.last}`)}|<ignoredErrors><ignoredError sqref="B2:B${sheet.last}" numberStoredAsText="1"/></ignoredErrors>`,
    }),
  }
}

/** What a product is called on the Summary. Products that share a name, such as sizes, also show their SKU. */
function titles(rows: readonly ResultRow[]): (row: ResultRow) => string {
  const read = ({ product }: ResultRow) => ({ ...product, name: allowed(product.name), sku: allowed(product.sku) })
  const seen = new Map<string, number>()
  for (const { name } of rows.map(read)) seen.set(name, (seen.get(name) ?? 0) + 1)
  return (row) => {
    const product = read(row)
    return product.name && product.sku && (seen.get(product.name) ?? 0) > 1 ? `${product.sku}: ${product.name}` : productTitle(product)
  }
}

/** A name that fits beside a bar. */
const shortTitle = (title: string) => {
  const letters = Array.from(title.replace(/\s+/g, " "))
  return letters.length > 40 ? `${letters.slice(0, 39).join("")}…` : letters.join("")
}

interface ChartData {
  /** The rows of "Figures in the chart" on the Summary sheet. */
  first: number
  rows: readonly ResultRow[]
  names: string[]
}

function summarySheet(styles: Styles, rows: readonly ResultRow[], method: SellingMethod, date: string): { xml: string; chart: ChartData | null; anchor: { row: number; height: number } } {
  const sheet = new Sheet(styles)
  const currency = sellingCurrency(method)
  const money: Look = { ...BODY, format: moneyFormat(currency) }
  const counts = countGroups(rows)
  const title = titles(rows)
  sheet.add([text("MarginX bulk check", TITLE)], { skip: 1, height: 30 })
  sheet.add([text(`${methodName(method)}. Amounts per unit, in ${currency}.`, QUIET)], { height: 16 })
  sheet.add([text("Calculated on", QUIET), number(serial(date), { ...QUIET, format: "d mmm yyyy", right: false })], { height: 16 })

  const tiles: [string, number, { ink: string; fill: string }][] = [
    ["Products checked", rows.length, { ink: "2B3A8C", fill: "EEF2FF" }],
    ["Lose money", counts.loses_money, LOOK.loses_money],
    ["At risk", counts.at_risk, LOOK.at_risk],
    ["Healthy", counts.healthy, LOOK.healthy],
    ["Errors", counts.error, LOOK.error],
  ]
  sheet.add(tiles.map(([name, , look]) => text(name, { ...look, border: "tile", indent: 1 })), { skip: 1, height: 24 })
  sheet.add(tiles.map(([, count, look]) => number(String(count), { ...look, size: 22, bold: true, border: "tile", indent: 1, right: false })), { height: 36 })

  // The rows are worst first already. These figures are copies, so sorting Products never changes this page.
  const calculated = rows.filter((row) => row.result && row.riskTest)
  const needed = calculated.filter((row) => row.group !== "healthy")
  const headings = ["Product", "", "Result", "Profit now", "Profit in risk test"].map((name, n) => text(name, { ...HEAD, right: n > 2 }))
  const line = (row: ResultRow, title: string) => [
    text(title), blank(), text(GROUP_LABELS[row.group], { ...BODY, bold: true }), number(row.result?.profit ?? "", money), number(row.riskTest?.profit ?? "", money),
  ]
  const colours: string[] = []
  const table = (listed: readonly ResultRow[], called: (row: ResultRow) => string): number => {
    const first = sheet.add(headings, { height: 22 }) + 1
    for (const row of listed) sheet.add(line(row, called(row)))
    colours.push(`D${first}:D${sheet.last}`)
    return first
  }

  sheet.add([text("Needs attention first", HEADING)], { skip: 1, height: 24 })
  if (needed.length > TOP) sheet.add([text(`The ${TOP} worst of ${needed.length}. All of them are on the Products sheet.`, QUIET)], { height: 16 })
  if (needed.length > 0) table(needed.slice(0, TOP), title)
  else sheet.add([text(calculated.length > 0 ? "No calculated product loses money or is at risk." : "No product could be calculated.", BODY)])
  if (counts.error > 0) {
    sheet.add([text(`${counts.error} ${counts.error === 1 ? "row" : "rows"} could not be calculated. The reasons are at the top of the Products sheet, under Notes.`, { ink: LOOK.error.ink, bold: true })])
  }

  let chart: ChartData | null = null
  const anchor = { row: sheet.last + 1, height: 0 }
  if (calculated.length > 0) {
    const worst = calculated.slice(0, TOP)
    const rowsHigh = 8 + 2 * worst.length
    anchor.height = rowsHigh * 190_500 // a row is 15 points, and a point is 12,700
    sheet.add([text("Figures in the chart", HEADING)], { skip: rowsHigh + 3, height: 24 })
    const short = (row: ResultRow) => shortTitle(title(row))
    chart = { first: table(worst, short), rows: worst, names: worst.map(short) }
  }
  return {
    chart,
    anchor,
    xml: sheet.xml({ widths: [3, 19, 19, 19, 19, 19, 3], onePage: true, after: `${colours.map(labelColours).join("")}|${chart ? '<drawing r:id="rId1"/>' : ""}` }),
  }
}

function methodSheet(styles: Styles, rows: readonly ResultRow[], method: SellingMethod, shared: FullForm, date: string): string {
  const sheet = new Sheet(styles)
  const label: Look = { ...BODY, bold: true }
  const wrapped: Look = { ...LITERAL, wrap: true }
  const merged: string[] = []
  const add = (name: string, value: Cell | null, detail: string) => {
    const height = Math.max(22, 14 * Math.ceil(detail.length / (value ? 68 : 88)) + 6)
    const at = sheet.add(value ? [text(name, label), value, text(detail, { ...wrapped, indent: 1 })] : [text(name, label), text(detail, wrapped), blank()], { height })
    if (!value) merged.push(`<mergeCell ref="C${at}:D${at}"/>`)
  }
  sheet.add([text("How it was calculated", { ...HEADING, size: 16 })], { skip: 1, height: 26 })
  sheet.add([], { height: 8 })
  add("Important", null, NOTICE)
  add("Selling method", null, methodName(method))
  add("Calculated on", null, longDate(date))
  const calculated = rows.filter((row) => row.result)
  const keys = [...sharedKeysFor(shared)].sort((a, b) => Number(b === "exchangeRate") - Number(a === "exchangeRate"))
  for (const key of keys) {
    const own = calculated.filter((row) => row.product.own[key] !== undefined).length
    const stored = shared.text[key].replace(/,/g, "")
    const from = own === 0 ? "" : own === calculated.length ? "Every calculated product has its own value from your file." : `${own} of ${calculated.length} calculated products ${own === 1 ? "has its" : "have their"} own value from your file.`
    const what = key === "exchangeRate" ? `INR per 1 USD. ${stored ? `${originText(fullRateOrigin(shared))}.` : ""}` : ""
    const detail = [stored ? "Shared value." : "No shared value was set.", what, from].filter(Boolean).join(" ")
    const value = stored ? number(isPercent(key) ? asFraction(stored) : stored, { ...BODY, format: isPercent(key) ? PERCENT_FORMAT : RATE_FORMAT }) : blank()
    add(shortLabel(key, shared), value, detail)
  }
  if (!isIndia(method)) add("Percentage fees", null, "Charged on the price including VAT.")
  add("Risk test", null, riskTestText(method))
  for (const group of GROUPS) add(GROUP_LABELS[group], null, GROUP_MEANINGS[group])
  add("Change in risk test", null, "Profit in the risk test minus profit now.")
  add("Values used", null, `The Products sheet shows the ${isIndia(method) ? "exchange rate and fees" : "fees and VAT rate"} used for each product, and which of them came from your file. The others are the shared values above. Your other costs are not repeated there.`)
  return sheet.xml({ widths: [3, 26, 18, 72], landscape: false, after: `<mergeCells count="${merged.length}">${merged.join("")}</mergeCells>` })
}

const methodName = (method: SellingMethod) => SELLING_METHODS.find((option) => option.value === method)?.label ?? method

// ---------------------------------------------------------------- the chart

const DRAW = "http://schemas.openxmlformats.org/drawingml/2006"

function chartXml({ first, rows, names }: ChartData, currency: string): string {
  const last = first + rows.length - 1
  const points = (values: string[]) => `<c:ptCount val="${values.length}"/>${values.map((value, n) => `<c:pt idx="${n}"><c:v>${value}</c:v></c:pt>`).join("")}`
  const labels = `<c:cat><c:strRef><c:f>Summary!$B$${first}:$B$${last}</c:f><c:strCache>${points(names.map(xmlText))}</c:strCache></c:strRef></c:cat>`
  const format = xmlText(moneyFormat(currency))
  const font = (size: number, extra = "") => `<a:defRPr sz="${size}"${extra}><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:defRPr>`
  const look = (size: number) => `<c:txPr><a:bodyPr/><a:p><a:pPr>${font(size)}</a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
  const series = (n: number, column: string, name: string, colour: string, values: string[]) =>
    `<c:ser><c:idx val="${n}"/><c:order val="${n}"/><c:tx><c:strRef><c:f>Summary!$${column}$${first - 1}</c:f><c:strCache>${points([name])}</c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${colour}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${labels}<c:val><c:numRef><c:f>Summary!$${column}$${first}:$${column}$${last}</c:f><c:numCache><c:formatCode>${format}</c:formatCode>${points(values.map(xmlNumber))}</c:numCache></c:numRef></c:val></c:ser>`
  return `<c:chartSpace xmlns:c="${DRAW}/chart" xmlns:a="${DRAW}/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr>${font(1200, ' b="1"')}</a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:rPr><a:t>${chartTitle(rows.length, currency)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series(0, "E", "Profit now", "3B6FD8", rows.map((row) => row.result?.profit ?? ""))}${series(1, "F", "Profit in risk test", "F0A03C", rows.map((row) => row.riskTest?.profit ?? ""))}<c:gapWidth val="55"/><c:overlap val="-5"/><c:axId val="10"/><c:axId val="100"/></c:barChart><c:catAx><c:axId val="10"/><c:scaling><c:orientation val="maxMin"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${look(900)}<c:crossAx val="100"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx><c:axId val="100"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="${LINE}"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${format}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${look(900)}<c:crossAx val="10"/><c:crosses val="max"/><c:crossBetween val="between"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/>${look(1000)}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
}

const chartTitle = (count: number, currency: string) => `Profit per unit, now and in the risk test (${currency}): ${count === 1 ? "1 product" : `the ${count} worst products`}`

const drawingXml = ({ row, height }: { row: number; height: number }, title: string) =>
  `<xdr:wsDr xmlns:xdr="${DRAW}/spreadsheetDrawing" xmlns:a="${DRAW}/main"><xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="6572250" cy="${height}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Profit chart" descr="${xmlText(title)}. The figures are in the table below it."/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAW}/chart"><c:chart xmlns:c="${DRAW}/chart" xmlns:r="${REL}" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`

// ---------------------------------------------------------------- the file

const relations = (items: [type: string, target: string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], n) => `<Relationship Id="rId${n + 1}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`

/** The parts of the workbook, by their path in the file. */
export function workbookParts({ rows: given, shared, date }: Exported): Map<string, string> {
  const method = shared.method
  if (!method || given.length === 0) throw new Error("nothing to export")
  const rows = sortRows(given, { key: "worst", descending: false })
  const currency = sellingCurrency(method)
  const styles = new Styles()
  const summary = summarySheet(styles, rows, method, date)
  const products = productsSheet(styles, rows, currency)
  const how = methodSheet(styles, rows, method, shared, date)
  const names = ["Summary", "Products", "How it was calculated"]
  const sheet = "application/vnd.openxmlformats-officedocument.spreadsheetml"
  const types: [string, string][] = [
    ["/xl/workbook.xml", `${sheet}.sheet.main+xml`],
    ...names.map((_, n): [string, string] => [`/xl/worksheets/sheet${n + 1}.xml`, `${sheet}.worksheet+xml`]),
    ["/xl/styles.xml", `${sheet}.styles+xml`],
    ...(summary.chart ? ([["/xl/drawings/drawing1.xml", "application/vnd.openxmlformats-officedocument.drawing+xml"], ["/xl/charts/chart1.xml", "application/vnd.openxmlformats-officedocument.drawingml.chart+xml"]] as [string, string][]) : []),
  ]
  const parts = new Map<string, string>([
    ["[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join("")}</Types>`],
    ["_rels/.rels", relations([["officeDocument", "xl/workbook.xml"]])],
    ["xl/workbook.xml", `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((name, n) => `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join("")}</sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">Products!${products.range}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="1">Products!$1:$1</definedName></definedNames></workbook>`],
    ["xl/_rels/workbook.xml.rels", relations([...names.map((_, n): [string, string] => ["worksheet", `worksheets/sheet${n + 1}.xml`]), ["styles", "styles.xml"]])],
    ["xl/styles.xml", styles.xml()],
    ["xl/worksheets/sheet1.xml", summary.xml],
    ["xl/worksheets/sheet2.xml", products.xml],
    ["xl/worksheets/sheet3.xml", how],
  ])
  if (summary.chart) {
    parts.set("xl/worksheets/_rels/sheet1.xml.rels", relations([["drawing", "../drawings/drawing1.xml"]]))
    parts.set("xl/drawings/drawing1.xml", drawingXml(summary.anchor, chartTitle(summary.chart.rows.length, currency)))
    parts.set("xl/drawings/_rels/drawing1.xml.rels", relations([["chart", "../charts/chart1.xml"]]))
    parts.set("xl/charts/chart1.xml", chartXml(summary.chart, currency))
  }
  return new Map([...parts].map(([path, xml]) => [path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`]))
}

export const excelFile = (exported: Exported): Uint8Array<ArrayBuffer> => zip(workbookParts(exported))

// ---------------------------------------------------------------- ZIP, without compression

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff
  for (const byte of bytes) value = (value >>> 8) ^ CRC[(value ^ byte) & 0xff]
  return (value ^ 0xffffffff) >>> 0
}

/** Exported for the tests, which damage a file on purpose. */
export function zip(files: ReadonlyMap<string, string>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  /** Numbers of 2 or 4 bytes, low byte first, then the name. */
  const record = (fields: [bytes: 2 | 4, value: number][], name: Uint8Array) => {
    const size = fields.reduce((sum, [bytes]) => sum + bytes, 0)
    const out = new Uint8Array(size + name.length)
    const view = new DataView(out.buffer)
    let at = 0
    for (const [bytes, value] of fields) {
      if (bytes === 2) view.setUint16(at, value, true)
      else view.setUint32(at, value, true)
      at += bytes
    }
    out.set(name, size)
    return out
  }
  for (const [path, content] of files) {
    const name = encoder.encode(path)
    const data = encoder.encode(content)
    // Version, flags, no compression, a fixed date (1 January 1980), checksum, both sizes, lengths of the name and extra field.
    const common: [2 | 4, number][] = [[2, 20], [2, 0], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]]
    const local = record([[4, 0x04034b50], ...common], name)
    directory.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], name))
    chunks.push(local, data)
    offset += local.length + data.length
  }
  const size = directory.reduce((sum, entry) => sum + entry.length, 0)
  const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.size], [2, files.size], [4, size], [4, offset], [2, 0]], new Uint8Array())
  const all = [...chunks, ...directory, end]
  const out = new Uint8Array(offset + size + end.length)
  let at = 0
  for (const chunk of all) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}
