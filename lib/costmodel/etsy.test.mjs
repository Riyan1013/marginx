// Tests for lib/costmodel/etsy.ts. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const f = await import("./form.ts")
const e = await import("./etsy.ts")

const TODAY = "2026-12-29"
const typing = (text) => ({ text, editing: true })
const fee = (value, detail = "why") => ({ value, detail })
const answerFor = (country, values) => ({
  sellingMethod: country === "IN" ? "IN_US_DAP" : "GB_GB_SELLER_VAT", country, feeBase: "price_with_tax", rateUnavailable: false,
  warnings: [], checkedOn: TODAY, checkIsOld: false, sources: [],
  fees: Object.fromEntries(e.FEE_KEYS.map((key, i) => [key, fee(values[i])])),
})
const INDIA = answerFor("IN", ["6.55", "0.2", "5", "0.297619"])
const UK = answerFor("GB", ["6.98", "0.16", "4", "0.2"])
const etsy = (answer, more = {}) => ({ ...e.OTHER, name: "etsy", answer, ...more })
const resolve = (form, typed, market, style = "dot") => f.resolveFull(e.withEtsyFees(form, market), typed, style)
const boxes = (form, typed, market, style) => e.FEE_KEYS.map((key) => resolve(form, typed, market, style).shown[key])
const build = (form, typed, market, style = "dot") => {
  const resolved = resolve(form, typed, market, style)
  return e.buildWithEtsy(f.buildFullRequest(form, resolved), form, resolved, market, style)
}
/** The example with fees the user typed, then Etsy chosen and its answer in. */
const choose = (form, typed, market, name, style) => e.chooseMarketplace(form, typed, resolve(form, typed, market, style), market, name)
const chosen = (method = "IN_US_DAP", answer = INDIA) => {
  const change = choose(f.exampleForm(method, TODAY), { paymentFeePercent: typing("2,9") }, e.OTHER, "etsy")
  return { ...change, market: { ...change.market, answer } }
}

test("without Etsy nothing changes: the same form, request and result as before", () => {
  for (const { value: method } of f.SELLING_METHODS) {
    const form = f.exampleForm(method, TODAY)
    assert.equal(e.withEtsyFees(form, e.OTHER), form)
    const resolved = f.resolveFull(form, {}, "dot")
    const built = f.buildFullRequest(form, resolved)
    assert.equal(e.buildWithEtsy(built, form, resolved, e.OTHER, "dot"), built)
    assert.equal(e.etsyRequest(form, resolved, e.OTHER, "dot"), null)
    assert.equal(e.offsiteAdRequest(built, e.OTHER, "dot"), null)
    for (const { value: to } of f.SELLING_METHODS) {
      const { market, ...change } = e.switchMethodWithEtsy(form, {}, resolved, e.OTHER, to, TODAY)
      assert.deepEqual(change, f.switchMethod(form, {}, resolved.values, to, TODAY, resolved.shown))
      assert.equal(market, e.OTHER)
    }
    assert.deepEqual(e.loadWithEtsy(form, e.OTHER), { form, typed: {}, market: e.OTHER })
  }
})

test("Etsy fills exactly four boxes, in both number formats", () => {
  const { form, typed, market } = chosen()
  assert.deepEqual(boxes(form, typed, market), ["6.55", "0.20", "5", "0.297619"])
  assert.deepEqual(boxes(form, typed, market, "comma"), ["6,55", "0,20", "5", "0,297619"])
  const before = f.exampleForm("IN_US_DAP", TODAY)
  const after = e.withEtsyFees(form, market)
  assert.deepEqual(Object.keys(before.text).filter((key) => before.text[key] !== after.text[key]).sort(), [...e.FEE_KEYS].sort())
  assert.equal(after.text.fxFeePercent, "2") // the user's, untouched
  assert.equal(after.text.returnRatePercent, "0")
  for (const style of ["dot", "comma"]) {
    const built = build(form, typed, market, style)
    assert.equal(built.kind, "ok")
    assert.deepEqual(e.FEE_KEYS.map((key) => built.request[key]), ["6.55", "0.20", "5", "0.297619"])
  }
})

test("undo brings back what was there, typed text and fee base included", () => {
  const start = { ...f.exampleForm("GB_GB_SELLER_VAT", TODAY), feeBase: "price_without_tax" }
  const typed = { paymentFeePercent: typing("2,9"), price: typing("99") }
  const change = choose(start, typed, e.OTHER, "etsy")
  assert.equal(change.form.feeBase, "price_with_tax")
  assert.deepEqual(change.typed, { price: typing("99") })
  const back = e.undoMarketplace(change.form, change.typed, change.undo)
  assert.deepEqual(back, {
    form: { ...start, text: { ...start.text, paymentFeePercent: "2.9" } }, typed: { price: typing("99") }, market: e.OTHER,
  })
  // What was typed elsewhere meanwhile is kept.
  const later = { ...change.form, text: { ...change.form.text, productCost: "41.00" } }
  assert.equal(e.undoMarketplace(later, change.typed, change.undo).form.text.productCost, "41.00")
})

test("undo gives back the same number after a change of number format", () => {
  const form = f.exampleForm("IN_US_DAP", TODAY)
  const typed = { marketplaceFeePerOrder: typing("1.125"), paymentFeePerOrder: typing("abc") }
  const change = choose(form, typed, e.OTHER, "etsy")
  const back = e.undoMarketplace(change.form, change.typed, change.undo)
  assert.equal(resolve(back.form, back.typed, back.market, "comma").values.marketplaceFeePerOrder, "1.125")
  assert.equal(back.typed.paymentFeePerOrder.text, "abc") // not a number: given back as typed
})

test("leaving Etsy brings the fee base back, unless the user changed it meanwhile", () => {
  const start = { ...f.exampleForm("GB_GB_SELLER_VAT", TODAY), feeBase: "price_without_tax" }
  const change = choose(start, {}, e.OTHER, "etsy")
  assert.equal(choose(change.form, change.typed, change.market, "other").form.feeBase, "price_without_tax")
  const usual = choose(f.exampleForm("GB_GB_SELLER_VAT", TODAY), {}, e.OTHER, "etsy")
  assert.equal(choose({ ...usual.form, feeBase: "price_without_tax" }, {}, usual.market, "other").form.feeBase, "price_without_tax")
  assert.equal(choose(usual.form, {}, usual.market, "other").form.feeBase, "price_with_tax")
})

test("a tax rate on the fees stays in its own country", () => {
  const { form, typed, market } = chosen()
  const taxed = { ...market, tax: typing("18") }
  const uk = e.switchMethodWithEtsy(form, typed, resolve(form, typed, taxed), taxed, "GB_GB_SELLER_VAT", TODAY)
  assert.equal(uk.market.tax, undefined)
  assert.match(uk.notice, /The tax rate on them was cleared/)
  const ddp = e.switchMethodWithEtsy(form, typed, resolve(form, typed, taxed), taxed, "IN_US_DDP", TODAY)
  assert.equal(ddp.market.tax.text, "18")
})

test("choosing Other takes Etsy's figures out and keeps typed ones; undo returns to Etsy", () => {
  const { form, typed, market } = chosen()
  const own = e.ownFee(market, "marketplaceFeePercent")
  const mine = { ...typed, marketplaceFeePercent: typing("8") }
  const other = choose(form, mine, own, "other")
  assert.deepEqual(boxes(other.form, other.typed, other.market), ["8", "", "", ""])
  const back = e.undoMarketplace(other.form, other.typed, other.undo)
  assert.deepEqual(boxes(back.form, back.typed, back.market), ["8", "0.20", "5", "0.297619"])
})

test("a typed fee stays through every new answer until its reset", () => {
  const { form, typed, market } = chosen()
  let own = e.ownFee(market, "marketplaceFeePercent")
  assert.equal(e.ownFee(own, "marketplaceFeePercent"), own)
  const mine = { ...typed, marketplaceFeePercent: typing("8") }
  own = { ...own, ads: "15", answer: answerFor("IN", ["21.55", "0.6", "5.9", "0.3"]) }
  assert.deepEqual(boxes(form, mine, own), ["8", "0.60", "5.9", "0.30"])
  const values = resolve(form, mine, own).values
  assert.equal(e.changedFrom("marketplaceFeePercent", form, own, values), 21.55)
  assert.equal(e.changedFrom("paymentFeePercent", form, own, values), null)
  // Cleared is changed too, and it is not filled in again by itself.
  const cleared = { ...mine, marketplaceFeePercent: typing("") }
  assert.equal(e.changedFrom("marketplaceFeePercent", form, own, resolve(form, cleared, own).values), 21.55)
  // Typing Etsy's own figure leaves nothing to mark.
  assert.equal(e.changedFrom("marketplaceFeePercent", form, own, resolve(form, { marketplaceFeePercent: typing("21,55") }, own).values), null)
  const reset = e.resetFee(form, mine, own, "marketplaceFeePercent")
  assert.deepEqual(boxes(reset.form, reset.typed, reset.market), ["21.55", "0.60", "5.9", "0.30"])
  // Another marketplace has no such fees to own.
  assert.equal(e.ownFee(e.OTHER, "paymentFeePercent"), e.OTHER)
})

test("another country gets its own fees, and never the old ones", () => {
  const { form, typed, market } = chosen()
  const change = e.switchMethodWithEtsy(form, typed, resolve(form, typed, market), market, "GB_GB_SELLER_VAT", TODAY)
  // India's answer is still the last one: nothing of it shows, and nothing is calculated.
  assert.deepEqual(boxes(change.form, change.typed, change.market), ["", "", "", ""])
  assert.equal(e.currentAnswer(change.form, change.market), null)
  assert.match(change.notice, /return rate 0%.*Etsy's fees change to the ones for sellers in the UK\.$/)
  assert.doesNotMatch(change.notice, /marketplace fee|payment fee/)
  assert.deepEqual(boxes(change.form, change.typed, { ...change.market, answer: UK }), ["6.98", "0.16", "4", "0.20"])
  // Within a country they are the same fees.
  const same = e.switchMethodWithEtsy(form, typed, resolve(form, typed, market), market, "IN_US_DDP", TODAY)
  assert.deepEqual(boxes(same.form, same.typed, same.market), ["6.55", "0.20", "5", "0.297619"])
  assert.equal(same.notice, null)
})

test("a typed percentage survives a change of country; a typed amount goes with its currency", () => {
  const { form, market } = chosen()
  const own = { ...market, own: ["marketplaceFeePercent", "paymentFeePerOrder"] }
  const typed = { marketplaceFeePercent: typing("8"), paymentFeePerOrder: typing("9") }
  const change = e.switchMethodWithEtsy(form, typed, resolve(form, typed, own), own, "GB_GB_MARKETPLACE_VAT", TODAY)
  assert.deepEqual(change.market.own, ["marketplaceFeePercent"])
  assert.match(change.notice, /marketplace fee 8%/)
  assert.deepEqual(boxes(change.form, change.typed, { ...change.market, answer: UK }), ["8", "0.16", "4", "0.20"])
})

test("the request names only what the fees depend on", () => {
  const { form, typed, market } = chosen()
  const ask = (changes = {}, more = {}, style = "dot") =>
    e.etsyRequest(form, resolve(form, { ...typed, ...changes }, market, style), { ...market, ...more }, style)
  assert.deepEqual(ask(), { sellingMethod: "IN_US_DAP", offsiteAds: "none", exchangeRate: "84" })
  assert.deepEqual(ask({ unitsPerOrder: typing("3"), price: typing("1.000,00") }, { ads: "15" }), {
    sellingMethod: "IN_US_DAP", offsiteAds: "15", exchangeRate: "84", unitsPerOrder: 3, price: "1000.00",
  })
  assert.equal(ask({}, { tax: typing("7,5") }, "comma").taxOnFeesPercent, "7.5")
  assert.equal(ask({}, { tax: typing("101") }), null)
  assert.equal(ask({}, { tax: typing("-1") }), null)
  // A figure that is not usable is left out; its own field says what is wrong.
  for (const bad of ["", "0", "abc", "-5"]) assert.equal("exchangeRate" in ask({ exchangeRate: typing(bad) }), false, bad)
  for (const bad of ["0", "1.5", "x"]) assert.equal("unitsPerOrder" in ask({ unitsPerOrder: typing(bad) }), false, bad)
  // The UK's payout rate has nothing to do with Etsy's fees.
  const uk = { ...f.exampleForm("GB_GB_SELLER_VAT", TODAY), homeCurrency: "INR" }
  uk.text.exchangeRate = "110"
  assert.deepEqual(e.etsyRequest(uk, resolve(uk, {}, etsy(UK)), etsy(UK), "dot"), { sellingMethod: "GB_GB_SELLER_VAT", offsiteAds: "none" })
})

test("a fee that could not be worked out is asked for, not counted as 0", () => {
  const noRate = answerFor("GB", ["6.98", null, "4", "0.2"])
  const { form, typed, market } = chosen("GB_GB_SELLER_VAT", noRate)
  assert.deepEqual(build(form, typed, market), { kind: "missing", missing: ["marketplaceFeePerOrder"] })
  const own = e.ownFee(market, "marketplaceFeePerOrder")
  assert.equal(build(form, { marketplaceFeePerOrder: typing("0.16") }, own).request.marketplaceFeePerOrder, "0.16")
  assert.equal(build(form, { marketplaceFeePerOrder: typing("0") }, own).kind, "ok") // 0 is an answer
  assert.equal(build(form, { marketplaceFeePerOrder: typing("") }, own).kind, "missing")
  // Etsy's fees could not be loaded: all four.
  assert.deepEqual(build(form, typed, { ...market, answer: null, failed: true }).missing.sort(), [...e.FEE_KEYS].sort())
  // India without a rate: the rate is what is missing.
  const india = chosen("IN_US_DAP", answerFor("IN", ["6.55", "0.2", "5", null]))
  assert.deepEqual(build(india.form, { exchangeRate: typing("") }, india.market), { kind: "missing", missing: ["exchangeRate"] })
  // A tax rate that is not a percentage stops the result as well.
  assert.equal(build(form, typed, { ...market, answer: UK, tax: typing("200") }).kind, "invalid")
})

test("asking Etsy again fills a box that was typed in and cleared, and keeps typed ones", () => {
  const { form, market } = chosen("GB_GB_SELLER_VAT", answerFor("GB", ["6.98", null, "4", "0.2"]))
  const own = { ...market, answeredFor: "x", own: ["marketplaceFeePerOrder", "paymentFeePercent"] }
  const typed = { marketplaceFeePerOrder: typing(""), paymentFeePercent: typing("3") }
  const again = e.askEtsyAgain(form, typed, resolve(form, typed, own), own)
  assert.equal(again.market.answeredFor, null)
  assert.deepEqual(boxes(again.form, again.typed, { ...again.market, answer: UK }), ["6.98", "0.16", "3", "0.20"])
})

test("a cleared percentage does not stay blank in another country", () => {
  const { form, market } = chosen()
  const own = e.ownFee(market, "marketplaceFeePercent")
  const typed = { marketplaceFeePercent: typing("") }
  const change = e.switchMethodWithEtsy(form, typed, resolve(form, typed, own), own, "GB_GB_SELLER_VAT", TODAY)
  assert.deepEqual(boxes(change.form, change.typed, { ...change.market, answer: UK }), ["6.98", "0.16", "4", "0.20"])
})

test("a blank box counts as 0 only when the user cleared it, and then it is marked", () => {
  const { form, market } = chosen("GB_GB_SELLER_VAT", UK)
  const typed = { marketplaceFeePerOrder: typing("") }
  assert.equal(build(form, typed, market).kind, "missing") // blank, but not marked as the user's
  const own = e.ownFee(market, "marketplaceFeePerOrder")
  assert.equal(build(form, typed, own).kind, "ok")
  assert.equal(e.changedFrom("marketplaceFeePerOrder", form, own, resolve(form, typed, own).values), 0.16)
})

test("the example keeps Etsy's fees instead of its own", () => {
  const { market } = chosen()
  const next = e.loadWithEtsy(f.exampleForm("IN_US_DDP", TODAY), { ...market, own: ["paymentFeePercent"] })
  assert.deepEqual(boxes(next.form, next.typed, next.market), ["6.55", "0.20", "5", "0.297619"])
  assert.equal(next.form.text.productCost, "1,680.00")
})

test("the Offsite Ad question carries the same figures as the result", () => {
  const { form, typed, market } = chosen()
  const built = build(form, typed, market)
  assert.deepEqual(e.offsiteAdRequest(built, { ...market, tax: typing("18") }, "dot"), { costs: built.request, offsiteAds: "none", taxOnFeesPercent: "18" })
  const own = { ...market, own: ["marketplaceFeePercent"] }
  assert.ok(e.offsiteAdRequest(built, own, "dot")) // the ad fee comes on top of the typed fee
  assert.equal(e.offsiteAdRequest(built, { ...own, ads: "15" }, "dot"), null) // it is not in the typed fee
  assert.equal(e.offsiteAdRequest({ kind: "empty" }, market, "dot"), null)
})
