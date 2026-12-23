/**
 * Typed numbers in either decimal style, and how they are shown and stored.
 *
 *   dot style    1,234.56   (decimal point; commas or spaces group thousands)
 *   comma style  1.234,56   (decimal comma; dots or spaces group thousands)
 *
 * The style only decides how a field is SHOWN and how a genuinely ambiguous
 * entry ("1,234", "1.085") is read. Clear entries ("36,50", "1.400,00",
 * "1234.567") read the same in both styles.
 *
 * Stored text (saved analyses, the demo, the text a request is built from) is
 * always in the original en-US format ("1,400.00", "1.085") and is read with
 * readStoredNumber, exactly as before this module existed, so analyses saved
 * by an earlier version keep their numbers.
 *
 * Presentation only: no financial arithmetic happens here.
 * No imports, so Node's built-in test runner can load this file directly.
 */

export type NumberStyle = "dot" | "comma"
export type InputKind = "money" | "percent" | "rate"

// ---------------------------------------------------------------- stored text

const STORED_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/

/**
 * Reads stored (en-US) text: the reading every earlier version used. Commas and
 * spaces are dropped, so it must never be given text the user typed.
 */
export function readStoredNumber(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "")
  if (!STORED_PATTERN.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

const formatters = new Map<string, Intl.NumberFormat>()

function formatter(kind: InputKind, grouping: boolean): Intl.NumberFormat {
  const key = `${kind}:${grouping}`
  let found = formatters.get(key)
  if (!found) {
    found =
      kind === "money"
        ? new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: grouping })
        : new Intl.NumberFormat("en-US", { maximumFractionDigits: kind === "rate" ? 12 : 6, useGrouping: false })
    formatters.set(key, found)
  }
  return found
}

/** The stored (en-US) text for a value: money "1,400.00", percent "2.9", rate "1.085". */
export function storedText(value: number, kind: InputKind): string {
  return formatter(kind, true).format(value)
}

/** Rewrites en-US digits in the given style ("1,234.5" -> "1.234,5" for comma). */
export function toStyle(text: string, style: NumberStyle): string {
  return style === "dot" ? text : text.replace(/[.,]/g, (mark) => (mark === "." ? "," : "."))
}

/** A value as shown in a field: money is grouped, percent and rate are not. */
export function formatNumber(value: number, kind: InputKind, style: NumberStyle): string {
  return toStyle(formatter(kind, true).format(value), style)
}

/** A value with no grouping, so it cannot be misread: "1234.00", "1234,00". */
export function plainNumber(value: number, kind: InputKind, style: NumberStyle): string {
  return toStyle(formatter(kind, false).format(value), style)
}

// ---------------------------------------------------------------- typed text

export type Reading =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  | {
      kind: "number"
      value: number
      /** The style the text was clearly written in; null when nothing shows it. */
      written: NumberStyle | null
      /** For an ambiguous entry ("1,234"): the reading the other style would give. */
      alternative: number | null
    }

export const BAD_CHARACTERS = "Use digits with one decimal separator, e.g. 36.50 or 36,50"
export const BAD_SEPARATORS = "Check the separators, e.g. 1,234.50 or 1.234,50"

const invalid = (message: string): Reading => ({ kind: "invalid", message })

/**
 * The digits of a whole-number part, if its grouping is valid: groups of three
 * ("1,234,567", "1.234.567", "1 234 567") or Indian lakh grouping ("1,00,000").
 * One kind of separator only. Returns null when the grouping is wrong.
 */
function groupedDigits(part: string): string | null {
  if (/^\d*$/.test(part)) return part
  const marks = new Set(part.replace(/\d/g, ""))
  if (marks.size !== 1) return null
  const groups = part.split([...marks][0])
  if (!groups.every((group) => /^\d+$/.test(group))) return null
  const rest = groups.slice(1)
  const western = groups[0].length <= 3 && rest.every((group) => group.length === 3)
  const indian =
    groups.length >= 3 &&
    groups[0].length <= 2 &&
    groups[groups.length - 1].length === 3 &&
    groups.slice(1, -1).every((group) => group.length === 2)
  return western || indian ? groups.join("") : null
}

const styleOfDecimal = (mark: "." | ","): NumberStyle => (mark === "." ? "dot" : "comma")
const styleOfGrouping = (mark: string): NumberStyle | null => (mark === "," ? "dot" : mark === "." ? "comma" : null)
const decimalMark = (style: NumberStyle): "." | "," => (style === "dot" ? "." : ",")

function toNumber(sign: string, whole: string, fraction: string): number {
  return Number(`${sign}${whole || "0"}.${fraction || "0"}`)
}

/**
 * Reads what the user typed.
 *
 * - "." and "," both present: the last one is the decimal separator.
 * - One separator, repeated: it groups thousands ("1,00,000", "1.000.000").
 * - One separator, once: a decimal separator unless exactly three digits
 *   follow. With three digits it is still a decimal when the whole part is 0
 *   or starts with 0, has more than three digits ("1234.567", "12345,678"),
 *   uses spaces to group ("1 234,567"), or, for a percentage, when the
 *   grouped reading would be over 100 ("2,125" is 2.125%).
 * - Otherwise ("1,234", "1.085") it is ambiguous and the style decides; the
 *   other reading is returned so the field can say what it was read as.
 */
export function readNumber(text: string, kind: InputKind, style: NumberStyle): Reading {
  const trimmed = text.trim()
  if (trimmed === "") return { kind: "empty" }
  const match = /^([+-]?)(\d[\d., \u00a0\u202f]*|[.,]\d[\d., \u00a0\u202f]*)$/.exec(trimmed)
  if (!match) return invalid(BAD_CHARACTERS)
  const sign = match[1] === "-" ? "-" : ""
  const body = match[2].replace(/[\u00a0\u202f]/g, " ")

  const dots = body.split(".").length - 1
  const commas = body.split(",").length - 1

  // No decimal separator: digits, maybe grouped.
  const wholeNumber = (): Reading => {
    const digits = groupedDigits(body)
    if (digits === null) return invalid(BAD_SEPARATORS)
    const mark = body.replace(/\d/g, "")[0] ?? ""
    return { kind: "number", value: toNumber(sign, digits, ""), written: styleOfGrouping(mark), alternative: null }
  }

  const decimal = (mark: "." | ",", whole: string, fraction: string, alternative: number | null = null): Reading => {
    const digits = groupedDigits(whole)
    if (digits === null || !/^\d*$/.test(fraction)) return invalid(BAD_SEPARATORS)
    if (digits === "" && fraction === "") return invalid(BAD_CHARACTERS)
    return {
      kind: "number",
      value: toNumber(sign, digits, fraction),
      written: alternative === null ? styleOfDecimal(mark) : null,
      alternative,
    }
  }

  if (dots > 0 && commas > 0) {
    const mark = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ","
    if ((mark === "." ? dots : commas) !== 1) return invalid(BAD_SEPARATORS)
    const at = body.lastIndexOf(mark)
    return decimal(mark, body.slice(0, at), body.slice(at + 1))
  }
  if (dots + commas === 0) return wholeNumber()
  if (dots + commas > 1) return wholeNumber()

  // One separator, used once.
  const mark = dots === 1 ? "." : ","
  const at = body.indexOf(mark)
  const whole = body.slice(0, at)
  const fraction = body.slice(at + 1)
  const digits = groupedDigits(whole)
  if (digits === null || !/^\d*$/.test(fraction)) return invalid(BAD_SEPARATORS)

  const clearlyDecimal =
    fraction.length !== 3 ||
    digits === "" ||
    digits.startsWith("0") ||
    digits.length > 3 ||
    whole.includes(" ") ||
    (kind === "percent" && Number(digits + fraction) > 100)
  if (clearlyDecimal) return decimal(mark, whole, fraction)

  const asDecimal = toNumber(sign, digits, fraction)
  const asGrouped = toNumber(sign, digits + fraction, "")
  const readsAsDecimal = mark === decimalMark(style)
  return {
    kind: "number",
    value: readsAsDecimal ? asDecimal : asGrouped,
    written: null,
    alternative: readsAsDecimal ? asGrouped : asDecimal,
  }
}

// ---------------------------------------------------------------- one field

/** What the user typed into a field, and whether they are still typing. */
export interface TypedText {
  text: string
  editing: boolean
}

export type FieldNote =
  /** "Read as 1234.00. Meant 1.234? Use comma decimals" */
  | { kind: "ambiguous"; readAs: string; alternative: string; switchTo: NumberStyle }
  /** Clearly written in the other style ("Read as 36.50"), or rounded to the decimals kept. */
  | { kind: "otherStyle"; readAs: string }
  /** Stored text the earlier reading took differently from how it looks. */
  | { kind: "earlierVersion"; readAs: string }

export interface FieldState {
  /** Stored-format text: what the request is built from and what Save writes (as typed when invalid). */
  stored: string
  /** What the input shows. */
  shown: string
  note: FieldNote | null
  error: string | null
}

const otherStyle = (style: NumberStyle): NumberStyle => (style === "dot" ? "comma" : "dot")

/**
 * One numeric field. Without typed text the stored text is the value, read the
 * old way, so switching style only changes how it is shown. With typed text
 * the value is read from what was typed, in the current style.
 */
export function fieldState(stored: string, typed: TypedText | undefined, kind: InputKind, style: NumberStyle): FieldState {
  if (typed) {
    const reading = readNumber(typed.text, kind, style)
    if (reading.kind === "empty") return { stored: "", shown: typed.text, note: null, error: null }
    if (reading.kind === "invalid") {
      return { stored: typed.text.trim(), shown: typed.text, note: null, error: reading.message }
    }
    const stored = storedText(reading.value, kind)
    // Stored text keeps at most 6 decimals (12 for rates); the note shows any rounding.
    const kept = readStoredNumber(stored) ?? reading.value
    const readAs = plainNumber(kept, kind, style)
    let note: FieldNote | null = null
    if (reading.alternative !== null) {
      note = {
        kind: "ambiguous",
        readAs,
        alternative: plainNumber(reading.alternative, kind, style),
        switchTo: otherStyle(style),
      }
    } else if ((reading.written !== null && reading.written !== style) || kept !== reading.value) {
      note = { kind: "otherStyle", readAs }
    }
    return {
      stored,
      shown: typed.editing ? typed.text : formatNumber(kept, kind, style),
      note,
      error: null,
    }
  }

  const value = readStoredNumber(stored)
  if (value === null) return { stored, shown: stored, note: null, error: null }
  // Text saved before this reader existed (e.g. "36,50", kept as 3650): keep the
  // number it always had, but say how it was read.
  const today = readNumber(stored, kind, "dot")
  const differs = today.kind !== "number" || today.value !== value
  return {
    stored,
    shown: formatNumber(value, kind, style),
    note: differs ? { kind: "earlierVersion", readAs: plainNumber(value, kind, style) } : null,
    error: null,
  }
}

/** The words of a note; `action` is a style switch offered as a button. */
export function noteText(note: FieldNote): { text: string; action: { label: string; style: NumberStyle } | null } {
  if (note.kind === "ambiguous") {
    return {
      text: `Read as ${note.readAs}. Meant ${note.alternative}?`,
      action: { label: `Use ${note.switchTo} decimals`, style: note.switchTo },
    }
  }
  if (note.kind === "otherStyle") return { text: `Read as ${note.readAs}`, action: null }
  return { text: `Saved by an earlier version; read as ${note.readAs}, please check`, action: null }
}

// ---------------------------------------------------------------- default style

/** The style a browser language writes numbers in; dot when unknown. */
export function defaultStyleFor(locale: string | undefined | null): NumberStyle {
  if (!locale) return "dot"
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(1.5)
    return parts.find((part) => part.type === "decimal")?.value === "," ? "comma" : "dot"
  } catch {
    return "dot"
  }
}
