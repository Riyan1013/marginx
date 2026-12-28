// Tests for lib/bulk/xlsx.ts. Run with: pnpm test
// The files are read back by xlsx-check.mjs, which shares no code with the writer.

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { all, checkWorkbook, child } from "./xlsx-check.mjs"

registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const xlsx = await import("./xlsx.ts")
const read = await import("./read.ts")
const csv = await import("./csv.ts")
const results = await import("./results.ts")
const columns = await import("./columns.ts")
const f = await import("../costmodel/form.ts")

const TODAY = "2026-12-28"
const SHARED = { marketplaceFeePercent: "12.5", paymentFeePercent: "0", exchangeRate: "84.12", fxFeePercent: "2", returnRatePercent: "0", vatRatePercent: "20" }
const METHODS = f.SELLING_METHODS.map((method) => method.value)

/** `rows` of [sku, name, profit, tested, more columns] as calculated results; a profit of null is a row with an error. */
function resultsFor(method, rows, { style = "dot", extra = [] } = {}) {
  const blank = f.blankForm(method, TODAY)
  const used = columns.sharedKeysFor(blank)
  const form = { ...blank, text: { ...blank.text, ...Object.fromEntries(Object.entries(SHARED).filter(([key]) => used.includes(key))) } }
  const own = columns.rowKeysFor(form)
  const write = (value) => ({ number: style === "dot" ? value : value.replace(".", ",") })
  const head = ["SKU", "Product name", ...own.map((key) => columns.templateHeader(key, form)), ...extra.map((key) => columns.templateHeader(key, form))]
  const body = rows.map(([sku, name, profit, , ...more]) => [{ text: sku }, { text: name }, ...own.map((_, n) => (profit === null && n === 0 ? { text: "x" } : write("36.5"))), ...extra.map((_, n) => (more[n] ? write(more[n]) : { text: "" }))])
  const file = read.openFile(csv.writeCsv([head.map((text) => ({ text })), ...body], style === "dot" ? "," : ";").slice(1), form)
  assert.deepEqual(file.problems, [])
  const { products } = read.readRows(file, form, style)
  const answers = new Map(products.flatMap((product, n) => {
    const [, , profit, tested] = rows[n]
    if (profit === null) return []
    const risk = Number(profit) < 0 ? "loses_money" : Number(tested) <= 0 ? "at_risk" : "healthy"
    return [[product.row, {
      row: product.row, risk, errors: [],
      result: { profit, status: "PROFITABLE", statusNote: null, marginPercent: "12.34", breakEvenPrice: n % 7 === 3 ? null : "30.05" },
      riskTest: { freight: "1", exchangeRate: null, profit: tested, status: "LOSS", statusNote: null },
    }]]
  }))
  return { rows: results.joinResults(products, answers), shared: form, date: TODAY }
}
const many = (count) => Array.from({ length: count }, (_, n) => (n % 11 === 5 ? [`E-${n}`, `Broken ${n}`, null, null] : [`SKU-${n}`, `Product ${n}`, ((n % 13) * 7.77 - 12).toFixed(2), ((n % 13) * 7.77 - 30.4).toFixed(2)]))

const table = ({ sheets }) => {
  const { cells, lastRow } = sheets.get("Products")
  const letters = [...cells.keys()].filter((at) => /^[A-Z]+1$/.test(at)).map((at) => at.slice(0, -1))
  return Array.from({ length: lastRow - 1 }, (_, n) => Object.fromEntries(letters.map((letter) => [cells.get(`${letter}1`).value, cells.get(`${letter}${n + 2}`)])))
}

/** Every figure of the workbook against the results the page shows. */
function compare(exported) {
  const book = checkWorkbook(xlsx.excelFile(exported))
  const sorted = results.sortRows(exported.rows, { key: "worst", descending: false })
  const lines = table(book)
  assert.equal(lines.length, sorted.length)
  sorted.forEach((row, n) => {
    const line = lines[n]
    const figure = (value) => (value === undefined || value === null ? null : Number(value))
    assert.deepEqual(
      ["Result", "SKU", "Product", "Row in your file", "Profit now", "Profit in risk test"].map((name) => line[name].value),
      [results.GROUP_LABELS[row.group], row.product.sku || null, row.product.name || null, row.product.row, figure(row.result?.profit), figure(row.riskTest?.profit)],
    )
    assert.equal(line["Break-even price"].value, row.result && row.result.breakEvenPrice === null ? "None" : figure(row.result?.breakEvenPrice))
    assert.equal(line["Margin now"].value, row.result ? Number((Number(row.result.marginPercent) / 100).toFixed(6)) : null)
    const change = line["Change in risk test"]
    if (row.result) {
      assert.equal(change.formula, `ROUND(G${n + 2}-D${n + 2},2)`)
      assert.equal(change.value, Number((line["Profit in risk test"].value - line["Profit now"].value).toFixed(2)))
    } else assert.deepEqual([change.value, change.formula, line[results.OWN_COLUMN].value], [null, undefined, null])
    for (const key of results.usedKeys(exported.rows)) {
      const cell = line[results.usedLabel(key, exported.rows).replace(" (%)", "")]
      const sent = row.result ? row.product.request[key] : undefined
      assert.equal(cell.value, sent === undefined ? null : f.isPercent(key) ? Number((Number(sent) / 100).toFixed(10)) : Number(sent))
    }
    for (const error of row.errors) assert.ok(line.Notes.value.includes(error))
    for (const [name, cell] of Object.entries(line)) if (name !== "Change in risk test") assert.equal(cell.formula, undefined)
  })
  const counts = results.countGroups(exported.rows)
  const summary = book.sheets.get("Summary").cells
  assert.deepEqual(["B7", "C7", "D7", "E7", "F7"].map((at) => summary.get(at).value), [sorted.length, counts.loses_money, counts.at_risk, counts.healthy, counts.error])
  const calculated = sorted.filter((row) => row.result)
  assert.deepEqual([summary.get("C4").value, summary.get("C4").format], [Math.round((Date.UTC(2026, 11, 28) - Date.UTC(1899, 11, 30)) / 86_400_000), "d mmm yyyy"])
  // "Needs attention first": the ten worst products that lose money or are at risk.
  const at = [...summary].find(([, cell]) => cell.value === "Needs attention first")[0].slice(1)
  const heading = [1, 2].map((n) => Number(at) + n).find((row) => summary.get(`B${row}`)?.value === "Product")
  const listed = calculated.filter((row) => row.group !== "healthy").slice(0, 10)
  assert.equal(heading !== undefined, listed.length > 0)
  listed.forEach((row, n) => assert.deepEqual(["D", "E", "F"].map((letter) => summary.get(`${letter}${heading + 1 + n}`).value), [results.GROUP_LABELS[row.group], Number(row.result.profit), Number(row.riskTest.profit)]))
  if (calculated.length === 0) assert.equal(book.chart, null)
  else {
    assert.deepEqual(book.chart.map(({ name }) => name), ["Profit now", "Profit in risk test"])
    assert.deepEqual(book.chart[0].values, calculated.slice(0, 10).map((row) => Number(row.result.profit)))
    assert.deepEqual(book.chart[1].values, calculated.slice(0, 10).map((row) => Number(row.riskTest.profit)))
  }
  return { book, lines }
}

test("1, 10 and 500 products, every way of selling and both number formats", () => {
  for (const method of METHODS) {
    for (const count of [1, 10, 500]) for (const style of ["dot", "comma"]) compare(resultsFor(method, many(count), { style }))
  }
})

test("a file with only errors has no chart, and one with no errors says nothing of them", () => {
  const { book } = compare(resultsFor("IN_US_DAP", [["A", "Bag", null, null], ["B", "Hat", null, null]]))
  const words = [...book.sheets.get("Summary").cells.values()].map(({ value }) => value)
  assert.ok(words.includes("No product could be calculated.") && words.some((word) => /^2 rows could not be calculated/.test(word)))
  const fine = compare(resultsFor("IN_US_DAP", [["A", "Bag", "5.00", "2.00"]])).book
  const said = [...fine.sheets.get("Summary").cells.values()].map(({ value }) => value)
  assert.ok(said.includes("No calculated product loses money or is at risk.") && !said.some((word) => /could not be/.test(word)))
})

test("SKUs and names stay text, exactly as written", () => {
  const long = "Long name ".repeat(19).trim()
  const names = ["=1+1", "+1", "-5", "@SUM(A1)", '=HYPERLINK("http://x","y")', '"Quoted", it\'s', "<b>&amp;</b>", "Tea 🍵 👩‍👩‍👧", "नमस्ते £€₹", "_x0041_x0042_", "Two\nlines", "  spaces  ", long, "]]>", ""]
  const exported = resultsFor("IN_US_DDP", names.map((name, n) => [n === 0 ? "00123" : n === 1 ? "1E5" : n === 2 ? "=2+2" : `S${n}`, name, `${n}.00`, "1.00"]))
  const { lines } = compare(exported)
  for (const line of lines) assert.deepEqual([line.SKU.format, line.SKU.literal, line.Product.literal], ["@", true, true])
  assert.ok(lines.some((line) => line.SKU.value === "00123") && lines.some((line) => line.SKU.value === "1E5"))
  // "_x0041_" would be read as a coded "A", so its underscore is written as a code itself.
  assert.equal(xlsx.xmlText("_x0041_x0042_"), "_x005F_x0041_x005F_x0042_")
})

test("characters that XML does not allow are removed, and very long text is cut", () => {
  assert.equal(xlsx.xmlText("a\u0000b\u000bc\u001fd\ufffee\uffff"), "abcde")
  assert.equal(xlsx.xmlText("half \ud83c emoji \udf75 whole 🍵"), "half  emoji  whole 🍵")
  assert.equal(xlsx.xmlText("a\r\nb\rc\td"), "a\nb\nc\td")
  assert.equal(xlsx.xmlText(`${"x".repeat(32_766)}🍵`).length, 32_766)
  const exported = resultsFor("IN_US_DAP", [["A", "Bag", "5.00", "2.00"]])
  exported.rows[0].product.name = `bad\u0000\u0008\ud83c${"n".repeat(40_000)}`
  const { sheets } = checkWorkbook(xlsx.excelFile(exported))
  assert.match(sheets.get("Products").cells.get("C2").value, /^badn+$/)
  // A name with nothing left in it falls back to the SKU.
  exported.rows[0].product.name = "\u0001"
  assert.equal(checkWorkbook(xlsx.excelFile(exported)).chart[0].labels[0], "A")
})

test("figures are exact, and a figure that is not a number stops the export", () => {
  for (const [percent, fraction] of [["12", 0.12], ["0.57", 0.0057], ["100", 1], ["-5.1", -0.051], ["0", 0], ["0.000001", 0.00000001], ["1234.5", 12.345]]) assert.equal(Number(xlsx.asFraction(percent)), fraction)
  const { lines } = compare(resultsFor("IN_US_DAP", [["A", "a", "34.44", "-6.02"], ["B", "b", "0.10", "0.30"], ["C", "c", "-0.95", "-8.35"], ["D", "d", "999999999999.99", "-0.01"]]))
  assert.deepEqual(lines.map((line) => line["Change in risk test"].value).sort((a, b) => a - b), [-1000000000000, -40.46, -7.4, 0.2])
  const broken = resultsFor("IN_US_DAP", [["A", "Bag", "5.00", "2.00"]])
  broken.rows[0].result.profit = "NaN"
  assert.throws(() => xlsx.excelFile(broken))
})

test("the values used for each product, and which came from the file", () => {
  const exported = resultsFor("IN_US_DAP", [["A", "a", "5.00", "2.00", "15", "85.25"], ["B", "b", "6.00", "3.00", "", ""], ["C", "c", null, null, "15", ""]], { extra: ["marketplaceFeePercent", "exchangeRate"] })
  const { lines, book } = compare(exported)
  const of = (sku) => ["Exchange rate used (INR per USD)", "Marketplace fee used", results.OWN_COLUMN].map((name) => lines.find((line) => line.SKU.value === sku)[name].value)
  assert.deepEqual([of("A"), of("B"), of("C")], [[85.25, 0.15, "Exchange rate, Marketplace fee"], [84.12, 0.125, "None"], [null, null, null]])
  const how = [...book.sheets.get("How it was calculated").cells.values()].map(({ value }) => value)
  for (const word of [f.NOTICE, 84.12, 0.125, `Shared value. INR per 1 USD. Typed by you on 28 Dec 2026. 1 of 2 calculated products has its own value from your file.`]) assert.ok(how.includes(word), String(word))

  const text = results.exportResults(exported.rows, "USD", "comma", ";").split("\r\n")
  assert.equal(text[0].split(";").slice(10).join(";"), "Exchange rate used (INR per USD);Marketplace fee used (%);Payment fee used (%);Currency conversion fee used (%);Return rate used (%);Fees and rates from your file")
  assert.ok(text.some((line) => line.startsWith("A;a;2;") && line.endsWith(';85,25;15;0;2;0;"Exchange rate, Marketplace fee"')))
  assert.ok(text.some((line) => line.startsWith("C;c;4;Error;") && line.endsWith(";;;;;;")))
})

test("a note about the risk test is in the notes", () => {
  const exported = resultsFor("IN_US_DAP", [["A", "a", "5.00", "2.00"]])
  exported.rows[0].riskTest.statusNote = "Profit of less than 0.01"
  assert.equal(compare(exported).lines[0].Notes.value, "Risk test: Profit of less than 0.01")
})

test("a fee per order gets its own column when a product has one", () => {
  const { lines } = compare(resultsFor("GB_GB_SELLER_VAT", [["A", "a", "5.00", "2.00", "0.3"], ["B", "b", "6.00", "3.00", ""]], { extra: ["paymentFeePerOrder"] }))
  assert.deepEqual(lines.map((line) => line["Payment fee per order used (GBP)"].value).sort(), [0.3, null])
  assert.ok(!("Exchange rate used (INR per USD)" in lines[0]) && "VAT rate used" in lines[0])
})

test("brokerage and refunded fees from the file are shown too, and the UK file does not mention an exchange rate", () => {
  const { lines } = compare(resultsFor("IN_US_DAP", [["A", "a", "5.00", "2.00", "40", "8", "50"], ["B", "b", "6.00", "3.00"]], { extra: ["brokeragePerShipment", "unitsPerShipment", "feeRefundPercent"] }))
  const [a] = lines.filter((line) => line.SKU.value === "A")
  assert.deepEqual([a["Customs brokerage per shipment used (USD)"].value, a["Units per shipment used"].value, a["Share of % fees returned to you used"].value], [40, 8, 0.5])
  assert.equal(a[results.OWN_COLUMN].value, "Customs brokerage per shipment, Units per shipment, Share of % fees returned to you")
  const words = (method) => [...compare(resultsFor(method, many(3))).book.sheets.get("How it was calculated").cells.values()].map(({ value }) => value).join(" ")
  assert.match(words("IN_US_DAP"), /exchange rate and fees used/)
  assert.doesNotMatch(words("GB_GB_SELLER_VAT"), /exchange rate/i)
})

test("products that share a name also show their SKU on the Summary and in the chart", () => {
  const { book } = compare(resultsFor("IN_US_DAP", [["TEE-S", "Tee", "-5.00", "-6.00"], ["TEE-M", "Tee", "-4.00", "-5.00"], ["HAT", "Hat", "-3.00", "-4.00"]]))
  assert.deepEqual(book.chart[0].labels, ["TEE-S: Tee", "TEE-M: Tee", "Hat"])
})

test("filter, frozen header, colours, formats and print title are there", () => {
  const { book, lines } = compare(resultsFor("GB_GB_MARKETPLACE_VAT", many(10)))
  const { sheet, lastRow } = book.sheets.get("Products")
  assert.equal(child(sheet, "autoFilter").at.ref, `A1:O${lastRow}`)
  assert.equal(book.names.get("_xlnm._FilterDatabase"), `Products!$A$1:$O$${lastRow}`)
  assert.equal(book.names.get("_xlnm.Print_Titles"), "Products!$1:$1")
  assert.deepEqual(all(sheet, "pane").map(({ at }) => [at.xSplit, at.ySplit, at.state]), [["3", "1", "frozen"]])
  assert.deepEqual(all(sheet, "cfRule").map((rule) => rule.children[0].text), ['"Loses money"', '"At risk"', '"Healthy"', '"Error"'])
  assert.ok(all(sheet, "cfRule").every(({ at }) => at.type === "cellIs" && at.operator === "equal"))
  assert.deepEqual(book.marks, [["FF9F1D12", "FFFDE4E1"], ["FF8A5200", "FFFFF1CF"], ["FF0F6B3A", "FFDDF5E6"], ["FF4B5563", "FFE5E7EB"]])
  assert.equal(lines.at(-1)["Profit now"].format, "[$£-809]#,##0.00;[Red]-[$£-809]#,##0.00")
  assert.equal(lines.at(-1)["Margin now"].format, "0.00%;[Red]-0.00%")
  // Every format of the workbook: a new one must be looked at in Excel first.
  const usd = compare(resultsFor("IN_US_DAP", [["A", "a", "5.00", "2.00", "0.004"]], { extra: ["paymentFeePerOrder"] }))
  assert.equal(usd.lines[0]["Payment fee per order used (USD)"].format, "[$$-409]#,##0.00####")
  assert.deepEqual([...usd.book.formats].sort(), ["0.00##########", "0.00####%", "0.00%;[Red]-0.00%", "@", "General", "[$$-409]#,##0.00####", "[$$-409]#,##0.00;[Red]-[$$-409]#,##0.00", "d mmm yyyy"])
})

test("the check finds damage, so a pass means something", () => {
  const good = xlsx.workbookParts(resultsFor("IN_US_DAP", many(10)))
  const bytes = xlsx.excelFile(resultsFor("IN_US_DAP", many(10)))
  assert.doesNotThrow(() => checkWorkbook(bytes))
  const place = Buffer.from(bytes).indexOf("Loses money")
  const flipped = Uint8Array.from(bytes)
  flipped[place] ^= 1
  assert.throws(() => checkWorkbook(flipped), /checksum/)
  assert.throws(() => checkWorkbook(bytes.slice(0, -5)))
  const damage = (path, from, to) => {
    assert.ok(good.get(path).includes(from), from)
    return xlsx.zip(new Map([...good].map(([name, xml]) => [name, name === path ? xml.replace(from, to) : xml])))
  }
  for (const [path, from, to, said] of [
    ["xl/worksheets/sheet2.xml", "</row>", "", /closes nothing/],
    ["xl/worksheets/sheet2.xml", '<c r="A2" s="', '<c r="A2" s="9', /no such style/],
    ["xl/worksheets/sheet2.xml", '<row r="3"', '<row r="2"', /out of order/],
    ["xl/worksheets/sheet2.xml", "Product 0", "Product & 0", /bad entity/],
    ["xl/worksheets/sheet1.xml", 'r:id="rId1"', 'r:id="rId7"', /missing/],
    ["xl/charts/chart1.xml", "</c:ser>", "", /closes nothing/],
    ["[Content_Types].xml", "/xl/styles.xml", "/xl/style.xml", /missing/],
    ["xl/styles.xml", '<fonts count="', '<fonts count="9', /wrong count/],
    ["[Content_Types].xml", "drawingml.chart+xml", "drawing.chart+xml", /wrong type/],
    ["xl/_rels/workbook.xml.rels", "relationships/styles", "relationships/style", /wrong type/],
    ["xl/charts/chart1.xml", '<c:axId val="10"/>', "", /standard/],
    ["xl/charts/chart1.xml", '<c:grouping val="clustered"/><c:varyColors val="0"/>', '<c:varyColors val="0"/><c:grouping val="clustered"/>', /standard/],
    ["xl/drawings/drawing1.xml", "<xdr:clientData/>", "", /standard/],
    ["xl/worksheets/sheet3.xml", '<mergeCell ref="C5', '<mergeCell ref="C4', /overlap/],
  ]) assert.throws(() => checkWorkbook(damage(path, from, to)), said)
})
