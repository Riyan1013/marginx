/**
 * Where an exchange rate came from, how old it is, and what to warn about.
 * Warnings only: nothing here changes a rate or a result.
 */

import type { LatestRate } from "@/types/rates"
import { readStoredNumber, storedText } from "./number-input"
import { type QuotePair, isMarketDirection } from "./quote"

/** Kept with the form and saved with it. Missing: "Rate date not recorded". */
export type RateOrigin =
  /** `date`: when the user typed it (YYYY-MM-DD, "" when unknown). */
  | { kind: "typed"; date: string }
  /** `date`: the date the rate is for, as published. */
  | { kind: "reference"; source: string; date: string }
  /** The demo's or the example figures' own rate. */
  | { kind: "example" }

// ---------------------------------------------------------------- dates

/** Today on this device, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "2026-12-23" as "23 Dec 2026"; anything else unchanged. */
export function longDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  const month = match && MONTHS[Number(match[2]) - 1]
  return match && month ? `${Number(match[3])} ${month} ${match[1]}` : iso
}

export function isIsoDate(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const time = Date.parse(`${text}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** Whole calendar days from one date to another; null when either is not a date. */
export function daysBetween(from: string, to: string): number | null {
  if (!isIsoDate(from) || !isIsoDate(to)) return null
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

// ---------------------------------------------------------------- origin

/** Reads a saved origin; anything malformed counts as not recorded. */
export function readOrigin(value: unknown): RateOrigin | undefined {
  if (typeof value !== "object" || value === null) return undefined
  const { kind, date, source } = value as Record<string, unknown>
  if (kind === "example") return { kind }
  if (kind === "typed" && (date === "" || isIsoDate(date))) return { kind, date: date as string }
  if (kind === "reference" && isIsoDate(date) && typeof source === "string" && source.trim() !== "") {
    return { kind, source: source.slice(0, 40), date }
  }
  return undefined
}

export function originText(origin: RateOrigin | undefined): string {
  if (!origin) return "Rate date not recorded"
  if (origin.kind === "example") return "Example rate, not a current one"
  if (origin.kind === "reference") return `Reference rate from ${origin.source}, ${longDate(origin.date)}`
  return origin.date ? `Typed by you on ${longDate(origin.date)}` : "Typed by you"
}

export const originOf = (latest: LatestRate): RateOrigin => ({
  kind: "reference",
  source: latest.source,
  date: latest.rateDate,
})

/** The rate as the form stores it ("92.83"). */
export function storedRate(latest: LatestRate): string {
  return storedText(Number(latest.rate), "rate")
}

/** Accepts an answer only if it is a usable rate for exactly the pair and direction asked for. */
export function readLatestRate(value: unknown, pair: QuotePair): LatestRate | null {
  if (typeof value !== "object" || value === null) return null
  const data = value as Record<keyof LatestRate, unknown>
  const rate = typeof data.rate === "string" ? readStoredNumber(data.rate) : null
  const good =
    data.base === pair.base &&
    data.quote === pair.quoted &&
    rate !== null &&
    rate > 0 &&
    typeof data.source === "string" &&
    isIsoDate(data.rateDate) &&
    typeof data.fetchedAt === "string" &&
    (data.status === "latest" || data.status === "last_good")
  return good ? (value as LatestRate) : null
}

// ---------------------------------------------------------------- warnings

export const MAX_AGE_DAYS = 5
export const MAX_DIFFERENCE = 0.1

/**
 * Is `rate` more than 10% away from `reference`? Both are written for `pair`.
 * Always judged the way the market writes the pair, so turning the rate round
 * never makes the warning come or go.
 */
export function isFarFrom(rate: number, reference: number, pair: QuotePair): boolean {
  const ratio = isMarketDirection(pair) ? rate / reference : reference / rate
  return Math.abs(ratio - 1) > MAX_DIFFERENCE + 1e-9
}

export interface RateCheck {
  origin: RateOrigin | undefined
  /** The rate in use, as a number, written for `pair`; null when blank or not a number. */
  rate: number | null
  pair: QuotePair
  /** The latest reference rate for the same pair, when known. */
  latest: LatestRate | null
  today: string
}

export function rateWarnings({ origin, rate, pair, latest, today }: RateCheck): string[] {
  if (rate === null || rate <= 0 || origin?.kind === "example") return []
  const warnings: string[] = []
  const age = origin ? daysBetween(origin.date, today) : null
  if (age !== null && age > MAX_AGE_DAYS) {
    warnings.push(
      origin?.kind === "reference"
        ? `This rate is ${age} days old. Check it is still current.`
        : `You typed this rate ${age} days ago. Check it is still current.`,
    )
  }
  if (origin?.kind !== "reference" && latest && isFarFrom(rate, Number(latest.rate), pair)) {
    warnings.push(
      `More than 10% away from the reference rate of ${longDate(latest.rateDate)}. Check for a typing mistake.`,
    )
  }
  return warnings
}
