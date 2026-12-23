// Tests for lib/studio/number-input.ts. Run with: pnpm test
// (node --test --experimental-strip-types; no test packages needed.)

import { test } from "node:test"
import assert from "node:assert/strict"
import {
  BAD_SEPARATORS,
  defaultStyleFor,
  fieldState,
  formatNumber,
  noteText,
  plainNumber,
  readNumber,
  readStoredNumber,
  storedText,
} from "./number-input.ts"

// ---------------------------------------------------------------- the old code, copied verbatim

const OLD_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/
function oldParse(text) {
  const cleaned = text.replace(/[,\s]/g, "")
  if (!OLD_PATTERN.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}
function oldFormat(text, kind) {
  const value = oldParse(text)
  if (value === null) return text
  if (kind === "money") {
    return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value)
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: kind === "rate" ? 12 : 6, useGrouping: false }).format(value)
}

const read = (text, kind, style) => {
  const r = readNumber(text, kind, style)
  return r.kind === "number" ? r.value : r.kind
}
const typedNote = (text, kind, style) => {
  const note = fieldState("", { text, editing: false }, kind, style).note
  if (!note) return null
  const { text: words, action } = noteText(note)
  return action ? `${words} ${action.label}` : words
}

// ---------------------------------------------------------------- the regression inputs

// [input, kind, value in dot style, value in comma style, note in dot style, note in comma style]
const CASES = [
  ["36,50", "money", 36.5, 36.5, "Read as 36.50", null],
  ["0,5", "money", 0.5, 0.5, "Read as 0.50", null],
  ["1.400,00", "money", 1400, 1400, "Read as 1400.00", null],
  ["1,400.00", "money", 1400, 1400, null, "Read as 1400,00"],
  ["36.50", "money", 36.5, 36.5, null, "Read as 36,50"],
  ["1400", "money", 1400, 1400, null, null],
  ["84,12345", "rate", 84.12345, 84.12345, "Read as 84.12345", null],
  ["1,234", "money", 1234, 1.234, "Read as 1234.00. Meant 1.234? Use comma decimals", "Read as 1,234. Meant 1234,00? Use dot decimals"],
  ["1.234", "money", 1.234, 1234, "Read as 1.234. Meant 1234.00? Use comma decimals", "Read as 1234,00. Meant 1,234? Use dot decimals"],
  ["1,00,000", "money", 100000, 100000, null, "Read as 100000,00"],
  ["1 234,5", "money", 1234.5, 1234.5, "Read as 1234.50", null],
  ["3,6,5,0", "money", "invalid", "invalid", null, null],
  ["", "money", "empty", "empty", null, null],
  ["-5", "money", -5, -5, null, null],
  ["1234.567", "money", 1234.567, 1234.567, null, "Read as 1234,567"],
  ["12345,678", "money", 12345.678, 12345.678, "Read as 12345.678", null],
  ["2,125", "percent", 2.125, 2.125, "Read as 2.125", null],
  ["2.125", "percent", 2.125, 2.125, null, "Read as 2,125"],
  ["1.085", "rate", 1.085, 1085, "Read as 1.085. Meant 1085? Use comma decimals", "Read as 1085. Meant 1,085? Use dot decimals"],
  ["0,125", "rate", 0.125, 0.125, "Read as 0.125", null],
  ["1.000.000", "money", 1000000, 1000000, "Read as 1000000.00", null],
  ["1 234", "money", 1234, 1234, null, null],
]

for (const [input, kind, dot, comma, dotNote, commaNote] of CASES) {
  test(`reads ${JSON.stringify(input)} as ${kind}`, () => {
    assert.equal(read(input, kind, "dot"), dot, "dot style value")
    assert.equal(read(input, kind, "comma"), comma, "comma style value")
    assert.equal(typedNote(input, kind, "dot"), dotNote, "dot style note")
    assert.equal(typedNote(input, kind, "comma"), commaNote, "comma style note")
  })
}

test("the ambiguous note matches the agreed wording exactly", () => {
  assert.equal(typedNote("1,234", "money", "dot"), "Read as 1234.00. Meant 1.234? Use comma decimals")
})

test("malformed text is never a number", () => {
  for (const text of ["3,6,5,0", "1.2.3", "1,234.5,6", "12 34", "abc", "$36", "36%", "1e5", "--5", "- 5", ".", ",", "1,234,", "36,5.0,1"]) {
    for (const style of ["dot", "comma"]) {
      const reading = readNumber(text, "money", style)
      assert.equal(reading.kind, "invalid", `${JSON.stringify(text)} in ${style} style`)
    }
  }
  assert.equal(readNumber("3,6,5,0", "money", "dot").message, BAD_SEPARATORS)
})

test("an invalid typed field keeps its text and an error, so it is never sent", () => {
  const state = fieldState("36.00", { text: "3,6,5,0", editing: false }, "money", "dot")
  assert.equal(state.error, BAD_SEPARATORS)
  assert.equal(state.shown, "3,6,5,0")
  assert.equal(state.stored, "3,6,5,0")
})

test("percentages: a grouped reading over 100 is never used", () => {
  for (const text of ["2,125", "2.125", "12,345", "99,999", "100,500"]) {
    for (const style of ["dot", "comma"]) {
      const reading = readNumber(text, "percent", style)
      assert.equal(reading.kind, "number")
      assert.ok(reading.value <= 100.5, `${text} in ${style} style read as ${reading.value}`)
      assert.equal(reading.alternative, null)
    }
  }
})

// ---------------------------------------------------------------- display and storage

test("display: money is grouped, percent and rate are not, in the chosen style", () => {
  assert.equal(formatNumber(1400, "money", "dot"), "1,400.00")
  assert.equal(formatNumber(1400, "money", "comma"), "1.400,00")
  assert.equal(formatNumber(1234567.5, "money", "comma"), "1.234.567,50")
  assert.equal(formatNumber(2.9, "percent", "comma"), "2,9")
  assert.equal(formatNumber(1.085, "rate", "comma"), "1,085")
  assert.equal(formatNumber(84, "rate", "comma"), "84")
  assert.equal(plainNumber(1234, "money", "dot"), "1234.00")
  assert.equal(plainNumber(1234, "money", "comma"), "1234,00")
})

test("what a field shows reads back to the same value in the same style", () => {
  const values = [0, 0.5, 1, 1.085, 1.234, 2.125, 36.5, 84, 84.12345, 999, 1000, 1234, 1234.5, 1234.567, 12345.678, 100000, 1234567.89, 0.0119047619]
  for (const kind of ["money", "percent", "rate"]) {
    for (const style of ["dot", "comma"]) {
      for (const value of values) {
        const shown = formatNumber(value, kind, style)
        const back = readNumber(shown, kind, style)
        assert.equal(back.kind, "number", `${shown}`)
        assert.equal(back.value, Number(storedText(value, kind).replace(/,/g, "")), `${kind} ${style} ${shown}`)
      }
    }
  }
})

test("stored text is exactly what the old blur wrote, and reads back the old way", () => {
  const corpus = ["36", "36.5", "1400", "1,400.00", "1400.5", "0.5", "84", "84.12345", "1.085", "0.011904761905", "2.9", "12", "100", "-5", "1234567.891234", "0", "3650"]
  for (const text of corpus) {
    for (const kind of ["money", "percent", "rate"]) {
      const value = oldParse(text)
      assert.equal(storedText(value, kind), oldFormat(text, kind), `${kind} ${text}`)
      assert.equal(readStoredNumber(storedText(value, kind)), oldParse(oldFormat(text, kind)))
    }
  }
})

test("readStoredNumber matches the old parser on every input", () => {
  const corpus = [...CASES.map((c) => c[0]), "1,400.00", "36,50", " 84 ", "+3", ".5", "5.", "1 2 3", "abc", "1e5", "", "-0", "1,2,3.4"]
  for (const text of corpus) assert.equal(readStoredNumber(text), oldParse(text), JSON.stringify(text))
})

// ---------------------------------------------------------------- saved analyses (store version 1)

const SAVED_V1 = {
  version: 1,
  analyses: [
    {
      id: "a1",
      name: "Wallet",
      savedAt: "2026-12-01T10:00:00.000Z",
      form: {
        productName: "Wallet",
        sourceCurrency: "INR",
        targetCurrency: "USD",
        base: { productCost: "1,400.00", otherFixedCosts: "100.00", shippingCost: "6.00", sellingPrice: "36,50", platformFeePercent: "12", paymentFeePercent: "2.125", exchangeRate: "1.085" },
        best: { productCost: "", otherFixedCosts: "", shippingCost: "", sellingPrice: "38.00", platformFeePercent: "", paymentFeePercent: "", exchangeRate: "88" },
        worst: { productCost: "", otherFixedCosts: "", shippingCost: "", sellingPrice: "", platformFeePercent: "", paymentFeePercent: "", exchangeRate: "1 234,5" },
      },
    },
  ],
}
const KIND = {
  productCost: "money",
  otherFixedCosts: "money",
  shippingCost: "money",
  sellingPrice: "money",
  platformFeePercent: "percent",
  paymentFeePercent: "percent",
  exchangeRate: "rate",
}

test("saved analyses keep the same numbers and text in both styles", () => {
  const { form } = SAVED_V1.analyses[0]
  for (const scenario of ["base", "best", "worst"]) {
    for (const [field, text] of Object.entries(form[scenario])) {
      for (const style of ["dot", "comma"]) {
        const state = fieldState(text, undefined, KIND[field], style)
        assert.equal(state.stored, text, "stored text is untouched")
        assert.equal(readStoredNumber(state.stored), oldParse(text), "same number as before")
        assert.equal(state.error, null)
      }
    }
  }
})

test("saved text an earlier version read differently is flagged, not changed", () => {
  const raw = fieldState("36,50", undefined, "money", "dot")
  assert.equal(readStoredNumber(raw.stored), 3650)
  assert.equal(noteText(raw.note).text, "Saved by an earlier version; read as 3650.00, please check")
  assert.equal(raw.shown, "3,650.00")
  const spaced = fieldState("1 234,5", undefined, "rate", "comma")
  assert.equal(noteText(spaced.note).text, "Saved by an earlier version; read as 12345, please check")
  for (const text of ["1,400.00", "100.00", "2.125", "1.085", "84", "12", ""]) {
    assert.equal(fieldState(text, undefined, "money", "dot").note, null, text)
    assert.equal(fieldState(text, undefined, "rate", "comma").note, null, text)
  }
})

// ---------------------------------------------------------------- switching style

test("switching style back and forth changes only how values are shown", () => {
  const states = ["dot", "comma", "dot", "comma", "dot"]
  // Untyped (stored) fields: the stored text never changes.
  for (const [text, kind] of [["1,400.00", "money"], ["1.085", "rate"], ["2.125", "percent"], ["1.234", "money"]]) {
    const seen = states.map((style) => fieldState(text, undefined, kind, style))
    assert.ok(seen.every((s) => s.stored === text), `${text} stays stored as typed`)
    assert.deepEqual(seen.map((s) => s.shown), states.map((style) => formatNumber(readStoredNumber(text), kind, style)))
  }
  // Typed, clear entries: the value never changes.
  for (const [text, kind] of [["36,50", "money"], ["1.400,00", "money"], ["1234.567", "money"], ["2,125", "percent"], ["84,12345", "rate"]]) {
    const stored = states.map((style) => fieldState("", { text, editing: false }, kind, style).stored)
    assert.ok(stored.every((s) => s === stored[0]), `${text} keeps ${stored[0]}`)
  }
  // Typed, ambiguous entries are read again from the typed text each time.
  const ambiguous = states.map((style) => fieldState("", { text: "1,234", editing: false }, "money", style))
  assert.deepEqual(ambiguous.map((s) => s.stored), ["1,234.00", "1.234", "1,234.00", "1.234", "1,234.00"])
  assert.deepEqual(ambiguous.map((s) => s.shown), ["1,234.00", "1,234", "1,234.00", "1,234", "1,234.00"])
})

test("while typing, the field shows exactly what was typed", () => {
  const state = fieldState("", { text: "36,5", editing: true }, "money", "dot")
  assert.equal(state.shown, "36,5")
  assert.equal(state.stored, "36.50")
})

// ---------------------------------------------------------------- default style

test("the default style follows the browser language, dot when unknown", () => {
  assert.equal(defaultStyleFor("en-US"), "dot")
  assert.equal(defaultStyleFor("en-IN"), "dot")
  assert.equal(defaultStyleFor("de-DE"), "comma")
  assert.equal(defaultStyleFor("fr-FR"), "comma")
  assert.equal(defaultStyleFor(undefined), "dot")
  assert.equal(defaultStyleFor(""), "dot")
  assert.equal(defaultStyleFor("not a language!"), "dot")
})

test("rounding to the decimals kept is shown, not hidden", () => {
  const money = fieldState("", { text: "0.0000001", editing: false }, "money", "dot")
  assert.equal(money.stored, "0.00")
  assert.equal(money.shown, "0.00")
  assert.equal(noteText(money.note).text, "Read as 0.00")
  const percent = fieldState("", { text: "12,3456789", editing: false }, "percent", "comma")
  assert.equal(percent.stored, "12.345679")
  assert.equal(noteText(percent.note).text, "Read as 12,345679")
  // Nothing rounded and written in the chosen style: no note.
  assert.equal(fieldState("", { text: "12.5", editing: false }, "percent", "dot").note, null)
})
