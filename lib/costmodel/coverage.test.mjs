// Tests for lib/costmodel/coverage.ts. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// The app's bundler resolves "./x" to "./x.ts"; Node needs to be told.
registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const f = await import("./form.ts")
const c = await import("./coverage.ts")

const TODAY = "2026-12-28"
const ALWAYS = ["product", "shipping", "other", "fees"]
const coverage = (form, typed = {}) => c.fullCoverage(form, f.resolveFull(form, typed, "dot").values)
const extras = (form, typed) => coverage(form, typed).included.filter((key) => !ALWAYS.includes(key))

test("the quick estimate counts its four costs and nothing else", () => {
  assert.deepEqual(c.QUICK_COVERAGE.included, ALWAYS)
})

test("nothing extra is claimed before a way of selling is chosen", () => {
  assert.deepEqual(coverage(f.blankForm(null)).included, ALWAYS)
  assert.match(coverage(f.blankForm(null)).summary, /Choose how you sell/)
})

test("each way of selling counts only the costs that apply to it", () => {
  const of = (method) => extras(f.exampleForm(method, TODAY))
  assert.deepEqual(of("IN_US_DAP"), ["conversion"])
  assert.deepEqual(of("IN_US_DDP"), ["duty", "conversion"])
  assert.deepEqual(of("GB_GB_SELLER_VAT"), ["tax"])
  assert.deepEqual(of("GB_GB_MARKETPLACE_VAT"), ["tax"])
})

test("under DAP a typed duty rate is still the buyer's cost", () => {
  const form = f.exampleForm("IN_US_DAP", TODAY)
  form.text.customsValue = "80"
  form.text.dutyRatePercent = "10"
  assert.ok(!extras(form).includes("duty"))
  assert.match(coverage(form).summary, /buyer pays import duty/)
})

test("returns and advertising count only when more than 0 is entered", () => {
  for (const { value } of f.SELLING_METHODS) {
    for (const [field, cost] of [["returnRatePercent", "returns"], ["advertisingPerUnit", "advertising"], ["advertisingPercent", "advertising"]]) {
      const form = f.exampleForm(value, TODAY)
      for (const text of ["", "0", "0.00"]) {
        form.text[field] = text
        assert.ok(!extras(form).includes(cost), `${value} ${field} "${text}"`)
      }
      assert.ok(extras(form, { [field]: { text: "5", editing: true } }).includes(cost), `${value} ${field}`)
    }
  }
})

test("a UK payout in another currency is converted", () => {
  const form = { ...f.exampleForm("GB_GB_SELLER_VAT", TODAY), homeCurrency: "EUR" }
  assert.deepEqual(extras(form), ["tax"], "not counted before its fee is entered")
  form.text.fxFeePercent = "2"
  assert.deepEqual(extras(form), ["tax", "conversion"])
  assert.equal(coverage(form).notes.conversion, undefined)
  assert.doesNotMatch(coverage(form).summary, /no currency conversion/)
})

// ---------------------------------------------------------------- the three states

const NEW_COSTS = ["tax", "duty", "conversion", "returns", "advertising"]
const states = (form, typed) => coverage(form, typed).states
const only = (all, keys) => Object.fromEntries(keys.map((key) => [key, all[key]]))

test("before a way of selling is chosen, every added cost can be added and none is counted", () => {
  assert.deepEqual(only(states(f.blankForm(null)), NEW_COSTS), {
    tax: "optional", duty: "optional", conversion: "optional", returns: "optional", advertising: "optional",
  })
  for (const key of NEW_COSTS) assert.equal(c.QUICK_COVERAGE.states[key], "excluded")
})

test("each way of selling: what is counted, what can be added, and why the rest is not", () => {
  const of = (method) => {
    const { states: all, notes } = coverage(f.exampleForm(method, TODAY))
    return [only(all, NEW_COSTS), notes]
  }
  const later = { returns: "optional", advertising: "optional" }
  assert.deepEqual(of("IN_US_DAP"), [{ tax: "excluded", duty: "excluded", conversion: "included", ...later }, { tax: "not calculated", duty: "buyer pays" }])
  assert.deepEqual(of("IN_US_DDP"), [{ tax: "excluded", duty: "included", conversion: "included", ...later }, { tax: "not calculated" }])
  for (const uk of ["GB_GB_SELLER_VAT", "GB_GB_MARKETPLACE_VAT"]) {
    assert.deepEqual(of(uk), [{ tax: "included", duty: "excluded", conversion: "optional", ...later }, { duty: "does not apply" }])
  }
})

test("a cost answered with 0 is not shown as counted", () => {
  for (const [method, field, cost] of [
    ["IN_US_DDP", "dutyRatePercent", "duty"],
    ["IN_US_DDP", "customsValue", "duty"],
    ["IN_US_DAP", "fxFeePercent", "conversion"],
    ["GB_GB_SELLER_VAT", "vatRatePercent", "tax"],
  ]) {
    const form = f.exampleForm(method, TODAY)
    assert.equal(states(form)[cost], "included", `${method} ${cost}`)
    form.text[field] = "0"
    assert.equal(states(form)[cost], "optional", `${method} ${field} 0`)
  }
})

test("no added cost is shown as counted while its field is blank or unreadable", () => {
  for (const { value } of f.SELLING_METHODS) {
    const blank = f.blankForm(value, TODAY)
    // Only the UK VAT rate is filled in from the start.
    assert.deepEqual(extras(blank), value.startsWith("GB") ? ["tax"] : [], value)
    assert.equal(states(blank).other, "optional")
  }
  const ddp = f.exampleForm("IN_US_DDP", TODAY)
  assert.equal(states(ddp, { dutyRatePercent: { text: "ten", editing: true } }).duty, "optional")
})

test("a conversion fee inside the exchange rate counts once the rate is entered", () => {
  const form = { ...f.blankForm("IN_US_DAP", TODAY), rateIncludesMargin: true }
  assert.equal(states(form).conversion, "optional")
  form.text.exchangeRate = "84"
  assert.equal(states(form).conversion, "included")
})

test("other costs count in Full costs once one is entered", () => {
  for (const { value } of f.SELLING_METHODS) {
    const form = f.exampleForm(value, TODAY)
    assert.equal(states(form).other, "optional")
    assert.equal(states(form, { packaging: { text: "2", editing: true } }).other, "included")
  }
})

test("included lists exactly the costs whose state is included", () => {
  for (const { value } of f.SELLING_METHODS) {
    const { states: all, included } = coverage(f.exampleForm(value, TODAY))
    assert.deepEqual(included, c.COSTS.map((cost) => cost.key).filter((key) => all[key] === "included"))
  }
})
