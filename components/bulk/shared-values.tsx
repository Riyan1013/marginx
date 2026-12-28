import { FieldNoteText } from "@/components/studio/number-style"
import { RateInfo, UseLatestRateButton } from "@/components/studio/rate-info"
import { TextInput } from "@/components/studio/ui"
import { sharedKeysFor } from "@/lib/bulk/columns"
import { type FullForm, type NumericKey, type ResolvedFull, fullRateOrigin, hintFor, labelFor } from "@/lib/costmodel/form"
import type { RateState } from "@/lib/studio/latest-rate"
import { type NumberStyle, readStoredNumber } from "@/lib/studio/number-input"
import type { QuotePair } from "@/lib/studio/quote"

/** Fees, exchange rate and return rate for the whole file. */
export function SharedValues({
  form,
  resolved,
  latestRate,
  onNumber,
  onBlur,
  onNumberStyle,
}: {
  form: FullForm
  resolved: ResolvedFull
  latestRate: { pair: QuotePair | null; state: RateState | null; checking: boolean; onUse: () => void }
  onNumber: (key: NumericKey, text: string) => void
  onBlur: (key: NumericKey) => void
  onNumberStyle: (style: NumberStyle, keep: NumericKey) => void
}) {
  const keys = sharedKeysFor(form)
  const input = (key: NumericKey) => {
    const note = resolved.notes[key]
    return {
      id: `bulk-${key}`,
      numeric: true,
      value: resolved.shown[key],
      onChange: (text: string) => onNumber(key, text),
      onBlur: () => onBlur(key),
      error: resolved.inputErrors[key],
      note: note && <FieldNoteText note={note} onStyle={(style) => onNumberStyle(style, key)} />,
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
        {keys
          .filter((key) => key !== "exchangeRate")
          .map((key) => (
            <TextInput key={key} {...input(key)} label={labelFor(key, form)} helper={hintFor(key, form)} suffix="%" />
          ))}
      </div>
      {keys.includes("exchangeRate") && (
        <div className="flex max-w-md flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <label htmlFor="bulk-exchangeRate" className="text-[13px] font-medium leading-[18px] text-ink-2">
              Exchange rate
            </label>
            <UseLatestRateButton checking={latestRate.checking} disabled={latestRate.pair === null} onClick={latestRate.onUse} />
          </div>
          <div className="flex items-start gap-2">
            <span className="whitespace-nowrap pt-2 font-mono text-sm text-ink-2">1 USD =</span>
            <TextInput {...input("exchangeRate")} ariaLabel="Exchange rate: INR per 1 USD" suffix="INR" className="flex-1" describedBy="bulk-rate-info" />
          </div>
          <RateInfo
            id="bulk-rate-info"
            shown={resolved.shown.exchangeRate}
            rate={resolved.inputErrors.exchangeRate ? null : readStoredNumber(resolved.values.exchangeRate)}
            origin={fullRateOrigin(form)}
            pair={latestRate.pair}
            state={latestRate.state}
            advice="Banks and marketplaces usually give a slightly worse rate. Enter the difference as the Currency conversion fee, or type 0 if your rate already includes it."
          />
        </div>
      )}
    </div>
  )
}
