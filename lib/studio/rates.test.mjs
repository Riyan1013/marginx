// Tests for exchange-rate sources, dates and warnings, and for saved analyses. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// The app's bundler resolves "./x" to "./x.ts" and "@/x" to the project root; Node needs to be told.
const root = new URL("../../", import.meta.url)
registerHooks({
  resolve: (specifier, context, next) => {
    const path = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier
    return next(/^(\.{1,2}\/|file:)/.test(path) && !/\.\w+$/.test(path) ? `${path}.ts` : path, context)
  },
})
const r = await import("./rates.ts")
const q = await import("./quote.ts")
const f = await import("./form.ts")
const full = await import("../costmodel/form.ts")
const { DEMO_FORM, isDemoForm } = await import("./demo.ts")
const { parseStore } = await import("../analyses/store.ts")

const TODAY = "2026-12-28"
const USD_INR = { base: "USD", quoted: "INR" }
const INR_USD = { base: "INR", quoted: "USD" }
const latest = (changes = {}) => ({
  base: "USD", quote: "INR", rate: "92.83", source: "Frankfurter",
  rateDate: "2026-12-24", fetchedAt: "2026-12-28T06:00:00Z", status: "latest", ...changes,
})
const typed = (date = TODAY) => ({ kind: "typed", date })
const reference = (date = "2026-12-24") => ({ kind: "reference", source: "Frankfurter", date })
const warn = (changes) => r.rateWarnings({ origin: typed(), rate: 92, pair: USD_INR, latest: latest(), today: TODAY, ...changes })

// ---------------------------------------------------------------- words

test("says where a rate came from", () => {
  assert.equal(r.originText(reference()), "Reference rate from Frankfurter, 24 Dec 2026")
  assert.equal(r.originText(typed()), "Typed by you on 28 Dec 2026")
  assert.equal(r.originText(typed("")), "Typed by you")
  assert.equal(r.originText({ kind: "example" }), "Example rate, not a current one")
  assert.equal(r.originText(undefined), "Rate date not recorded")
})

// ---------------------------------------------------------------- the answer

test("only accepts a rate for the pair and direction asked for", () => {
  assert.deepEqual(r.readLatestRate(latest(), USD_INR), latest())
  assert.equal(r.readLatestRate(latest(), INR_USD), null)
  assert.equal(r.readLatestRate(latest(), { base: "EUR", quoted: "INR" }), null)
  for (const bad of [
    { rate: 92.83 }, { rate: "0" }, { rate: "-1" }, { rate: "abc" }, { rate: "" }, { rate: undefined }, { rate: "NaN" },
    { rateDate: "24 Dec" }, { rateDate: "2026-02-30" }, { rateDate: undefined }, { source: undefined }, { status: "old" }, { fetchedAt: null },
  ]) {
    assert.equal(r.readLatestRate(latest(bad), USD_INR), null, JSON.stringify(bad))
  }
  for (const bad of [null, "x", [], {}]) assert.equal(r.readLatestRate(bad, USD_INR), null)
})

test("the rate is stored in the form's own format, whatever its size", () => {
  for (const [rate, stored] of [["92.83", "92.83"], ["0.01077237962", "0.01077237962"], ["1234.5", "1234.5"], ["1.085", "1.085"], ["0.004761904762", "0.004761904762"]]) {
    assert.equal(r.storedRate(latest({ rate })), stored)
  }
})

test("a taken rate reads the same in both number formats, with no note", () => {
  for (const rate of ["92.83", "1.085", "0.01077237962", "1.147842057"]) {
    const form = f.withRate(DEMO_FORM, r.storedRate(latest({ rate })), reference())
    for (const [style, shown] of [["dot", rate], ["comma", rate.replace(".", ",")]]) {
      const resolved = f.resolveForm(form, {}, style)
      assert.equal(resolved.shown.base.exchangeRate, shown)
      assert.equal(resolved.notes["base.exchangeRate"], undefined)
      assert.equal(f.buildRequest(resolved.values).request.base.exchangeRate, Number(rate))
    }
  }
})

// ---------------------------------------------------------------- direction

test("the pair asked for is the direction the form shows, in both quotes", () => {
  assert.deepEqual(q.quotePair("source_per_target", "INR", "USD"), USD_INR) // INR costs, USD sales: 1 USD = ... INR
  assert.deepEqual(q.quotePair("target_per_source", "INR", "USD"), INR_USD)
  assert.deepEqual(q.quotePair("target_per_source", "USD", "INR"), USD_INR) // USD costs, INR sales
})

test("writing a taken rate the other way round keeps the rate and its origin", () => {
  const form = f.withRate(DEMO_FORM, "92.83", reference())
  const flipped = f.flipRateQuote(form)
  assert.equal(flipped.exchangeRateQuote, "target_per_source")
  assert.ok(Math.abs(Number(flipped.base.exchangeRate) * 92.83 - 1) < 1e-8)
  assert.deepEqual(flipped.rateOrigin, reference())
  assert.equal(f.flipRateQuote(flipped).base.exchangeRate, "92.83")
})

test("swapping keeps the rate and its origin; another currency clears both", () => {
  const form = f.withRate(DEMO_FORM, "92.83", reference())
  const swapped = f.swapMarkets(form).form
  assert.equal(swapped.base.exchangeRate, "92.83")
  assert.deepEqual(q.quotePair(swapped.exchangeRateQuote, swapped.sourceCurrency, swapped.targetCurrency), USD_INR)
  assert.deepEqual(swapped.rateOrigin, reference())
  const changed = f.changeMarket(form, "target", "GB", "GBP").form
  assert.equal(changed.base.exchangeRate, "")
  assert.equal("rateOrigin" in changed, false)
  assert.deepEqual(f.changeMarket(form, "target", "PA", "USD").form.rateOrigin, reference()) // same currency
})

test("taking a rate changes the Base rate and nothing else", () => {
  const next = f.withRate(DEMO_FORM, "92.83", reference())
  assert.deepEqual({ ...next, base: { ...next.base, exchangeRate: "84" }, rateOrigin: DEMO_FORM.rateOrigin }, DEMO_FORM)
})

// ---------------------------------------------------------------- warnings

test("warns when a rate is more than 5 days old, not at 5", () => {
  assert.deepEqual(warn({ origin: reference("2026-12-23") }), [])
  assert.deepEqual(warn({ origin: reference("2026-12-22") }), ["This rate is 6 days old. Check it is still current."])
  assert.deepEqual(warn({ origin: typed("2026-12-23") }), [])
  assert.deepEqual(warn({ origin: typed("2026-12-01") }), ["You typed this rate 27 days ago. Check it is still current."])
  assert.deepEqual(warn({ origin: reference("2026-12-29") }), []) // published ahead of this device's date
})

test("days are counted across clock changes, months and years", () => {
  assert.equal(r.daysBetween("2026-03-28", "2026-03-30"), 2)
  assert.equal(r.daysBetween("2026-12-30", "2027-01-04"), 5)
  assert.equal(r.daysBetween("2028-02-28", "2028-03-01"), 2)
  assert.equal(r.daysBetween("", TODAY), null)
})

test("warns when a typed rate is more than 10% away, not at 10%", () => {
  const far = ["More than 10% away from the reference rate of 24 Dec 2026. Check for a typing mistake."]
  const at = (rate, reference = "100") => warn({ rate, latest: latest({ rate: reference }) })
  assert.deepEqual(at(110), [])
  assert.deepEqual(at(90), [])
  assert.deepEqual(at(110.01), far)
  assert.deepEqual(at(89.99), far)
  assert.deepEqual(at(9.283, "92.83"), far) // a slipped decimal point
  assert.deepEqual(warn({ origin: undefined, rate: 60 }), far) // an older save: typed, with no date
})

test("the 10% warning is the same whichever way the rate is written", () => {
  for (const rate of [70, 83.5, 83.6, 84, 92.83, 102.1, 102.2, 120]) {
    const there = warn({ rate })
    const back = warn({ rate: 1 / rate, pair: INR_USD, latest: latest({ base: "INR", quote: "USD", rate: "0.01077237962" }) })
    assert.deepEqual(back, there, String(rate))
  }
  assert.equal(warn({ rate: 0.0119, pair: USD_INR }).length, 1) // written the wrong way round
})

test("no 10% warning without a reference rate, a readable rate, or for a reference or example rate", () => {
  assert.deepEqual(warn({ rate: 60, latest: null }), [])
  assert.deepEqual(warn({ rate: null }), [])
  assert.deepEqual(warn({ rate: 0 }), [])
  assert.deepEqual(warn({ rate: 60, origin: reference() }), [])
  assert.deepEqual(warn({ rate: 60, origin: { kind: "example" } }), [])
})

// ---------------------------------------------------------------- saved analyses

const OLD_FORM = {
  productName: "Wallet", sourceMarket: "IN", targetMarket: "US", sourceCurrency: "INR", targetCurrency: "USD",
  exchangeRateQuote: "source_per_target",
  base: { productCost: "1,400.00", otherFixedCosts: "100.00", shippingCost: "6.00", sellingPrice: "36.00", platformFeePercent: "12", paymentFeePercent: "2.9", exchangeRate: "84" },
  best: { ...f.blankValues(), exchangeRate: "88" },
  worst: { ...f.blankValues(), exchangeRate: "80" },
}
const store = (form) => JSON.stringify({ version: 1, analyses: [{ id: "a", name: "Wallet", savedAt: "2026-10-01T10:00:00Z", form }] })
const reopen = (form) => parseStore(store(form))[0].form

test("an analysis saved before this opens unchanged, with no rate date", () => {
  const form = reopen(OLD_FORM)
  assert.deepEqual(form, OLD_FORM)
  assert.equal(JSON.stringify(form), JSON.stringify(OLD_FORM))
  assert.equal(r.originText(form.rateOrigin), "Rate date not recorded")
  const { request } = f.buildRequest(f.resolveForm(form, {}, "comma").values)
  assert.equal(request.base.exchangeRate, 84)
  assert.deepEqual([request.best, request.worst], [{ exchangeRate: 88 }, { exchangeRate: 80 }])
})

test("a much older save, without markets or a quote, keeps its meaning too", () => {
  const { sourceMarket, targetMarket, exchangeRateQuote, ...oldest } = OLD_FORM
  const form = reopen(oldest)
  assert.deepEqual([form.sourceMarket, form.targetMarket, form.exchangeRateQuote], [sourceMarket, targetMarket, exchangeRateQuote])
  assert.equal("rateOrigin" in form, false)
})

test("a new analysis keeps its rate's source and date", () => {
  for (const origin of [reference(), typed(), typed(""), { kind: "example" }]) {
    assert.deepEqual(reopen({ ...OLD_FORM, rateOrigin: origin }), { ...OLD_FORM, rateOrigin: origin })
  }
})

test("a damaged origin counts as not recorded and never loses the analysis", () => {
  for (const origin of [
    null, "typed", 5, [], {}, { kind: "live" }, { kind: "typed" }, { kind: "typed", date: "yesterday" },
    { kind: "reference", source: "Frankfurter", date: "2026-13-01" }, { kind: "reference", date: TODAY }, { kind: "reference", source: " ", date: TODAY },
  ]) {
    assert.deepEqual(reopen({ ...OLD_FORM, rateOrigin: origin }), OLD_FORM, JSON.stringify(origin))
  }
})

test("the origin is never sent to the engine", () => {
  const { request } = f.buildRequest({ ...OLD_FORM, rateOrigin: reference() })
  assert.deepEqual(request, f.buildRequest(OLD_FORM).request)
  assert.equal(JSON.stringify(request).includes("Origin"), false)
})

test("the demo is recognised with or without its rate's origin", () => {
  const { rateOrigin, ...savedBefore } = DEMO_FORM
  assert.deepEqual(rateOrigin, { kind: "example" })
  assert.ok(isDemoForm(DEMO_FORM) && isDemoForm(savedBefore))
  assert.equal(isDemoForm(f.withRate(DEMO_FORM, "92.83", reference())), false)
})

// ---------------------------------------------------------------- Full costs

const request = (form) => full.buildFullRequest(form, full.resolveFull(form, {}, "dot"))
const REFERENCE = reference()

test("Full costs asks for the pair its rate is written in", () => {
  assert.deepEqual(full.ratePair(full.blankForm("IN_US_DAP")), USD_INR)
  assert.deepEqual(full.ratePair(full.blankForm("IN_US_DDP")), USD_INR)
  assert.equal(full.ratePair(full.blankForm("GB_GB_SELLER_VAT")), null) // nothing is converted
  assert.equal(full.ratePair(full.blankForm(null)), null)
  for (const homeCurrency of ["INR", "USD", "EUR"]) {
    assert.deepEqual(full.ratePair({ ...full.blankForm("GB_GB_SELLER_VAT"), homeCurrency }), { base: "GBP", quoted: homeCurrency })
  }
})

test("a reference rate changes only the rate, and is not called 'entered on'", () => {
  const before = full.exampleForm("IN_US_DAP", TODAY)
  const after = full.withReferenceRate(before, "92.83", REFERENCE)
  assert.deepEqual(full.fullRateOrigin(before), { kind: "example" })
  assert.deepEqual(full.fullRateOrigin(after), REFERENCE)
  assert.ok(!full.visibleFields(after).includes("rateEnteredOn"))
  const { rateEnteredOn, ...rest } = request(before).request
  assert.equal(rateEnteredOn, TODAY)
  assert.deepEqual(request(after).request, { ...rest, exchangeRate: "92.83" })
})

test("the conversion fee is counted once: never twice, never dropped silently", () => {
  const example = full.exampleForm("IN_US_DAP", TODAY)
  const kept = full.withReferenceRate(example, "92.83", REFERENCE)
  assert.deepEqual([request(kept).request.fxFeePercent, request(kept).request.rateIncludesMargin], ["2", false])
  const included = full.changeRateIncludesMargin(example, {}, true).form
  const taken = full.withReferenceRate(included, "92.83", REFERENCE)
  assert.equal(taken.rateIncludesMargin, false)
  assert.deepEqual(request(taken), { kind: "missing", missing: ["fxFeePercent"] }) // asked for, not assumed
  const again = full.changeRateIncludesMargin(kept, {}, true).form
  assert.equal(request(again).request.fxFeePercent, undefined)
})

test("editing a taken rate makes it typed by you, today", () => {
  const taken = full.withReferenceRate(full.exampleForm("IN_US_DAP", "2026-12-01"), "92.83", REFERENCE)
  const edited = full.rateTypedToday(taken, TODAY)
  assert.deepEqual(full.fullRateOrigin(edited), typed())
  assert.ok(full.visibleFields(edited).includes("rateEnteredOn"))
})

test("another payout currency or country drops the old rate's origin", () => {
  const uk = full.withReferenceRate({ ...full.blankForm("GB_GB_SELLER_VAT", TODAY), homeCurrency: "INR" }, "125", REFERENCE)
  assert.equal("rateOrigin" in full.changeHomeCurrency(uk, {}, "EUR").form, false)
  const values = full.resolveFull(uk, {}, "dot").values
  assert.equal("rateOrigin" in full.switchMethod(uk, {}, values, "IN_US_DAP", TODAY).form, false)
})
