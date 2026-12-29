import { Fragment, type ReactNode, useState } from "react"
import { FieldNoteText, NumberStyleControl } from "@/components/studio/number-style"
import { RateInfo, UseLatestRateButton } from "@/components/studio/rate-info"
import { Button, Card, Icon, SectionLabel, TextInput, cx } from "@/components/studio/ui"
import { type FeeKey, changedFrom, isFeeKey } from "@/lib/costmodel/etsy"
import {
  type FeeBase,
  type FieldKey,
  type FullErrors,
  type FullForm,
  type HomeCurrency,
  type NumericKey,
  type ResolvedFull,
  currencyKeyOf,
  fullRateOrigin,
  hintFor,
  inputKind,
  isIndia,
  isPercent,
  isUnits,
  labelFor,
  layoutFor,
  localToday,
  longDate,
  moreInUse,
  returnAssumptions,
} from "@/lib/costmodel/form"
import type { RateState } from "@/lib/studio/latest-rate"
import { type NumberStyle, formatNumber, readStoredNumber } from "@/lib/studio/number-input"
import type { QuotePair } from "@/lib/studio/quote"
import { currencySymbol } from "@/lib/studio/format"
import { LinkButton, MarketplaceChoice, type MarketplaceProps } from "./etsy-fees"

interface FullCostsFormProps {
  form: FullForm
  resolved: ResolvedFull
  errors: FullErrors
  numberStyle: NumberStyle
  busy: boolean
  latestRate: { pair: QuotePair | null; state: RateState | null; checking: boolean; onUse: () => void }
  /** The user took a reference rate while the box said the rate includes the fee. */
  feeUnticked: boolean
  marketplace: MarketplaceProps & { onReset: (key: FeeKey) => void }
  onNumberStyle: (style: NumberStyle, keep?: NumericKey) => void
  onNumber: (key: NumericKey, text: string) => void
  onBlur: (key: NumericKey) => void
  onSet: (change: Partial<FullForm>) => void
  onHomeCurrency: (currency: HomeCurrency) => void
  onIncludesMargin: (on: boolean) => void
  onCalculate: () => void
}

const CONTROL =
  "rounded-input border border-line bg-raised px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"

function Labelled({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  const message = error ?? hint
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium leading-[18px] text-ink-2">
        {label}
      </label>
      {children}
      {message && (
        <span id={`${id}-message`} className={cx("text-[13px] leading-[18px]", error ? "text-loss" : "text-ink-3")}>
          {message}
        </span>
      )}
    </div>
  )
}

/** With Etsy chosen these stand beside the percentages, not under "More costs". */
const ORDER_FEES: readonly FieldKey[] = ["marketplaceFeePerOrder", "paymentFeePerOrder", "unitsPerOrder"]

/** Everything the chosen way of selling needs: a short main form, and the rest under "More costs". */
export function FullCostsForm(props: FullCostsFormProps) {
  const { form, resolved, errors, numberStyle } = props
  const [moreOpen, setMoreOpen] = useState(false)
  const { market, answer } = props.marketplace
  const etsy = market.name === "etsy"
  const layout = layoutFor(form)
  if (etsy) {
    layout.main = layout.main.flatMap((key) =>
      key === "marketplaceFeePercent" ? [key, "marketplaceFeePerOrder"] : key === "paymentFeePercent" ? [key, "paymentFeePerOrder", "unitsPerOrder"] : [key],
    )
    layout.more = layout.more
      .map((group) => ({ ...group, fields: group.fields.filter((key) => !ORDER_FEES.includes(key)) }))
      .filter((group) => group.fields.length > 0)
  }
  const moreKeys = layout.more.flatMap((group) => group.fields)
  // A problem inside "More costs" opens it, so an error is never hidden.
  const moreHasError = moreKeys.some((key) => errors[key])
  const showMore = moreOpen || moreHasError
  const shownAbove = etsy ? ORDER_FEES.map((key) => labelFor(key, form)) : []
  const inUse = moreInUse(form, resolved.values).filter((name) => !shownAbove.includes(name))
  if (!form.method) return null
  const india = isIndia(form.method)
  const selling = india ? "USD" : "GBP"
  const home = india ? "INR" : form.homeCurrency

  /** "Changed from Etsy's 6.55%", with a way back. */
  const changedMark = (key: NumericKey) => {
    const usual = isFeeKey(key) ? changedFrom(key, form, market, resolved.values) : null
    if (usual === null || !isFeeKey(key)) return null
    const text = formatNumber(usual, inputKind(key), numberStyle)
    return (
      <span className="text-[13px] leading-[18px] text-warn">
        Changed from Etsy&apos;s {isPercent(key) ? `${text}%` : `${currencySymbol(selling)}${text}`}.
        {key === "marketplaceFeePercent" && market.ads !== "none" && " The Offsite Ads fee is not added to your own figure."}{" "}
        <LinkButton onClick={() => props.marketplace.onReset(key)} ariaLabel={`Reset ${labelFor(key, form).toLowerCase()} to Etsy's`}>
          Reset to Etsy&apos;s
        </LinkButton>
      </span>
    )
  }

  /** Where Etsy's figure comes from, or that it is still missing. */
  const etsyText = (key: NumericKey): { helper?: string; note?: ReactNode } => {
    if (key === "price" && etsy) return { helper: `${hintFor(key, form)} Include any delivery you charge the buyer: Etsy takes its fees on that too.` }
    if (!isFeeKey(key) || !answer) return {}
    const { value, detail } = answer.fees[key]
    if (value !== null || resolved.values[key].trim() !== "") return { helper: detail }
    return {
      note: (
        <span className="text-warn">
          {detail} {answer.rateUnavailable && key === "marketplaceFeePerOrder" && <LinkButton onClick={props.marketplace.onRetry}>Try the rate again</LinkButton>}
        </span>
      ),
    }
  }

  const numberField = (key: NumericKey) => {
    const currencyKey = india ? currencyKeyOf(key) : undefined
    const currency = currencyKey ? form[currencyKey] : key === "productCost" && india ? "INR" : selling
    const note = resolved.notes[key]
    const mark = changedMark(key)
    const fromEtsy = etsyText(key)
    const input = (
      <TextInput
        key={key}
        id={`full-${key}`}
        numeric
        label={labelFor(key, form)}
        value={resolved.shown[key]}
        onChange={(text) => props.onNumber(key, text)}
        onBlur={() => props.onBlur(key)}
        error={errors[key]}
        note={
          note || mark ? (
            <>
              {note && <FieldNoteText note={note} onStyle={(style) => props.onNumberStyle(style, key)} />} {mark}
            </>
          ) : (
            fromEtsy.note
          )
        }
        helper={fromEtsy.helper ?? hintFor(key, form)}
        prefix={isPercent(key) || isUnits(key) || key === "exchangeRate" ? undefined : currencySymbol(currency)}
        suffix={isPercent(key) ? "%" : isUnits(key) ? "units" : currencyKey ? undefined : currency}
        className="min-w-0 flex-1"
      />
    )
    if (mark && errors[key]) return <div key={key} className="flex flex-col gap-1">{input}{mark}</div>
    if (!currencyKey) return input
    return (
      <div key={key} className="flex items-start gap-2">
        {input}
        <select
          aria-label={labelFor(currencyKey, form)}
          value={form[currencyKey]}
          onChange={(event) => props.onSet({ [currencyKey]: event.target.value as "INR" | "USD" })}
          className={cx(CONTROL, "mt-[22px] w-24 shrink-0")}
        >
          <option value="INR">INR</option>
          <option value="USD">USD</option>
        </select>
      </div>
    )
  }

  const rateField = () => (
    <div key="exchangeRate" className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <label htmlFor="full-exchangeRate" className="text-[13px] font-medium leading-[18px] text-ink-2">
          Exchange rate
        </label>
        <UseLatestRateButton
          checking={props.latestRate.checking}
          disabled={props.latestRate.pair === null}
          onClick={props.latestRate.onUse}
        />
      </div>
      <div className="flex items-start gap-2">
        <span className="whitespace-nowrap pt-2 font-mono text-sm text-ink-2">1 {selling} =</span>
        <TextInput
          id="full-exchangeRate"
          ariaLabel={`Exchange rate: ${home} per 1 ${selling}`}
          numeric
          className="flex-1"
          value={resolved.shown.exchangeRate}
          onChange={(text) => props.onNumber("exchangeRate", text)}
          onBlur={() => props.onBlur("exchangeRate")}
          error={errors.exchangeRate}
          note={
            resolved.notes.exchangeRate && (
              <FieldNoteText note={resolved.notes.exchangeRate} onStyle={(style) => props.onNumberStyle(style, "exchangeRate")} />
            )
          }
          suffix={home}
          describedBy="full-rate-info"
        />
      </div>
      <RateInfo
        id="full-rate-info"
        shown={resolved.shown.exchangeRate}
        rate={resolved.inputErrors.exchangeRate ? null : readStoredNumber(resolved.values.exchangeRate)}
        origin={fullRateOrigin(form)}
        pair={props.latestRate.pair}
        state={props.latestRate.state}
        notes={
          form.rateOrigin?.kind !== "reference"
            ? []
            : form.rateIncludesMargin
              ? ["A reference rate does not include your provider's fee. Untick the box below, or type the rate your provider gives you."]
              : props.feeUnticked && resolved.shown.fxFeePercent.trim() === ""
                ? ["The latest rate does not include your provider's fee, so the box below is now unticked. Enter the fee as the Currency conversion fee."]
                : []
        }
        advice={
          form.rateIncludesMargin
            ? "Banks and marketplaces usually give a slightly worse rate; you said yours already includes that, so no fee is added."
            : "Banks and marketplaces usually give a slightly worse rate; enter the difference as the Currency conversion fee."
        }
      />
      <label className="flex items-start gap-2 text-[13px] leading-[18px] text-ink-2">
        <input
          type="checkbox"
          checked={form.rateIncludesMargin}
          onChange={(event) => props.onIncludesMargin(event.target.checked)}
          className="mt-px h-4 w-4 shrink-0 accent-accent"
        />
        This rate already includes the provider&apos;s fee, so there is no separate conversion fee.
      </label>
    </div>
  )

  const field = (key: FieldKey): ReactNode => {
    switch (key) {
      case "freightCurrency":
      case "otherCostsCurrency":
      case "packagingCurrency":
        return null // drawn beside its amount
      case "exchangeRate":
        return rateField()
      case "rateEnteredOn":
        return (
          <Labelled key={key} id="full-rateEnteredOn" label={labelFor(key, form)} hint={longDate(form.rateEnteredOn) || undefined} error={errors.rateEnteredOn}>
            <input
              id="full-rateEnteredOn"
              type="date"
              max={localToday()}
              value={form.rateEnteredOn}
              onChange={(event) => props.onSet({ rateEnteredOn: event.target.value })}
              aria-invalid={errors.rateEnteredOn ? true : undefined}
              aria-describedby={errors.rateEnteredOn || form.rateEnteredOn ? "full-rateEnteredOn-message" : undefined}
              className={cx(CONTROL, "w-full")}
            />
          </Labelled>
        )
      case "feeBase":
        return (
          <Labelled key={key} id="full-feeBase" label={labelFor(key, form)}>
            <select
              id="full-feeBase"
              value={form.feeBase}
              onChange={(event) => props.onSet({ feeBase: event.target.value as FeeBase })}
              className={cx(CONTROL, "w-full")}
            >
              <option value="price_with_tax">The price with VAT (usual)</option>
              <option value="price_without_tax">The price without VAT</option>
            </select>
            {answer && form.feeBase !== answer.feeBase && (
              <span className="text-[13px] leading-[18px] text-warn">
                Etsy charges its fees on the price with VAT.{" "}
                <LinkButton onClick={() => props.onSet({ feeBase: answer.feeBase })}>Reset to Etsy&apos;s</LinkButton>
              </span>
            )}
          </Labelled>
        )
      case "homeCurrency":
        return (
          <Labelled key={key} id="full-homeCurrency" label={labelFor(key, form)} hint={hintFor(key, form)}>
            <select
              id="full-homeCurrency"
              value={form.homeCurrency}
              onChange={(event) => props.onHomeCurrency(event.target.value as HomeCurrency)}
              aria-describedby="full-homeCurrency-message"
              className={cx(CONTROL, "w-full")}
            >
              <option value="GBP">GBP, no conversion</option>
              <option value="INR">INR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </Labelled>
        )
      case "returnRatePercent":
        return (
          <div key={key} className="flex flex-col gap-1">
            {numberField(key)}
            <p className="text-[13px] leading-[18px] text-ink-2">{returnAssumptions(form, resolved)}</p>
          </div>
        )
      case "marketplaceFeePercent":
        return (
          <Fragment key={key}>
            <MarketplaceChoice {...props.marketplace} controlClass={CONTROL} />
            {numberField(key)}
          </Fragment>
        )
      default:
        return numberField(key)
    }
  }

  return (
    <Card aria-labelledby="full-setup-heading" className="flex flex-col gap-5">
      <h2 id="full-setup-heading" className="border-b border-line pb-3 text-xl font-semibold tracking-[-0.015em]">
        Your figures, per unit
      </h2>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          props.onCalculate()
        }}
      >
        <NumberStyleControl style={numberStyle} onChange={(style) => props.onNumberStyle(style)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">{layout.main.map(field)}</div>

        <div className="border-t border-line pt-4">
          <button
            type="button"
            aria-expanded={showMore}
            aria-controls="full-more"
            onClick={() => setMoreOpen(!showMore)}
            className="flex w-full items-center gap-3 rounded-input border border-line bg-raised px-4 py-3 text-left hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold">More costs</span>
              <span className={cx("text-[12px] leading-[18px]", inUse.length > 0 ? "text-ink" : "text-ink-3")}>
                {inUse.length > 0 ? `In use: ${inUse.join(", ")}.` : "None added."} A cost left blank counts as 0.
              </span>
            </span>
            <Icon.Chevron className={cx("transition-transform duration-150", showMore && "rotate-180")} />
          </button>
          <div id="full-more" hidden={!showMore}>
            <div className="flex flex-col gap-5 pt-5">
              {layout.more.map((group) => (
                <div key={group.title} className="flex flex-col gap-3">
                  <SectionLabel>{group.title}</SectionLabel>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">{group.fields.map(field)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 border-t border-line pt-4">
          <Button type="submit" variant="primary" className="w-full py-3 text-sm" disabled={props.busy}>
            {props.busy ? "Calculating…" : "Calculate full costs"}
          </Button>
          <span className="text-center text-[13px] text-ink-3">Results update automatically as you type</span>
        </div>
      </form>
    </Card>
  )
}
