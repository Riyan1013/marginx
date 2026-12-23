// Tests for lib/costmodel/form.ts. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// The app's bundler resolves "./x" to "./x.ts"; Node needs to be told.
registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const f = await import("./form.ts")

const TODAY = "2026-12-23"
const METHODS = f.SELLING_METHODS.map((m) => m.value)
const build = (form, typed = {}, style = "dot") => f.buildFullRequest(form, f.resolveFull(form, typed, style))
const request = (form, typed, style) => {
  const built = build(form, typed, style)
  assert.equal(built.kind, "ok", JSON.stringify(built))
  return built.request
}
const type = (values) => Object.fromEntries(Object.entries(values).map(([k, text]) => [k, { text, editing: false }]))
/** Every number filled in with a legal, recognisable value. */
const filled = (method) => {
  const form = f.exampleForm(method, TODAY)
  for (const key of Object.keys(form.text)) if (form.text[key] === "") form.text[key] = "3"
  return form
}
const switchTo = (form, method, typed = {}) =>
  f.switchMethod(form, typed, f.resolveFull(form, typed, "dot").values, method, TODAY)

test("each way of selling asks for 7 to 12 main fields", () => {
  const count = (method) => f.layoutFor(f.blankForm(method)).main.filter((k) => !k.endsWith("Currency")).length
  assert.deepEqual(METHODS.map(count), [9, 11, 7, 7])
})

test("the examples are the approved ones", () => {
  assert.deepEqual(request(f.exampleForm("IN_US_DDP", TODAY)), {
    sellingMethod: "IN_US_DDP", price: "100.00", productCost: "1680.00", freight: "672.00", freightCurrency: "INR",
    customsValue: "80.00", dutyRatePercent: "10", marketplaceFeePercent: "12", paymentFeePercent: "0",
    exchangeRate: "84", rateEnteredOn: TODAY, fxFeePercent: "2", returnRatePercent: "0", rateIncludesMargin: false,
  })
  assert.deepEqual(request(f.exampleForm("GB_GB_SELLER_VAT", TODAY)), {
    sellingMethod: "GB_GB_SELLER_VAT", price: "120.00", vatRatePercent: "20", productCost: "40.00", fulfilment: "8.00",
    marketplaceFeePercent: "10", paymentFeePercent: "0", returnRatePercent: "0", feeBase: "price_with_tax", homeCurrency: "GBP",
  })
})

test("a field that is not on the screen is never sent, whatever it holds", () => {
  for (const from of METHODS) {
    for (const to of METHODS) {
      const { form } = switchTo(filled(from), to)
      // Force a value into every field, including the hidden ones.
      for (const key of Object.keys(form.text)) form.text[key] = "3"
      const visible = new Set(f.visibleFields(form))
      const sent = Object.keys(request(form)).filter((k) => k !== "sellingMethod" && k !== "rateIncludesMargin")
      assert.deepEqual(sent.filter((k) => !visible.has(k)), [], `${from} -> ${to}`)
    }
  }
})

test("changing country clears amounts, keeps the percentages, and says so", () => {
  const { form, notice } = switchTo(filled("IN_US_DDP"), "GB_GB_SELLER_VAT")
  const left = Object.entries(form.text).filter(([, v]) => v !== "")
  assert.deepEqual(left, [["vatRatePercent", "20"], ["marketplaceFeePercent", "12"], ["paymentFeePercent", "0"], ["returnRatePercent", "0"]])
  assert.match(notice, /now in GBP.*were cleared, including More costs\. Still in use from before: marketplace fee 12%, payment fee 0%, return rate 0%\. Check that they still apply\./)
  // Text still being typed goes too.
  const typed = switchTo(f.blankForm("IN_US_DAP", TODAY), "GB_GB_SELLER_VAT", type({ price: "50", returnRatePercent: "4,5" }))
  assert.deepEqual(Object.keys(typed.typed), ["returnRatePercent"])
  assert.ok(typed.notice)
  // Settings and a changed VAT rate count as well.
  const base = f.blankForm("GB_GB_SELLER_VAT", TODAY)
  assert.ok(switchTo({ ...base, feeBase: "price_without_tax" }, "IN_US_DAP").notice)
  assert.ok(switchTo({ ...base, text: { ...base.text, vatRatePercent: "0" } }, "IN_US_DAP").notice)
  assert.equal(switchTo(base, "IN_US_DAP").notice, null)
  // Nothing typed: nothing to announce.
  assert.equal(switchTo(f.blankForm("IN_US_DAP", TODAY), "GB_GB_SELLER_VAT").notice, null)
})

test("changing who pays duty keeps the figures in view and says what changed", () => {
  const { form, notice } = switchTo(f.exampleForm("IN_US_DDP", TODAY), "IN_US_DAP")
  assert.match(notice, /buyer now pays import duty.*More costs.*no longer reduces/)
  assert.deepEqual(f.moreInUse(form, form.text), ["Customs value per unit", "Duty rate"])
  assert.equal(request(form).sellingMethod, "IN_US_DAP")
  assert.match(switchTo(form, "IN_US_DDP").notice, /You now pay import duty/)
  assert.equal(switchTo(f.exampleForm("GB_GB_SELLER_VAT", TODAY), "GB_GB_MARKETPLACE_VAT").notice, null)
})

test("another payout currency, or a rate with the fee inside, clears what it replaces", () => {
  const uk = f.exampleForm("GB_GB_MARKETPLACE_VAT", TODAY)
  const inr = f.changeHomeCurrency(uk, {}, "INR").form
  assert.deepEqual(build(inr), { kind: "missing", missing: ["exchangeRate", "fxFeePercent"] })
  inr.text.exchangeRate = "110"
  inr.text.fxFeePercent = "2"
  assert.equal(request(inr).exchangeRate, "110")
  const eur = f.changeHomeCurrency(inr, type({ exchangeRate: "110" }), "EUR")
  assert.equal(eur.form.text.exchangeRate, "")
  assert.deepEqual(eur.typed, {})
  const back = request(f.changeHomeCurrency(inr, {}, "GBP").form)
  assert.ok(!("exchangeRate" in back) && !("fxFeePercent" in back) && !("rateIncludesMargin" in back))

  const allIn = f.changeRateIncludesMargin(f.exampleForm("IN_US_DAP", TODAY), type({ fxFeePercent: "2" }), true)
  const sent = request(allIn.form, allIn.typed)
  assert.equal(sent.rateIncludesMargin, true)
  const ukAllIn = f.changeRateIncludesMargin(inr, {}, true).form
  assert.ok(f.moreInUse(ukAllIn, ukAllIn.text).includes("Rate includes the provider's fee"))
  assert.ok(!("fxFeePercent" in sent))
  assert.equal(build(f.changeRateIncludesMargin(allIn.form, {}, false).form).kind, "missing") // must be typed again
})

test("blank main fields are reported as missing, never sent as zero", () => {
  assert.equal(build(f.blankForm(null)).kind, "empty")
  for (const method of METHODS) {
    assert.equal(build(f.blankForm(method, TODAY)).kind, "empty")
    const main = f.layoutFor(f.blankForm(method)).main.filter((k) => k in f.blankForm(null).text)
    for (const key of main) {
      const form = f.exampleForm(method, TODAY)
      form.text[key] = ""
      assert.deepEqual(build(form), { kind: "missing", missing: [key] })
    }
  }
})

test("the switch message gives each kept rate as the user sees it", () => {
  const form = f.blankForm("IN_US_DAP", TODAY)
  const typed = type({ returnRatePercent: "4,5" })
  const resolved = f.resolveFull(form, typed, "comma")
  const { notice } = f.switchMethod(form, typed, resolved.values, "GB_GB_SELLER_VAT", TODAY, resolved.shown)
  assert.equal(notice, "Still in use from before: return rate 4,5%. Check that it still applies.")
})

test("dates are written out", () => {
  assert.equal(f.longDate("2026-12-23"), "23 Dec 2026")
  assert.equal(f.longDate("2026-01-05"), "5 Jan 2026")
  assert.equal(f.longDate(""), "")
})

test("both number formats give the same request", () => {
  const blank = f.blankForm("IN_US_DAP", TODAY)
  const same = { marketplaceFeePercent: "12", paymentFeePercent: "0", freight: "672", returnRatePercent: "0" }
  const dot = request(blank, type({ ...same, price: "36.50", productCost: "1,400.25", exchangeRate: "84.5", fxFeePercent: "2.5" }), "dot")
  const comma = request(blank, type({ ...same, price: "36,50", productCost: "1.400,25", exchangeRate: "84,5", fxFeePercent: "2,5" }), "comma")
  assert.deepEqual(comma, dot)
  assert.equal(dot.productCost, "1400.25")
})

test("switching number format never changes a value already read", () => {
  const form = f.exampleForm("IN_US_DAP", TODAY)
  const typed = type({ productCost: "1,234" })
  const before = f.resolveFull(form, typed, "dot")
  assert.equal(before.notes.productCost.kind, "ambiguous")
  const pinned = f.pinFull(form, typed, before)
  assert.deepEqual(request(pinned.form, pinned.typed, "comma"), request(form, typed, "dot"))
})

test("wrong text and units that are not whole are errors", () => {
  const form = f.exampleForm("IN_US_DAP", TODAY)
  assert.ok(build(form, type({ price: "abc" })).errors.price)
  for (const text of ["0", "1.5", "-2"]) assert.ok(build(form, type({ unitsPerOrder: text })).errors.unitsPerOrder, text)
  assert.equal(request(form, type({ unitsPerOrder: "3" })).unitsPerOrder, 3)
})

test("costs under More costs are named while it is closed", () => {
  const form = f.exampleForm("IN_US_DAP", TODAY)
  assert.deepEqual(f.moreInUse(form, form.text), [])
  form.text.advertisingPercent = "8"
  assert.deepEqual(f.moreInUse(form, form.text), ["Advertising, % of price"])
})

test("the return assumptions follow what is typed", () => {
  const form = f.exampleForm("GB_GB_SELLER_VAT", TODAY)
  const say = (typed, style = "dot") => f.returnAssumptions(form, f.resolveFull(form, typed, style))
  const usual = "Assumes a full refund, fees returned, no return shipping cost, and stock not resold. Change under More costs."
  assert.equal(say({}), usual)
  assert.equal(say(type({ refundPercent: "100", returnShipping: "0" })), usual)
  assert.equal(
    say(type({ returnShipping: "8", recoveredValue: "20,5", feeRefundPercent: "50" }), "comma"),
    "Assumes a full refund, 50% of fees returned, £8,00 return shipping, and stock worth £20,50. Change under More costs. These count only when the return rate is above 0.",
  )
  assert.ok(!say(type({ returnShipping: "8", returnRatePercent: "5" })).includes("count only"))
})
