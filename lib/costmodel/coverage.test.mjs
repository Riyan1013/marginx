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
  assert.deepEqual(extras(form), ["tax", "conversion"])
  assert.doesNotMatch(coverage(form).summary, /no currency conversion/)
})
