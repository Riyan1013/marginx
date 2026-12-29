// Tests for lib/bulk. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const csv = await import("./csv.ts")
const columns = await import("./columns.ts")
const read = await import("./read.ts")
const results = await import("./results.ts")
const api = await import("./api.ts")
const f = await import("../costmodel/form.ts")

const METHODS = f.SELLING_METHODS.map((m) => m.value)
const TODAY = "2026-12-28"
const bytes = (text) => new TextEncoder().encode(text)
const SHARED = { marketplaceFeePercent: "12", paymentFeePercent: "0", exchangeRate: "84", fxFeePercent: "2", returnRatePercent: "0" }
const formFor = (method, shared = SHARED) => {
  const form = f.blankForm(method, TODAY)
  const used = columns.sharedKeysFor(form)
  return { ...form, text: { ...form.text, ...Object.fromEntries(Object.entries(shared).filter(([key]) => used.includes(key))) } }
}
const open = (text, method = "IN_US_DAP") => read.openFile(text, formFor(method))
const load = (text, { method = "IN_US_DAP", style, shared } = {}) => {
  const form = formFor(method, shared)
  const file = read.openFile(text, form)
  const chosen = style ?? file.format
  assert.ok(chosen, "the number format is unclear")
  return { file, ...read.readRows(file, form, chosen) }
}
const HEAD = "SKU,Product name,Selling price (USD),Product cost (INR),Freight per unit (INR)"
const one = (row, options) => load(`${HEAD}\n${row}`, options).products[0]

// ---------------------------------------------------------------- bytes

test("UTF-8 is read with and without a BOM; anything else is refused with what to do", () => {
  assert.deepEqual(csv.decodeCsv(bytes("a,ü")), { ok: true, text: "a,ü" })
  assert.deepEqual(csv.decodeCsv(bytes("\ufeffa,£")), { ok: true, text: "a,£" })
  const refused = (data, words) => {
    const out = csv.decodeCsv(new Uint8Array(data))
    assert.equal(out.ok, false)
    assert.match(out.message, words)
  }
  refused([], /empty/)
  refused(bytes("\ufeff \r\n"), /empty/)
  refused([0x50, 0x4b, 3, 4, 20], /Excel workbook/)
  refused([0xd0, 0xcf, 0x11, 0xe0, 1], /Excel workbook/)
  refused([0xff, 0xfe, 0x53, 0], /CSV UTF-8/)
  refused([0x53, 0, 0x4b, 0], /CSV UTF-8/) // UTF-16 without a BOM
  refused([0x53, 0xa3], /CSV UTF-8/) // Windows-1252 pound sign
  refused(new Uint8Array(csv.MAX_FILE_BYTES + 1).fill(65), /2 MB/)
})

// ---------------------------------------------------------------- csv text

test("quoted text, all line endings, and no phantom last row", () => {
  const rows = (text, separator = ",") => csv.parseCsv(text, separator).rows.map((row) => row.cells)
  for (const end of ["\n", "\r\n", "\r"]) {
    assert.deepEqual(rows(["a,b", '"x, ""y""",2', "3,"].join(end) + end), [["a", "b"], ['x, "y"', "2"], ["3", ""]])
  }
  assert.deepEqual(rows('"line 1\r\nline 2";b\nc;d', ";"), [["line 1\r\nline 2", "b"], ["c", "d"]])
  assert.deepEqual(rows('a, "b"  ,c'), [["a", "b", "c"]])
  assert.deepEqual(rows('5" pipe,2'), [['5" pipe', "2"]])
  assert.deepEqual(rows('a,""'), [["a", ""]])
})

test("row numbers are a spreadsheet's: line breaks in quotes and sep= do not count", () => {
  const { rows } = csv.parseCsv('sep=;\r\na;b\r\n"1\n2";x\r\n\r\ny;z', ";")
  assert.deepEqual(rows.map((row) => [row.number, row.cells[0]]), [[1, "a"], [2, "1\n2"], [3, ""], [4, "y"]])
})

test("a broken quote is reported, never guessed", () => {
  assert.equal(csv.parseCsv('a,b\n"open,1\nc,2', ",").unclosedQuoteAt, 2)
  assert.match(csv.parseCsv('"a"x,b', ",").rows[0].problem, /closing quote/)
  assert.match(open(`${HEAD}\nA,"Bag,36.5,100,5\nB,Hat,3,4,5`).problems[0], /opened in row 2 is never closed/)
  const { products } = load(`${HEAD}\n"A"x,Bag,36.5,100,5\nB,Hat,36.5,4,5`)
  assert.equal(products[0].request, null)
  assert.ok(products[1].request)
})

test("the separator is found from the column names, not from the data", () => {
  for (const separator of csv.SEPARATORS) {
    const text = `${HEAD.replaceAll(",", separator)}\nA${separator}"Bag, red; big"${separator}36${separator}1400${separator}672`
    const file = open(text)
    assert.equal(file.separator, separator)
    assert.equal(load(text).products[0].name, "Bag, red; big")
  }
  assert.equal(open(`sep=;\n${HEAD.replaceAll(",", ";")}\nA;B;1;2;3`).separator, ";")
  assert.match(open("just some words\nand more").problems[0], /separated by/)
})

// ---------------------------------------------------------------- columns

test("column names match exactly, whatever the case and punctuation", () => {
  const keyOf = (name) => columns.recognise(name)?.key ?? null
  for (const [name, key] of [
    ["sku", "sku"], [" SKU ", "sku"], ["Product", "name"], ["selling_price", "price"], ["Selling Price (USD)", "price"], ["Price ($)", "price"],
    ["Selling price (including VAT)", "price"], ["Marketplace fee (%)", "marketplaceFeePercent"], ["Marketplace fee %", "marketplaceFeePercent"],
    ["Exchange rate (INR per USD)", "exchangeRate"], ["Marketplace fee per order (GBP)", "marketplaceFeePerOrder"],
    ["Insurance, % of customs value", "insurancePercent"], ["Freight (USD)", "freight"], ["Fulfillment per unit", "fulfilment"],
    // Never by likeness: each of these would be a wrong figure.
    ["Price excluding VAT", null], ["Exchange rate (USD per INR)", null], ["Marketplace fee (USD)", null], ["Freight %", null], ["Old price", null],
    ["constructor", null], ["__proto__", null], ["", null],
  ]) assert.equal(keyOf(name), key, name)
})

test("the template reads back for every way of selling, in both formats", () => {
  for (const method of METHODS) {
    for (const style of ["dot", "comma"]) {
      const decoded = csv.decodeCsv(bytes(results.templateCsv(formFor(method), TODAY, style)))
      const { file, products, warnings } = load(decoded.text, { method, style })
      assert.deepEqual([file.problems, warnings, products.length], [[], [], 2])
      assert.deepEqual(file.columns.filter((c) => !c.key || c.assumed), [])
      assert.deepEqual(products.flatMap((p) => p.errors), [])
      assert.equal(products[0].request.marketplaceFeePercent, "12") // shared
      assert.equal(products[1].request.marketplaceFeePercent, "15") // from the file
    }
  }
})

test("every listed column name is accepted for its way of selling", () => {
  for (const method of METHODS) {
    const form = formFor(method)
    const lists = columns.usableColumns(form)
    const names = Object.values(lists).flat()
    const matched = columns.matchColumns(names, form)
    assert.deepEqual([matched.problems, matched.columns.filter((c) => !c.key)], [[], []])
    assert.equal(new Set(matched.columns.map((c) => c.key)).size, names.length)
    assert.ok(columns.matchColumns(lists.needed, form).problems.length === 0)
  }
})

test("missing, duplicate and unused columns, and wrong currencies, are named", () => {
  const problems = (head, method) => open(`${head}\nA,1,2,3,4,5`, method).problems.join(" | ")
  assert.match(problems("SKU,Selling price (USD)"), /Missing columns: Product cost \(INR\), Freight per unit \(INR\)/)
  assert.match(problems("Price,Product cost,Freight"), /Missing column: SKU/)
  assert.match(problems(HEAD, "IN_US_DDP"), /Customs value per unit \(USD\), Duty rate \(%\)/)
  assert.match(problems(`${HEAD},price `), /2 columns hold Selling price: "Selling price \(USD\)" and "price"/)
  assert.match(problems("SKU,Price (INR),Product cost (INR),Freight"), /"Price \(INR\)" is in INR, but Selling price must be in USD/)
  assert.match(problems("SKU,Price,Product cost (USD),Freight"), /Product cost must be in INR/)
  assert.match(problems("1,2,3"), /does not hold column names/)

  const uk = open("SKU,Price,Product cost,Fulfilment,Freight,Colour,\nA,1,2,3,4,red,9", "GB_GB_SELLER_VAT")
  assert.deepEqual(uk.columns.filter((c) => !c.key).map((c) => [c.header, c.reason]), [
    ["Freight", "Not used for this way of selling"], ["Colour", "Name not recognised"], ["", "It has no name"]])
})

test("freight is read in the currency its column names, and an assumed one is marked", () => {
  const read1 = (name) => load(`SKU,Price,Product cost,${name}\nA,100,1680,8`)
  assert.equal(read1("Freight (USD)").products[0].request.freightCurrency, "USD")
  assert.equal(read1("Freight (INR)").products[0].request.freightCurrency, "INR")
  const plain = read1("Freight")
  assert.equal(plain.products[0].request.freightCurrency, "INR")
  assert.deepEqual(plain.file.columns[3], { index: 3, header: "Freight", key: "freight", currency: "INR", as: "in INR", assumed: true })
})

// ---------------------------------------------------------------- the number format

test("one number format per file: clear, mixed, unclear or thin", () => {
  const format = (...prices) => open(`SKU;Price;Product cost;Freight\n${prices.map((p, i) => `A${i};${p};5;5`).join("\n")}`).format
  assert.equal(format("36", "1400"), "dot") // nothing to decide
  assert.equal(format("36.50", "1,234"), "dot")
  assert.equal(format("36,50", "1.234"), "comma")
  assert.equal(format("1.234,50"), "comma")
  assert.equal(format("1,234"), null) // could be either: ask
  assert.equal(format("1.085"), null)
  assert.equal(format("36.50", "36,50"), null) // mixed: ask
  // One typing mistake must not turn 1,680 into 1.68, however few cells there are.
  assert.equal(format("1,680", "36,50"), null)
  assert.equal(format("1.680", "29.50"), null)
  assert.equal(format(...Array(40).fill("1,234"), "12,5"), null)
  assert.equal(format(...Array(40).fill("1,234"), "12.5"), "dot")
  // A rate makes sense the other way round: 83.452, never 83452.
  const withRate = (price, rate) => open(`SKU;Price;Product cost;Freight;Exchange rate\nA;${price};5;5;${rate}`).format
  assert.equal(withRate("1.680", "83.4521"), null)
  assert.equal(withRate("36.50", "83.452"), "dot")
  assert.equal(withRate("36,50", "83.452"), null)
  const { evidence } = open("SKU,Price,Product cost,Freight\nA,\"1,234\",5,5")
  assert.deepEqual(evidence.likelyDot, { count: 1, example: "1,234", row: 2, asDot: 1234, asComma: 1.234 })
})

test("a cell in the other number format is an error, not a guess", () => {
  const text = "SKU;Price;Product cost;Freight\nA;1,234;1680;672\nB;36,50;1680;672\nC;36.50;1680;672"
  const dot = load(text, { style: "dot" }).products
  const comma = load(text, { style: "comma" }).products
  assert.deepEqual(dot.map((p) => p.request?.price ?? p.errors[0]), ["1234.00", 'Selling price: "36,50" does not fit the number format of this file (1,234.56).', "36.50"])
  assert.deepEqual(comma.map((p) => p.request?.price ?? p.errors[0]), ["1.234", "36.50", 'Selling price: "36.50" does not fit the number format of this file (1.234,56).'])
})

test("numbers that cannot be used say why", () => {
  for (const [cell, words] of [
    ["$36.50", /currency/], ["36.50 USD", /currency/], ["-5", /negative/], ["-0", /negative/], ["1.2E+03", /scientific/], ["12-May", /date/], ["05. Okt", /date/], ["Jan-25", /date/], ["12 pct", /not a number/], ["#REF!", /error from the spreadsheet/],
    ["12%", /percentage/], ["(5)", /not a number/], ["n/a", /not a number/], ["12 34", /not a number/], ["0.0000001", /too small/], ["=1+1", /not a number/],
  ]) {
    const product = one(`A,Bag,${cell},1680,672`, { style: "dot" })
    assert.equal(product.request, null, cell)
    assert.match(product.errors[0], words, cell)
    assert.match(product.errors[0], /^Selling price: /)
  }
  const rounded = one("A,Bag,1.23456789,1680,672")
  assert.equal(rounded.request.price, "1.234568")
  assert.match(rounded.notes[0], /rounded to 1.234568/)
  const long = load(`SKU,Price,Product cost,Freight,Marketplace fee (%)\nA,36.5,1,1,15%\nB,36.5,1,1,%`).products
  assert.equal(long[0].request.marketplaceFeePercent, "15")
  assert.match(long[1].errors[0], /no number in it/)
})

// ---------------------------------------------------------------- rows

test("the file overrides a shared value; blank keeps it; 0 is an answer", () => {
  const text = `${HEAD},Marketplace fee (%),Exchange rate (INR per USD)\nA,Bag,100,1680,672,,\nB,Bag,100,1680,672,0,90.5`
  const form = { ...formFor("IN_US_DAP"), rateOrigin: { kind: "reference", source: "Frankfurter", date: TODAY } }
  const [shared, own] = read.readRows(read.openFile(text, form), form, "dot").products
  assert.deepEqual([shared.request.marketplaceFeePercent, shared.request.exchangeRate, shared.form.rateOrigin?.kind], ["12", "84", "reference"])
  assert.deepEqual([own.request.marketplaceFeePercent, own.request.exchangeRate, own.form.rateOrigin], ["0", "90.5", undefined])
  assert.equal("rateEnteredOn" in own.request, false) // its date is not known
  const missing = one("A,Bag,100,1680,672", { shared: { ...SHARED, paymentFeePercent: "" } })
  assert.deepEqual(missing.errors, ["Payment fee: not in this row, and no shared value is set."])
})

test("bad rows keep their row number and reasons; good rows are still ready", () => {
  const { products, warnings, file } = load([HEAD, "A,Bag,36.50,1400,20", "", "B,Hat,,1400,20", " , ,,,", "C,Cap,36.50,x,20", "D,Tie,36.50,1400,20,,", ",,,,", ""].join("\r\n"))
  assert.deepEqual(products.map((p) => [p.row, p.request !== null]), [[2, true], [4, false], [6, false], [7, false]])
  assert.match(products[3].errors[0], /7 values, but there are 5 columns/) // too many cells, even if they are blank
  assert.deepEqual(products[1].errors, ["Selling price: missing. Write 0 if there is none."])
  assert.deepEqual(file.blankRows, [3, 5]) // the blank ones at the end are not worth a word
  assert.equal(warnings[0], "Rows 3, 5 are blank and not counted.")
  assert.match(warnings[1], /Row 7 has more values than columns/)
  assert.equal(warnings.length, 2)
})

test("unquoted decimal commas are caught, also in rows that look complete", () => {
  const { products, warnings } = load(`${HEAD}\nA,Bag,36,50,1400,20\nB,Hat,36.5,1400,20\nC,Cap,36,50`)
  assert.match(products[0].errors[0], /6 values, but there are 5 columns.*quotes/)
  assert.ok(products[1].request)
  assert.match(products[2].errors[0], /4 values/)
  assert.match(warnings[0], /Row 2 has more values than columns.*unquoted comma/)
})

test("a stray quote never swallows products without a word", () => {
  const eaten = (closing) => load(`${HEAD}\nA-1,Belt,45,900,380\nA-2,"Jute bag,30,640,300\nA-3,Scarf,20,400,200\nA-4,Mug,22,500,250\n${closing},99,7000,900\nA-6,Lamp,60,2000,800`).products
  for (const closing of ['A-5,Frame 12"', 'A-5,"Frame, oak"']) {
    const products = eaten(closing)
    assert.deepEqual(products.map((p) => [p.sku, p.request !== null]), [["A-1", true], ["A-2", false], ["A-6", true]])
    assert.match(products[1].errors[0], /lines 3 to 6 of the file.*were not read/)
  }
  // A name with a line break in it is fine, also with a comma.
  assert.ok(one('A,"Bag, red\r\nand blue, big",36.5,1400,20').request)
})

test("values out of step are caught when the extra cell is blank or its column has no name", () => {
  const fees = `${HEAD},Marketplace fee (%),Payment fee (%)`
  assert.match(load(`${fees}\nA,Bag,45,1,680,12,,`).products[0].errors[0], /8 values, but there are 7 columns/)
  assert.match(load(`${HEAD},\nA,Bag,36,50,1400,20`).products[0].errors[0], /under a column with no name/)
  assert.ok(load(`${HEAD},\nA,Bag,36.50,1400,20,`).products[0].request)
})

test("an assumed currency, percentage or VAT basis is said", () => {
  const assumed = (text, method) => load(text, { method }).warnings.at(-1) ?? ""
  assert.match(assumed("SKU,Price,Unit cost,Freight,Marketplace fee\nA,45,20,8,5.4"), /"Price" \(in USD\), "Unit cost" \(in INR\), "Freight" \(in INR\), "Marketplace fee" \(as a percentage\)/)
  assert.match(assumed("SKU,Price,Unit cost,Fulfilment\nA,24,6.5,3.2", "GB_GB_SELLER_VAT"), /"Price" \(in GBP, including VAT\)\. If/)
  assert.equal(load(`${HEAD}\nA,Bag,36,1400,20`).warnings.length, 0)
  // "VAT" alone is not taken as a rate, and a price on the wrong basis stops the file.
  assert.equal(open("SKU,Price,VAT,Unit cost,Fulfilment\nA,24,4,6,3", "GB_GB_SELLER_VAT").columns[2].key, null)
  assert.match(open("SKU,Price without sales tax,Unit cost,Fulfilment\nA,24,6,3", "GB_GB_SELLER_VAT").problems[0], /must be in GBP, including VAT/)
  assert.match(open("SKU,Price incl VAT,Unit cost,Freight\nA,24,6,3").problems[0], /without US sales tax/)
})

test("a blank shared value is kept apart from a row's own problem", () => {
  const { products } = load(`${HEAD},Marketplace fee (%)\nA,,36,1400,20,12\nB,,36,1400,20,12 pct\nC,,36,1400,20,`, { shared: { ...SHARED, marketplaceFeePercent: "" } })
  assert.deepEqual(products.map((p) => [p.missing, p.errors.length]), [[[], 0], [[], 1], [["marketplaceFeePercent"], 1]])
})

test("short rows are read, and said", () => {
  const { products, warnings } = load(`${HEAD},Marketplace fee (%)\nA,Bag,36.5,1400,20`)
  assert.ok(products[0].request)
  assert.match(warnings[0], /Row 2 is shorter/)
})

test("duplicate SKUs are both calculated and both marked; blank and shortened SKUs too", () => {
  const { products, warnings } = load(`${HEAD}\nab-1,,36,1400,20\nAB-1 ,,36,1400,20\n007,,36,1400,20\n7,,36,1400,20\n,,36,1400,20\n8.90123E+12,,36,1400,20`)
  assert.ok(products.every((p) => p.request))
  assert.deepEqual(products.map((p) => p.notes), [["Same SKU as row 3."], ["Same SKU as row 2."], [], [], ["This row has no SKU."], ["Excel may have shortened this SKU. Format the column as text."]])
  assert.deepEqual(warnings, ["One SKU appears more than once: ab-1 (rows 2, 3). Each row is calculated on its own."])
})

test("likely misreadings are pointed out: fees as fractions, rates the wrong way round", () => {
  const { warnings } = load(`${HEAD},Marketplace fee (%),Exchange rate\nA,,36,1400,20,0.12,0.0119\nB,,36,1400,20,0.15,0.0119`)
  assert.match(warnings[0], /below 1%/)
  assert.match(warnings[1], /INR for 1 USD/)
})

test("1, 500 and 501 products, and none", () => {
  const file = (count) => `${HEAD}\n${Array.from({ length: count }, (_, n) => `S${n},Bag,36.5,1400,20`).join("\n")}\n,,,,\n`
  assert.equal(load(file(1)).products.length, 1)
  const full = load(file(500))
  assert.deepEqual([full.file.problems, full.products.length], [[], 500])
  assert.match(open(file(501)).problems[0], /501 products. The limit is 500.*Nothing was left out/)
  assert.match(open(HEAD).problems[0], /no products/)
})

// ---------------------------------------------------------------- equal to the single form

test("600 generated products build the same request as typing them into Full costs", () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const number = (low, high, places) => (low + random() * (high - low)).toFixed(places)
  let compared = 0
  for (const method of METHODS) {
    for (const style of ["dot", "comma"]) {
      const form = formFor(method)
      const separator = style === "dot" ? "," : ";"
      const keys = [...columns.rowKeysFor(form), ...columns.sharedKeysFor(form), "otherCosts", "advertisingPerUnit", "unitsPerOrder", "marketplaceFeePerOrder"]
      const write = (text) => {
        if (style === "comma") return text.replace(".", ",")
        return text.length > 6 && random() < 0.5 ? `"${Number(text.split(".")[0]).toLocaleString("en-US")}.${text.split(".")[1]}"` : text
      }
      const typedRows = Array.from({ length: 75 }, () =>
        Object.fromEntries(keys.map((key) => {
          if (columns.isShared(key) && random() < 0.5) return [key, ""]
          if (["otherCosts", "advertisingPerUnit", "marketplaceFeePerOrder"].includes(key) && random() < 0.5) return [key, ""]
          if (key === "unitsPerOrder") return [key, String(1 + Math.floor(random() * 5))]
          return [key, write(key.endsWith("Percent") ? number(0, 20, 1) : key === "exchangeRate" ? number(60, 100, 4) : number(1, 9000, 2))]
        })))
      const text = [
        ["SKU", ...keys.map((key) => `"${columns.templateHeader(key, form)}"`)].join(separator),
        ...typedRows.map((row, n) => [`S${n}`, ...keys.map((key) => row[key])].join(separator)),
      ].join("\r\n")
      const { products, file } = load(text, { method })
      assert.equal(file.format, style)
      products.forEach((product, n) => {
        const typed = Object.fromEntries(Object.entries(typedRows[n]).filter(([, v]) => v !== "").map(([k, v]) => [k, { text: v.replaceAll('"', ""), editing: false }]))
        const single = typed.exchangeRate ? { ...form, rateEnteredOn: "" } : form
        const built = f.buildFullRequest(single, f.resolveFull(single, typed, style))
        assert.equal(built.kind, "ok")
        assert.deepEqual(product.request, built.request)
        compared += 1
      })
    }
  }
  assert.equal(compared, 600)
})

// ---------------------------------------------------------------- results

const answer = (row, risk, profit, tested, extra = {}) => ({
  row, risk, errors: [],
  result: { profit, status: risk === "loses_money" ? "LOSS" : "PROFITABLE", statusNote: null, marginPercent: "10.00", breakEvenPrice: "30.00", ...extra },
  riskTest: { freight: "30", exchangeRate: "79.8", profit: tested, status: "LOSS", statusNote: null },
})
const joined = () => {
  const { products } = load(`${HEAD}\nA10,Bag,36,1400,20\nA9,Hat,36,1400,20\nB,Cap,36,1400,20\nC,Tie,36,x,20\nD,Belt,36,1400,20\nE,Sock,36,1400,20`)
  const answers = new Map([answer(2, "healthy", "9.00", "4.00"), answer(3, "loses_money", "-12.34", "-20.00", { breakEvenPrice: null }), answer(4, "at_risk", "5.00", "-3.00"),
    { row: 6, risk: null, result: null, riskTest: null, errors: [{ field: "price", message: "Must be greater than 0" }] }].map((a) => [a.row, a]))
  return results.joinResults(products, answers)
}

test("every product keeps a row, and the summary counts them all", () => {
  const rows = joined()
  assert.deepEqual(rows.map((r) => [r.product.row, r.group]), [[2, "healthy"], [3, "loses_money"], [4, "at_risk"], [5, "error"], [6, "error"], [7, "error"]])
  assert.deepEqual(rows[4].errors, ["Selling price: Must be greater than 0"])
  assert.match(rows[5].errors[0], /No answer/)
  assert.equal(results.summaryText(rows), "6 products: 1 loses money, 1 at risk, 1 healthy, 3 errors")
  assert.equal(results.summaryText(rows.slice(0, 1)), "1 product: 0 lose money, 0 at risk, 1 healthy, 0 errors")
})

test("worst first, other orders, filters and search", () => {
  const rows = joined()
  const order = (key, descending = false) => results.sortRows(rows, { key, descending }).map((r) => r.product.row)
  assert.deepEqual(order("worst"), [5, 6, 7, 3, 4, 2])
  assert.deepEqual(order("profit"), [3, 4, 2, 5, 6, 7])
  assert.deepEqual(order("profit", true), [2, 4, 3, 5, 6, 7]) // rows without a figure stay last
  assert.deepEqual(order("breakEven"), [2, 4, 3, 5, 6, 7])
  assert.deepEqual(order("sku").slice(0, 2), [3, 2]) // A9 before A10
  assert.deepEqual(results.filterRows(rows, "error", "").length, 3)
  assert.deepEqual(results.filterRows(rows, "all", " hat").map((r) => r.product.sku), ["A9"])
})

test("the export is safe for a spreadsheet and keeps negative numbers", () => {
  for (const risky of ["=1+1", "+1", "-5", "@x", "\t=1", "\r=1", " =1+1", "＝1", "－5"]) {
    assert.equal(csv.safeText(risky), `'${risky}`)
    assert.equal(csv.unsafeText(csv.safeText(risky)), risky)
  }
  for (const fine of ["A-5", "O'Neil", "'quoted'", "5=5", ""]) assert.equal(csv.unsafeText(csv.safeText(fine)), fine)

  const rows = joined()
  rows[1].product.sku = "-5"
  rows[1].product.name = '=HYPERLINK("x"),1'
  const dot = results.exportResults(rows, "USD", "dot", ",")
  const line = dot.split("\r\n").find((l) => l.includes("HYPERLINK"))
  assert.equal(line, `'-5,"'=HYPERLINK(""x""),1",3,Loses money,-12.34,10.00,,-20.00,,No price covers these costs.,84,12,0,2,0,None`) // the values used come last
  const comma = results.exportResults(rows, "USD", "comma", ";")
  assert.ok(comma.startsWith("\ufeff") && comma.includes(";-12,34;10,00;;-20,00;"))
  assert.equal(csv.parseCsv(csv.decodeCsv(bytes(comma)).text, ";").rows.length, rows.length + 1)
  assert.ok(results.exportResults(rows, "USD", "comma", ",").includes(',"-12,34",')) // quoted when the separator is a comma
})

// ---------------------------------------------------------------- the server

const manyProducts = (count) => load(`${HEAD}\n${Array.from({ length: count }, (_, n) => `SECRET-${n},Hidden name,36.5,1400,20`).join("\n")}`).products
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers })
async function run(products, respond, answers = new Map()) {
  const real = globalThis.fetch
  const sent = []
  const waits = []
  let onTheWay = 0
  const controller = new AbortController()
  globalThis.fetch = async (url, options) => {
    sent.push(options.body)
    assert.equal(onTheWay, 0) // never two batches at once
    onTheWay += 1
    await new Promise((resolve) => setTimeout(resolve))
    onTheWay -= 1
    return respond(JSON.parse(options.body), sent.length, controller)
  }
  try {
    const end = await api.runBulk("IN_US_DAP", products, answers, { signal: controller.signal, onProgress: () => {}, onWait: (...wait) => waits.push(wait) })
    return { end, sent, waits, answers }
  } finally {
    globalThis.fetch = real
  }
}
const calculated = (body) => reply(200, { rows: body.rows.map(({ row }) => answer(row, "healthy", "1.00", "0.50")) })

test("500 products go out in 10 batches, one at a time, without SKUs or names", async () => {
  const { end, sent, answers } = await run(manyProducts(500), calculated)
  assert.deepEqual([end, sent.length, answers.size], ["done", 10, 500])
  assert.ok(sent.every((body) => !body.includes("SECRET") && !body.includes("Hidden")))
  assert.deepEqual(Object.keys(JSON.parse(sent[0]).rows[0].values).sort(), ["exchangeRate", "freight", "freightCurrency", "fxFeePercent", "marketplaceFeePercent", "paymentFeePercent", "price", "productCost", "rateEnteredOn", "rateIncludesMargin", "returnRatePercent"].sort())
})

test("a run that stops half-way goes on from there", async () => {
  const products = manyProducts(250)
  const first = await run(products, (body, call) => (call === 2 ? reply(502, {}) : calculated(body)))
  assert.deepEqual([first.end, first.answers.size], ["unreachable", 50])
  const second = await run(products, calculated, first.answers)
  assert.deepEqual([second.end, second.sent.length, second.answers.size], ["done", 4, 250])
})

test("the batch size and waiting time fit the server and the host", async () => {
  const { readFileSync } = await import("node:fs")
  const schemas = readFileSync(new URL("../../backend/finance/fullcosts/bulk/schemas.py", import.meta.url), "utf8")
  assert.equal(Number(/^MAX_ROWS = (\d+)/m.exec(schemas)[1]), api.BATCH_SIZE)
  assert.ok(api.GIVE_UP_AFTER_MS > 90_000 && api.GIVE_UP_AFTER_MS < 120_000) // Render wakes in about 60 s, Vercel stops at 120 s
})

test("a batch does not need AbortSignal.any, which some supported browsers lack", async () => {
  const real = AbortSignal.any
  AbortSignal.any = undefined
  try {
    assert.equal((await run(manyProducts(3), calculated)).end, "done")
  } finally {
    AbortSignal.any = real
  }
})

test("a rate limit waits and carries on; other refusals stop", async () => {
  const limited = await run(manyProducts(5), (body, call) => (call === 1 ? reply(429, { limit: "bulk" }, { "retry-after": "1" }) : calculated(body)))
  assert.deepEqual([limited.end, limited.waits], ["done", [[1, "limit"]]])
  const busy = await run(manyProducts(5), (body, call) => (call === 1 ? reply(429, { detail: "Busy" }, { "retry-after": "1" }) : calculated(body)))
  assert.deepEqual([busy.end, busy.waits], ["done", [[1, "busy"]]])
  for (const [status, end] of [[404, "off"], [422, "refused"], [413, "refused"], [500, "unreachable"]]) {
    assert.equal((await run(manyProducts(1), () => reply(status, {}))).end, end)
  }
  assert.equal((await run(manyProducts(1), () => { throw new TypeError("offline") })).end, "unreachable")
  assert.equal((await run(manyProducts(3), (body) => reply(200, { rows: calculated && [answer(body.rows[0].row, "healthy", "1", "1")] }))).end, "unreachable") // rows missing
  assert.equal((await run(manyProducts(3), (body, call, controller) => { controller.abort(); throw new DOMException("x", "AbortError") })).end, "aborted")
})
