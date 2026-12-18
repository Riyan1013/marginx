/**
 * Display formatting and input parsing for the Scenario Studio.
 * Presentation only: no financial arithmetic happens here.
 */

const LOCALE = "en-US"

const moneyFormatters = new Map<string, Intl.NumberFormat | null>()

function moneyFormatter(currency: string): Intl.NumberFormat | null {
  if (!moneyFormatters.has(currency)) {
    let formatter: Intl.NumberFormat | null = null
    try {
      formatter = new Intl.NumberFormat(LOCALE, {
        style: "currency",
        currency,
        currencyDisplay: "narrowSymbol",
      })
    } catch {
      formatter = null // not a well-formed currency code
    }
    moneyFormatters.set(currency, formatter)
  }
  return moneyFormatters.get(currency) ?? null
}

/** Rounds to `digits` and turns a rounded "-0" into 0, so a zero never shows a minus sign. */
function withoutNegativeZero(value: number, digits: number): number {
  return Number(value.toFixed(digits)) === 0 ? 0 : value
}

/** "$36.00", "-$2.10", "₹1,400.00". Falls back to "XYZ 1.00" for unknown codes. */
export function formatMoney(value: number, currency: string): string {
  const formatter = moneyFormatter(currency)
  const digits = formatter?.resolvedOptions().maximumFractionDigits ?? 2
  const safe = withoutNegativeZero(value, digits)
  if (formatter) return formatter.format(safe)
  return `${currency} ${safe.toFixed(2)}`
}

/** The symbol used for a currency code, or the code itself if unknown. */
export function currencySymbol(currency: string): string {
  const formatter = moneyFormatter(currency)
  if (!formatter) return currency
  return formatter.formatToParts(0).find((part) => part.type === "currency")?.value ?? currency
}

/** "18.8%". */
export function formatPercent(value: number, digits = 1): string {
  return `${withoutNegativeZero(value, digits).toFixed(digits)}%`
}

/** Exchange rates: up to `maxDigits` decimals, trailing zeros trimmed ("84", "60.89"). */
/**
 * An exchange rate. From 1 up: at most `maxDigits` decimals ("84", "60.89").
 * Below 1: 4 significant digits, so small rates stay distinct ("0.01190", not "0.01").
 */
export function formatRate(value: number, maxDigits = 4): string {
  if (value !== 0 && Math.abs(value) < 1) {
    return new Intl.NumberFormat(LOCALE, {
      maximumSignificantDigits: 4,
      minimumSignificantDigits: 4,
      useGrouping: false,
    }).format(value)
  }
  return new Intl.NumberFormat(LOCALE, {
    maximumFractionDigits: maxDigits,
    useGrouping: false,
  }).format(withoutNegativeZero(value, maxDigits))
}

const NUMBER_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)$/

/** Parses a user-typed number. Accepts thousands separators ("1,400.00"); returns null if not a number. */
export function parseInputNumber(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "")
  if (!NUMBER_PATTERN.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

export type InputKind = "money" | "percent" | "rate"

/** Tidies a typed number on blur: money gets 2 decimals and grouping; percent/rate are trimmed. */
export function formatInputNumber(text: string, kind: InputKind): string {
  const value = parseInputNumber(text)
  if (value === null) return text
  if (kind === "money") {
    return new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    }).format(value)
  }
  return new Intl.NumberFormat(LOCALE, {
    maximumFractionDigits: kind === "rate" ? 12 : 6,
    useGrouping: false,
  }).format(value)
}
