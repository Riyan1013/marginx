// Tests for what the dashboard says about a product. Run with: pnpm test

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
const p = await import("./products.ts")

/** An engine answer with only what the dashboard reads: [status, margin] per scenario. */
const answer = (base, worst, best = base, currency = "USD") => {
  const scenario = ([status, profitMarginPercent], changed) => ({ status, profitMarginPercent, netProfit: profitMarginPercent, changedFields: changed ? ["sellingPrice"] : [] })
  return {
    targetCurrency: currency,
    scenarios: { base: scenario(base, false), worst: scenario(worst ?? base, Boolean(worst)), best: scenario(best, best !== base) },
  }
}
const PROFIT = ["PROFITABLE", 18.8]
const LOSS = ["LOSS", -23.3]
const EVEN = ["BREAK_EVEN", 0]

test("a product is never called profitable without its worst case", () => {
  assert.equal(p.verdictOf(answer(PROFIT, LOSS)), "Profitable now, loses money in worst case")
  assert.equal(p.verdictOf(answer(PROFIT, EVEN)), "Profitable now, breaks even in worst case")
  assert.equal(p.verdictOf(answer(PROFIT, PROFIT)), "Profitable now, profitable in worst case")
  assert.equal(p.verdictOf(answer(EVEN, LOSS)), "Breaks even now, loses money in worst case")
  assert.equal(p.verdictOf(answer(LOSS, LOSS)), "Loses money now")
})

test("a worst case that was never entered is said to be missing", () => {
  assert.equal(p.verdictOf(answer(PROFIT, null)), "Profitable now, no worst case entered")
  assert.equal(p.hasWorstCase(answer(PROFIT, null)), false)
  assert.equal(p.hasWorstCase(answer(PROFIT, LOSS)), true)
})

test("standing: losing now comes before losing in the worst case", () => {
  assert.equal(p.standingOf(answer(LOSS, LOSS)), "loses_now")
  assert.equal(p.standingOf(answer(PROFIT, LOSS)), "loses_worst")
  assert.equal(p.standingOf(answer(EVEN, PROFIT)), "breaks_even")
  assert.equal(p.standingOf(answer(PROFIT, null)), "profitable")
})

test("the rate's date, its age, or that it is not recorded", () => {
  const today = "2026-12-29"
  const text = (origin) => p.rateDateText(origin, today)
  assert.equal(text(undefined), "Rate date not recorded")
  assert.equal(text({ kind: "typed", date: "" }), "Rate date not recorded")
  assert.equal(text({ kind: "typed", date: today }), "Rate typed on 29 Dec 2026")
  assert.equal(text({ kind: "reference", source: "Frankfurter", date: "2026-12-24" }), "Rate from 24 Dec 2026")
  assert.equal(text({ kind: "reference", source: "Frankfurter", date: "2026-12-10" }), "Rate from 10 Dec 2026, 19 days old")
  assert.equal(text({ kind: "example" }), "Example rate, not a current one")
})
