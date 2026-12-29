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
  assert.equal(p.verdictOf(odd), "Profitable now, but the best case loses money")
  assert.equal(p.verdictOf(answer(PROFIT, null, LOSS)), "Profitable now, but the best case loses money")
  assert.equal(p.oddityOf(odd), "Best case is worse than Base. Check this product's scenarios.")
  assert.equal(p.matches({ result: { kind: "ok", data: odd } }, "loses_worst"), false)
})

test("scenarios that contradict their names are pointed out, and nothing else is", () => {
  const odd = (...scenarios) => p.oddityOf(answer(...scenarios))
  // Base was lowered and Worst stayed behind: Base -2.58, Worst 1.33.
  const left = answer(["LOSS", -2.58], ["PROFITABLE", 1.33])
  assert.equal(p.oddityOf(left), "Worst case is better than Base. Check this product's scenarios.")
  assert.equal(p.verdictOf(left), "Loses money now")
  assert.equal(odd(["PROFITABLE", 10], null, ["PROFITABLE", 5]), "Best case is worse than Base. Check this product's scenarios.")
  assert.equal(
    odd(["PROFITABLE", 10], ["PROFITABLE", 12], ["PROFITABLE", 5]),
    "Worst case is better than Base, and best case is worse. Check this product's scenarios.",
  )
  assert.equal(odd(PROFIT, LOSS, ["PROFITABLE", 30]), null)
  assert.equal(odd(PROFIT, null), null)
  assert.equal(odd(["PROFITABLE", 10], ["PROFITABLE", 10.001]), null, "both are shown as $10.00")
  assert.equal(odd(["LOSS", -5], ["LOSS", -9], ["LOSS", -2]), null)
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
    ok("even", EVEN, null),
    other("bad", "invalid"),
    ok("odd", ["PROFITABLE", 45], ["PROFITABLE", 50]),
    ok("worst-5", ["PROFITABLE", 1], ["LOSS", -5]),
    ok("worst-50", ["PROFITABLE", 30], ["LOSS", -50]),
    ok("loss-3", ["LOSS", -3], ["LOSS", -90]),
    ok("loss-30", ["LOSS", -30], ["LOSS", -31], undefined, "GBP"),
  ]
  const order = ["loss-30", "loss-3", "worst-50", "worst-5", "odd", "bad", "even", "thin", "fine", "down", "loading"]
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
  assert.deepEqual(counts, { calculated: 3, losesNow: 1, losesWorst: 2, invalid: 1, waiting: 1, unanswered: 1 })
  assert.equal(lowest.key, "a")
  assert.deepEqual(list.filter((x) => p.matches(x, "loses_worst")).map((x) => x.key), ["a", "b"])
  assert.deepEqual(list.filter((x) => p.matches(x, "loses_now")).map((x) => x.key), ["a"])
  assert.equal(p.summarise([]).lowest, null)
})

test("profitable in every case means all three, and only what the engine answered", () => {
  const every = (...scenarios) => p.matches(ok("a", ...scenarios), "always_profitable")
  assert.equal(every(PROFIT, ["PROFITABLE", 5], ["PROFITABLE", 30]), true)
  assert.equal(every(PROFIT, null), true)
  assert.equal(every(PROFIT, LOSS), false)
  assert.equal(every(PROFIT, EVEN), false)
  assert.equal(every(PROFIT, null, LOSS), false)
  assert.equal(every(EVEN, PROFIT), false)
  assert.equal(every(LOSS, PROFIT), false)
  for (const kind of ["loading", "invalid", "unreachable"]) assert.equal(p.matches(other("b", kind), "always_profitable"), false)
})

test("a filtered list holds exactly the products its card stands for, in the same order", () => {
  const list = p.byAttention([
    ok("fine", PROFIT, ["PROFITABLE", 5]),
    ok("risky", ["PROFITABLE", 1], LOSS),
    ok("losing", LOSS, ["LOSS", -60]),
    ok("left behind", ["LOSS", -40], ["PROFITABLE", 3]),
    ok("even", EVEN, null),
    other("bad", "invalid"),
    other("down", "unreachable"),
    other("busy", "loading"),
  ])
  const keys = (filter) => p.filtered(list, filter).map((x) => x.key)
  assert.deepEqual(keys("loses_now"), ["left behind", "losing"])
  assert.deepEqual(keys("loses_worst"), ["losing", "risky"])
  assert.deepEqual(keys("always_profitable"), ["fine"])
  assert.deepEqual(keys("lowest_margin"), ["left behind"])
  const summary = p.summarise(list)
  assert.equal(keys("loses_now").length, summary.losesNow)
  assert.equal(keys("loses_worst").length, summary.losesWorst)
  assert.equal(p.filtered(list, "lowest_margin")[0], summary.lowest)
})

test("a filter with nothing to show gives an empty list", () => {
  assert.deepEqual(p.filtered([ok("a", PROFIT, null)], "loses_now"), [])
  assert.deepEqual(p.filtered([ok("a", LOSS, null)], "always_profitable"), [])
  assert.deepEqual(p.filtered([other("a", "loading"), other("b", "invalid")], "lowest_margin"), [])
  assert.deepEqual(p.filtered([], "lowest_margin"), [])
})

// ---------------------------------------------------------------- the band

const scaled = (...list) => p.scaleOf(list.map((scenarios, index) => ok(String(index), ...scenarios)))
const WIDE = { from: -50, to: 50 }

test("a band crosses zero exactly when a case loses money", () => {
  const crosses = (...scenarios) => p.bandOf(answer(...scenarios), WIDE).from < p.placeOf(0, WIDE)
  assert.equal(crosses(PROFIT, LOSS), true)
  assert.equal(crosses(PROFIT, ["PROFITABLE", 0.5]), false)
  assert.equal(crosses(LOSS, null), true)
})

test("the scale fits the products, and zero is never at an end", () => {
  assert.deepEqual(scaled([["PROFITABLE", 20], ["LOSS", -10], ["PROFITABLE", 40]]), { from: -10, to: 40 })
  assert.deepEqual(scaled([["PROFITABLE", 40], null]), { from: -10, to: 40 })
  assert.deepEqual(scaled([["LOSS", -40], null]), { from: -40, to: 10 })
  for (const scale of [scaled(), scaled([EVEN, null])]) {
    const zero = p.placeOf(0, scale)
    assert.ok(zero > 15 && zero < 85)
  }
  assert.deepEqual(p.scaleOf([other("a", "loading"), other("b", "invalid")]), WIDE)
})

test("one extreme product does not squash the others", () => {
  const usual = [["PROFITABLE", 20], ["LOSS", -12], ["PROFITABLE", 30]]
  const extreme = [["LOSS", -900], null]
  for (const count of [1, 2, 5, 49]) {
    const scale = scaled(extreme, ...Array(count).fill(usual))
    const band = p.bandOf(answer(...usual), scale)
    assert.ok(band.to - band.from > 40, `${count} others: ${band.to - band.from}`)
    const beyond = p.bandOf(answer(...extreme), scale)
    assert.deepEqual([beyond.from, beyond.base, beyond.cutLeft, beyond.beyond], [0, 0, true, "left"])
    assert.equal(band.beyond, null)
  }
  assert.equal(scaled(extreme).from, -900, "on its own it is not extreme")
})

test("different but ordinary margins all fit", () => {
  const scale = scaled(...[3, 4, 5, 30, 45].map((margin) => [["PROFITABLE", margin], null]))
  assert.equal(scale.to, 45)
})

test("margins beyond the track sit on its end and say so", () => {
  const band = p.bandOf(answer(PROFIT, ["LOSS", -400], ["PROFITABLE", 95]), WIDE)
  assert.deepEqual([band.from, band.to, band.cutLeft, band.cutRight], [0, 100, true, true])
  assert.equal(band.beyond, null, "Base itself is on the track")
  assert.equal(p.bandOf(answer(["PROFITABLE", 95], null), WIDE).beyond, "right")
  const inside = p.bandOf(answer(PROFIT, LOSS), WIDE)
  assert.deepEqual([inside.cutLeft, inside.cutRight], [false, false])
})

test("a worst case that is better than Base still gives a band from low to high", () => {
  const band = p.bandOf(answer(["PROFITABLE", 10], ["PROFITABLE", 30]), WIDE)
  assert.ok(band.from < band.to)
  assert.equal(band.base, band.from)
})

test("a losing product shows the engine's break-even price of the case that loses", () => {
  const priced = (base, worst) => {
    const data = answer(base, worst)
    data.scenarios.base.breakEven = { sellingPrice: { possible: true, price: 28.1 } }
    data.scenarios.worst.breakEven = { sellingPrice: { possible: true, price: 31 } }
    return data
  }
  assert.equal(p.breakEvenText(priced(LOSS, LOSS)), "It breaks even at a price of $28.10.")
  assert.equal(p.breakEvenText(priced(PROFIT, LOSS)), "The worst case breaks even at a price of $31.00.")
  assert.equal(p.breakEvenText(priced(PROFIT, PROFIT)), null)
  const never = priced(LOSS, LOSS)
  never.scenarios.base.breakEven.sellingPrice = { possible: false, reason: "fees" }
  assert.equal(p.breakEvenText(never), "It loses money at any price: fees take 100% or more.")
})

test("zero is always in the middle of the picture, and nothing falls off the scale", () => {
  for (const scale of [{ from: -10, to: 40 }, { from: -80, to: 20 }, { from: -50, to: 50 }]) {
    const even = p.evenScale(scale)
    assert.equal(p.placeOf(0, even), 50)
    assert.ok(even.from <= scale.from && even.to >= scale.to)
  }
})

test("the picture shows every calculated product once, and names those needing attention first", () => {
  const product = (key, data) => ({ key, result: { kind: "ok", data } })
  const few = [product("a", answer(LOSS, LOSS)), { key: "x", result: { kind: "invalid" } }, product("b", answer(PROFIT, null))]
  assert.deepEqual(p.pictured(few).named.map(({ key }) => key), ["a", "b"])
  const many = p.byAttention(Array.from({ length: 20 }, (_, i) => product(`k${i}`, i < 3 ? answer(LOSS, LOSS) : answer(PROFIT, null))))
  const { named, dots } = p.pictured(many)
  assert.equal(named.length, 3)
  assert.ok(named.every((item) => p.standingOf(item.result.data) === "loses_now"))
  assert.equal(new Set([...named, ...dots]).size, 20)
  assert.equal(p.pictured(many.map(({ key }) => product(key, answer(LOSS, LOSS)))).named.length, 5)
})

test("dots on one level never touch", () => {
  const places = [50, 50, 51, 10, 53, 50, 90]
  const levels = p.levelsOf(places, 3)
  for (let a = 0; a < places.length; a++)
    for (let b = 0; b < a; b++) assert.ok(levels[a] !== levels[b] || Math.abs(places[a] - places[b]) >= 3)
  assert.deepEqual(p.levelsOf([], 3), [])
})
