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
  assert.equal(p.verdictOf(answer(PROFIT, LOSS)), "Profitable now, loses money in the worst case")
  assert.equal(p.verdictOf(answer(PROFIT, EVEN)), "Profitable now, breaks even in the worst case")
  assert.equal(p.verdictOf(answer(PROFIT, PROFIT)), "Profitable now and in the worst case")
  assert.equal(p.verdictOf(answer(EVEN, PROFIT)), "Breaks even now, profitable in the worst case")
  assert.equal(p.verdictOf(answer(EVEN, LOSS)), "Breaks even now, loses money in the worst case")
  assert.equal(p.verdictOf(answer(LOSS, LOSS)), "Loses money now")
})

test("a worst case that was never entered is said to be missing", () => {
  assert.equal(p.verdictOf(answer(PROFIT, null)), "Profitable now, no separate worst case")
  assert.equal(p.hasWorstCase(answer(PROFIT, null)), false)
  assert.equal(p.hasWorstCase(answer(PROFIT, LOSS)), true)
})

test("a best case that loses money is never called profitable", () => {
  const odd = answer(PROFIT, ["PROFITABLE", 10], ["LOSS", -15])
  assert.equal(p.standingOf(odd), "loses_best")
  assert.equal(p.verdictOf(odd), "Profitable now, but the best case loses money: check its inputs")
  assert.equal(p.verdictOf(answer(PROFIT, null, LOSS)), "Profitable now, but the best case loses money: check its inputs")
  assert.equal(p.matches({ result: { kind: "ok", data: odd } }, "loses_worst"), false)
})

test("a figure rounded to zero keeps its side", () => {
  assert.equal(p.sidedText("$0.00", "LOSS"), "Just below 0")
  assert.equal(p.sidedText("0.0%", "PROFITABLE"), "Just above 0")
  assert.equal(p.sidedText("$0.00", "BREAK_EVEN"), "$0.00")
  assert.equal(p.sidedText("-$0.01", "LOSS"), "-$0.01")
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

// ---------------------------------------------------------------- the list

const ok = (key, ...scenarios) => ({ key, result: { kind: "ok", data: answer(...scenarios) } })
const other = (key, kind) => ({ key, result: { kind } })

test("products needing attention come first, then the lowest margin, whatever the currency", () => {
  const list = [
    other("loading", "loading"),
    ok("fine", ["PROFITABLE", 40], ["PROFITABLE", 20]),
    ok("thin", ["PROFITABLE", 2], ["PROFITABLE", 1], undefined, "JPY"),
    other("down", "unreachable"),
    ok("even", EVEN, ["PROFITABLE", 1]),
    other("bad", "invalid"),
    ok("worst-5", ["PROFITABLE", 1], ["LOSS", -5]),
    ok("worst-50", ["PROFITABLE", 30], ["LOSS", -50]),
    ok("loss-3", ["LOSS", -3], ["LOSS", -90]),
    ok("loss-30", ["LOSS", -30], ["LOSS", -31], undefined, "GBP"),
  ]
  const order = ["loss-30", "loss-3", "worst-50", "worst-5", "bad", "even", "thin", "fine", "down", "loading"]
  assert.deepEqual(p.byAttention(list).map((x) => x.key), order)
  assert.equal(list[0].key, "loading", "the list itself is left as it was")
})

test("the summaries count only what the engine answered, and the worst case includes losses now", () => {
  const list = [
    ok("a", LOSS, ["LOSS", -60]),
    ok("b", PROFIT, LOSS),
    ok("c", PROFIT, null),
    other("d", "invalid"),
    other("e", "unreachable"),
    other("f", "loading"),
  ]
  const { lowest, ...counts } = p.summarise(list)
  assert.deepEqual(counts, { calculated: 3, losesNow: 1, losesWorst: 2, noWorstCase: 1, invalid: 1, waiting: 1, unanswered: 1 })
  assert.equal(lowest.key, "a")
  assert.deepEqual(list.filter((x) => p.matches(x, "loses_worst")).map((x) => x.key), ["a", "b"])
  assert.deepEqual(list.filter((x) => p.matches(x, "loses_now")).map((x) => x.key), ["a"])
  assert.equal(p.summarise([]).lowest, null)
})

// ---------------------------------------------------------------- the band

test("a band crosses zero exactly when a case loses money", () => {
  const crosses = (...scenarios) => p.bandOf(answer(...scenarios)).from < p.ZERO
  assert.equal(crosses(PROFIT, LOSS), true)
  assert.equal(crosses(PROFIT, ["PROFITABLE", 0.5]), false)
  assert.equal(crosses(LOSS, null), true)
})

test("margins beyond the track sit on its end and say so", () => {
  const band = p.bandOf(answer(PROFIT, ["LOSS", -400], ["PROFITABLE", 95]))
  assert.deepEqual([band.from, band.to, band.cutLeft, band.cutRight], [0, 100, true, true])
  const inside = p.bandOf(answer(PROFIT, LOSS))
  assert.deepEqual([inside.cutLeft, inside.cutRight], [false, false])
})

test("a worst case that is better than Base still gives a band from low to high", () => {
  const band = p.bandOf(answer(["PROFITABLE", 10], ["PROFITABLE", 30]))
  assert.ok(band.from < band.to)
  assert.equal(band.base, band.from)
})
