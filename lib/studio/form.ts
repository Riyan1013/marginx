/**
 * Scenario Studio form state: what the user typed (strings), how it becomes an
 * API request, and how API validation errors map back onto fields.
 * The backend is the authority on bounds; the checks here only give instant
 * feedback for blank and non-numeric input.
 */

import type {
  ApiErrorItem,
  NumericField,
  ScenarioKey,
  ScenarioOverrides,
  StudioAnalysisRequest,
} from "@/types/studio"
import { type InputKind, formatInputNumber, parseInputNumber } from "./format"

export const NUMERIC_FIELDS: readonly NumericField[] = [
  "productCost",
  "otherFixedCosts",
  "shippingCost",
  "sellingPrice",
  "platformFeePercent",
  "paymentFeePercent",
  "exchangeRate",
]

/** Which currency (or unit) each field is expressed in. */
export type FieldUnit = "source" | "target" | "percent" | "rate"

export const FIELD_META: Record<NumericField, { label: string; unit: FieldUnit }> = {
  productCost: { label: "Product cost", unit: "source" },
  otherFixedCosts: { label: "Other fixed costs", unit: "source" },
  shippingCost: { label: "Shipping cost", unit: "target" },
  sellingPrice: { label: "Selling price", unit: "target" },
  platformFeePercent: { label: "Platform fee", unit: "percent" },
  paymentFeePercent: { label: "Payment processing fee", unit: "percent" },
  exchangeRate: { label: "Exchange rate", unit: "rate" },
}

export function inputKind(field: NumericField): InputKind {
  const unit = FIELD_META[field].unit
  return unit === "percent" ? "percent" : unit === "rate" ? "rate" : "money"
}

export type FieldValues = Record<NumericField, string>

export interface StudioForm {
  productName: string
  sourceCurrency: string
  targetCurrency: string
  base: FieldValues
  best: FieldValues
  worst: FieldValues
}

/** Address of one input: a top-level text field or `<scenario>.<field>`. */
export type FieldPath =
  | "productName"
  | "sourceCurrency"
  | "targetCurrency"
  | `${ScenarioKey}.${NumericField}`

export type FieldErrors = Partial<Record<FieldPath, string>>

export function blankValues(): FieldValues {
  return {
    productCost: "",
    otherFixedCosts: "",
    shippingCost: "",
    sellingPrice: "",
    platformFeePercent: "",
    paymentFeePercent: "",
    exchangeRate: "",
  }
}

/** A blank analysis that keeps the chosen currencies. */
export function emptyForm(sourceCurrency = "INR", targetCurrency = "USD"): StudioForm {
  return {
    productName: "",
    sourceCurrency,
    targetCurrency,
    base: blankValues(),
    best: blankValues(),
    worst: blankValues(),
  }
}

export function getValue(form: StudioForm, path: FieldPath): string {
  if (path === "productName" || path === "sourceCurrency" || path === "targetCurrency") {
    return form[path]
  }
  const [scenario, field] = path.split(".") as [ScenarioKey, NumericField]
  return form[scenario][field]
}

export function setValue(form: StudioForm, path: FieldPath, value: string): StudioForm {
  if (path === "productName" || path === "sourceCurrency" || path === "targetCurrency") {
    return { ...form, [path]: value }
  }
  const [scenario, field] = path.split(".") as [ScenarioKey, NumericField]
  return { ...form, [scenario]: { ...form[scenario], [field]: value } }
}

/** Formats a numeric input on blur ("36" -> "36.00"); other paths are trimmed. */
export function tidyValue(path: FieldPath, value: string): string {
  if (path === "productName") return value.trim()
  if (path === "sourceCurrency" || path === "targetCurrency") return value.trim().toUpperCase()
  const field = path.split(".")[1] as NumericField
  return formatInputNumber(value.trim(), inputKind(field))
}

export type BuildResult =
  | { kind: "empty" }
  | { kind: "invalid"; errors: FieldErrors }
  | { kind: "ok"; request: StudioAnalysisRequest }

const CURRENCY_PATTERN = /^[A-Z]{3}$/

/** Turns the typed form into an API request, or explains why it cannot yet. */
export function buildRequest(form: StudioForm): BuildResult {
  if (NUMERIC_FIELDS.every((field) => form.base[field].trim() === "")) {
    return { kind: "empty" }
  }

  const errors: FieldErrors = {}

  if (!CURRENCY_PATTERN.test(form.sourceCurrency)) {
    errors.sourceCurrency = "Use a 3-letter currency code"
  }
  if (!CURRENCY_PATTERN.test(form.targetCurrency)) {
    errors.targetCurrency = "Use a 3-letter currency code"
  } else if (form.targetCurrency === form.sourceCurrency) {
    errors.targetCurrency = "Must differ from the source currency"
  }

  const base: Partial<Record<NumericField, number>> = {}
  for (const field of NUMERIC_FIELDS) {
    const text = form.base[field].trim()
    if (text === "") {
      errors[`base.${field}`] = "Required"
      continue
    }
    const value = parseInputNumber(text)
    if (value === null) errors[`base.${field}`] = "Enter a number"
    else base[field] = value
  }

  const overrides = (scenario: "best" | "worst"): ScenarioOverrides => {
    const result: ScenarioOverrides = {}
    for (const field of NUMERIC_FIELDS) {
      const text = form[scenario][field].trim()
      if (text === "") continue // blank inherits from Base
      const value = parseInputNumber(text)
      if (value === null) errors[`${scenario}.${field}`] = "Enter a number"
      else result[field] = value
    }
    return result
  }
  const best = overrides("best")
  const worst = overrides("worst")

  if (Object.keys(errors).length > 0) return { kind: "invalid", errors }

  const productName = form.productName.trim()
  return {
    kind: "ok",
    request: {
      ...(productName ? { productName } : {}),
      sourceCurrency: form.sourceCurrency,
      targetCurrency: form.targetCurrency,
      base: base as StudioAnalysisRequest["base"],
      best,
      worst,
    },
  }
}

/** The value a scenario actually uses for a field: its override, else Base. */
export function effectiveText(form: StudioForm, scenario: ScenarioKey, field: NumericField): string {
  const own = form[scenario][field].trim()
  return own === "" ? form.base[field] : own
}

/** True when an override is set and differs numerically from Base. */
export function isOverridden(form: StudioForm, scenario: "best" | "worst", field: NumericField): boolean {
  const own = parseInputNumber(form[scenario][field])
  if (own === null) return false
  return own !== parseInputNumber(form.base[field])
}

const TOP_LEVEL: readonly string[] = ["productName", "sourceCurrency", "targetCurrency"]
const SCENARIOS: readonly string[] = ["base", "best", "worst"]

/** Friendlier wording for backend (Pydantic) messages. */
function friendly(item: ApiErrorItem): string {
  if (item.type === "missing") return "Required"
  if (item.type === "string_pattern_mismatch") return "Use a 3-letter currency code"
  if (item.type === "extra_forbidden") return "Not a recognised field"
  return item.msg
    // The API's lower bound for prices and rates is a tiny positive number.
    .replace("greater than or equal to 0.000001", "greater than 0")
    .replace(/^Value error, /, "")
    .replace(/^Input should be /, "Must be ")
    .replace(/^./, (first) => first.toUpperCase())
}

/** Maps a 422 detail list onto field paths; anything unmappable becomes a general message. */
export function errorsFromApi(detail: ApiErrorItem[]): { errors: FieldErrors; messages: string[] } {
  const errors: FieldErrors = {}
  const messages: string[] = []
  for (const item of detail) {
    const [, first, second] = item.loc
    let path: FieldPath | null = null
    if (item.loc.length === 2 && typeof first === "string" && TOP_LEVEL.includes(first)) {
      path = first as FieldPath
    } else if (
      item.loc.length === 3 &&
      typeof first === "string" &&
      SCENARIOS.includes(first) &&
      typeof second === "string" &&
      (NUMERIC_FIELDS as readonly string[]).includes(second)
    ) {
      path = `${first}.${second}` as FieldPath
    }
    if (path && !errors[path]) errors[path] = friendly(item)
    else if (!path) messages.push(friendly(item))
  }
  return { errors, messages }
}
