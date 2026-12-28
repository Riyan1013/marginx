// Tests for moving Best and Worst with Base, undo, and the "out of order" warnings. Run with: pnpm test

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
const m = await import("./move-rates.ts")
const f = await import("./form.ts")
const q = await import("./quote.ts")
const { orderWarnings } = await import("./scenario-order.ts")
const { DEMO_FORM } = await import("./demo.ts")
const { parseStore } = await import("../analyses/store.ts")

const USD_INR = { base: "USD", quoted: "INR" }
const INR_USD = { base: "INR", quoted: "USD" }
const REFERENCE = { kind: "reference", source: "Frankfurter", date: "2026-12-28" }
const pairOf = (form) => q.quotePair(form.exchangeRateQuote, form.sourceCurrency, form.targetCurrency)
const withOwn = (best, worst, base = "84") => m.withRates(DEMO_FORM, { best, base, worst }, { kind: "typed", date: "2026-12-01" })

// ---------------------------------------------------------------- moving

test("the demo at 92.83: Best becomes 97.25 and Worst 88.41", () => {
  const offer = m.moveOffer(DEMO_FORM, "92.83", USD_INR)
  assert.deepEqual(offer, {
    from: { best: "88", base: "84", worst: "80" },
    moved: { best: "97.25", base: "92.83", worst: "88.41" },
    scenarios: ["best", "worst"],
  })
  assert.deepEqual(m.ratesOf(DEMO_FORM), offer.from) // asking changes nothing
})

test("written the other way round, the same rates come out", () => {
  const flipped = f.flipRateQuote(DEMO_FORM)
  const offer = m.moveOffer(flipped, q.invertRateText("92.83"), INR_USD)
  const back = Object.fromEntries(Object.entries(offer.moved).map(([key, rate]) => [key, q.invertRateText(rate)]))
  assert.deepEqual(back, { best: "97.25", base: "92.83", worst: "88.41" })
  assert.deepEqual(offer.scenarios, ["best", "worst"])
  // The backend's own inverse (10 digits) gives the same as our rewriting of 92.83.
  assert.equal(m.moveRate(flipped.best.exchangeRate, flipped.base.exchangeRate, "0.01077237962", INR_USD), offer.moved.best)
})

test("rounds like the new rate, never to fewer than 4 digits", () => {
  const move = (rate, from, to, pair = USD_INR) => m.moveRate(rate, from, to, pair)
  assert.equal(move("88", "84", "92.8"), "97.22")
  assert.equal(move("88", "84", "93"), "97.43")
  assert.equal(move("1.12", "1.08", "1.0696", { base: "EUR", quoted: "USD" }), "1.1092")
  assert.equal(move("160", "150", "157.325", { base: "USD", quoted: "JPY" }), "167.813")
  assert.equal(move("0.62", "0.6", "0.5912", { base: "JPY", quoted: "INR" }), "0.6109")
  assert.equal(move("2.01", "2", "1"), "1.005")
  assert.equal(move("2.01", "200", "100.50"), "1.01") // exactly 1.01005
  assert.equal(move("1.005", "10", "10.00"), "1.005")
  assert.equal(move("3", "2", "0.67"), "1.005") // a half survives binary rounding
})

test("moving there and back stays within rounding, in every pair and both directions", () => {
  for (const source of ["AUD", "CAD", "CNY", "EUR", "GBP", "INR", "JPY", "USD"]) {
    for (const target of ["AUD", "CAD", "CNY", "EUR", "GBP", "INR", "JPY", "USD"]) {
      if (source === target) continue
      const pair = { base: source, quoted: target }
      const moved = Number(m.moveRate("1.05", "1", "1.1", pair))
      assert.ok(Math.abs(moved / (1.05 * 1.1) - 1) < 0.0006, `${source}/${target}: ${moved}`)
    }
  }
})

test("only a scenario with its own rate is asked about", () => {
  const best = m.moveOffer(withOwn("88", ""), "92.83", USD_INR)
  assert.deepEqual([best.scenarios, best.moved], [["best"], { best: "97.25", base: "92.83", worst: "" }])
  const worst = m.moveOffer(withOwn("", "80"), "92.83", USD_INR)
  assert.deepEqual([worst.scenarios, worst.moved], [["worst"], { best: "", base: "92.83", worst: "88.41" }])
  assert.equal(m.moveOffer(withOwn("", ""), "92.83", USD_INR), null)
})

test("no question without a percentage to move by, and unreadable rates stay as typed", () => {
  assert.equal(m.moveOffer(withOwn("88", "80", ""), "92.83", USD_INR), null)
  assert.equal(m.moveOffer(withOwn("88", "80", "abc"), "92.83", USD_INR, { "base.exchangeRate": "bad" }), null)
  assert.equal(m.moveOffer(withOwn("88", "80", "92.83"), "92.83", USD_INR), null) // Base does not move
  const offer = m.moveOffer(withOwn("1.2.3", "80"), "92.83", USD_INR, { "best.exchangeRate": "bad" })
  assert.deepEqual([offer.scenarios, offer.moved.best], [["worst"], "1.2.3"])
})

test("only the rates change", () => {
  const { moved } = m.moveOffer(DEMO_FORM, "92.83", USD_INR)
  const next = m.withRates(DEMO_FORM, moved, REFERENCE)
  assert.deepEqual(m.withRates(next, m.ratesOf(DEMO_FORM), DEMO_FORM.rateOrigin), DEMO_FORM)
  assert.deepEqual(next.rateOrigin, REFERENCE)
})

// ---------------------------------------------------------------- undo

function take(form, move) {
  const pair = pairOf(form)
  const { from, moved } = m.moveOffer(form, "92.83", pair)
  const after = move ? moved : { ...from, base: "92.83" }
  return { form: m.withRates(form, after, REFERENCE), change: { pair, before: from, after, origin: form.rateOrigin } }
}
const undo = (form, change) => {
  const now = m.undoable(change, form, pairOf(form))
  return now && m.withRates(form, now.before, now.origin)
}

test("undo brings back every rate and where it came from", () => {
  for (const move of [true, false]) {
    for (const start of [DEMO_FORM, withOwn("88", ""), withOwn("", "80")]) {
      const { form, change } = take(start, move)
      assert.deepEqual(undo(form, change), start)
    }
  }
  const unrecorded = { ...DEMO_FORM } // an older save
  delete unrecorded.rateOrigin
  const { form, change } = take(unrecorded, true)
  assert.equal(JSON.stringify(undo(form, change)), JSON.stringify(unrecorded))
})

test("undo still works after writing the rate the other way round", () => {
  const { form, change } = take(DEMO_FORM, true)
  const flipped = undo(f.flipRateQuote(form), change)
  assert.deepEqual(m.ratesOf(flipped), m.ratesOf(f.flipRateQuote(DEMO_FORM)))
  assert.deepEqual(undo(f.flipRateQuote(f.flipRateQuote(form)), change), DEMO_FORM)
})

test("swapping the markets clears Best and Worst, so undo never puts them back", () => {
  const { form, change } = take(DEMO_FORM, true)
  assert.equal(undo(f.swapMarkets(form).form, change), null)
})

test("undo never overwrites a later edit or another pair", () => {
  const { form, change } = take(DEMO_FORM, true)
  assert.equal(m.undoable(change, f.setValue(form, "best.exchangeRate", "99"), USD_INR), null)
  assert.equal(m.undoable(change, f.setValue(form, "base.exchangeRate", "90"), USD_INR), null)
  assert.equal(m.undoable(change, form, { base: "EUR", quoted: "INR" }), null)
  assert.equal(m.undoable(change, form, null), null)
  assert.equal(m.undoable(null, form, USD_INR), null)
  assert.deepEqual(undo(f.setValue(form, "base.sellingPrice", "40.00"), change).base.sellingPrice, "40.00") // other edits stay
})

// ---------------------------------------------------------------- saving

test("an analysis saved after moving, or after undo, reopens the same", () => {
  const reopen = (form) =>
    parseStore(JSON.stringify({ version: 1, analyses: [{ id: "a", name: "W", savedAt: "2026-12-28T10:00:00Z", form }] }))[0].form
  const { form, change } = take(DEMO_FORM, true)
  assert.deepEqual(reopen(form), form)
  const { request } = f.buildRequest(f.resolveForm(reopen(form), {}, "comma").values)
  assert.deepEqual([request.base.exchangeRate, request.best.exchangeRate, request.worst.exchangeRate], [92.83, 97.25, 88.41])
  assert.deepEqual(reopen(undo(form, change)), DEMO_FORM)
})

// ---------------------------------------------------------------- out of order

const BASE = { sellingPrice: 36, exchangeRate: 92.83, productCost: 1400, otherFixedCosts: 100, shippingCost: 6, platformFeePercent: 12, paymentFeePercent: 2.9 }
const result = (own, profits, quote = "source_per_target") => ({
  exchangeRateQuote: quote,
  targetCurrency: "USD",
  scenarios: Object.fromEntries(
    ["base", "best", "worst"].map((key) => [key, { inputs: { ...BASE, ...own.base, ...own[key] }, netProfit: profits[key] }]),
  ),
})
const say = (own, profits, quote, style = "dot") => orderWarnings(result(own, profits, quote), style)

test("says nothing while Best >= Base >= Worst", () => {
  assert.deepEqual(say({}, { best: 9, base: 8, worst: 1 }), [])
  assert.deepEqual(say({}, { best: 8, base: 8, worst: 8 }), [])
  assert.deepEqual(say({ best: { exchangeRate: 92.8299 } }, { best: 7.9999, base: 8, worst: 1 }), []) // both show $8.00
})

test("says why Best makes less or Worst makes more", () => {
  assert.deepEqual(say({ best: { exchangeRate: 88 } }, { best: 7, base: 8, worst: 1 }), [
    "Best makes less profit than Base, because its own exchange rate (88) is less favourable than Base's (92.83).",
  ])
  assert.deepEqual(say({ worst: { exchangeRate: 95.5 } }, { best: 9, base: 8, worst: 8.5 }, undefined, "comma"), [
    "Worst makes more profit than Base, because its own exchange rate (95,5) is more favourable than Base's (92,83).",
  ])
  assert.deepEqual(say({ best: { shippingCost: 9, sellingPrice: 35, platformFeePercent: 10 } }, { best: 5, base: 8, worst: 1 }), [
    "Best makes less profit than Base, because its own selling price and shipping cost are less favourable than Base's.",
  ])
  assert.deepEqual(say({ best: { productCost: 1500 }, worst: { paymentFeePercent: 1 } }, { best: 7, base: 8, worst: 9 }), [
    "Best makes less profit than Base, because its own product cost is less favourable than Base's.",
    "Worst makes more profit than Base, because its own payment fee is more favourable than Base's.",
  ])
})

test("written the other way round, a higher rate is the less favourable one", () => {
  const own = { base: { exchangeRate: 0.01077 }, best: { exchangeRate: 0.01136 } }
  assert.deepEqual(say(own, { best: 7, base: 8, worst: 1 }, "target_per_source"), [
    "Best makes less profit than Base, because its own exchange rate (0.01136) is less favourable than Base's (0.01077).",
  ])
})

test("never blames the rate when nothing is converted, or an input that helps", () => {
  const own = { base: { productCost: 0, otherFixedCosts: 0 }, best: { exchangeRate: 80, shippingCost: 9 } }
  assert.deepEqual(say(own, { best: 5, base: 8, worst: 1 }), [
    "Best makes less profit than Base, because its own shipping cost is less favourable than Base's.",
  ])
  assert.deepEqual(say({ best: { sellingPrice: 50 } }, { best: 5, base: 8, worst: 1 }), [
    "Best makes less profit than Base. Check its inputs under Scenario assumptions.",
  ])
})
