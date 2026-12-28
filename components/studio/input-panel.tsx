import type { NumericField } from "@/types/studio"
import type { CurrencySupport } from "@/lib/studio/currencies"
import { currencySymbol, formatRate } from "@/lib/studio/format"
import type { FieldErrors, FieldPath, NumericPath, ResolvedForm, StudioForm } from "@/lib/studio/form"
import { type NumberStyle, toStyle } from "@/lib/studio/number-input"
import type { RateState } from "@/lib/studio/latest-rate"
import type { MoveOffer, RateChange } from "@/lib/studio/move-rates"
import { type QuotePair, quotePair } from "@/lib/studio/quote"
import { MarketSelect } from "./market-select"
import { MoveRatesPanel, RateChangeUndo } from "./move-rates-panel"
import { FieldNoteText, NumberStyleControl } from "./number-style"
import { RateInfo, UseLatestRateButton } from "./rate-info"
import { Button, Card, Icon, SectionLabel, TextInput } from "./ui"

interface InputPanelProps {
  /** The form as shown (numbers in the chosen style). */
  form: StudioForm
  /** The Base exchange rate as a number, when it is valid (for the reverse-rate helper). */
  rateValue: number | null
  /** The latest reference rate for the pair on screen; `pair` is null when there is none to ask for. */
  latestRate: {
    pair: QuotePair | null
    state: RateState | null
    checking: boolean
    onUse: () => void
    /** What Best and Worst should do, asked before the latest rate is used. */
    offer: MoveOffer | null
    onChoose: (move: boolean) => void
    onCancel: () => void
    /** The last change made by "Use latest rate", while it can be undone. */
    change: RateChange | null
    onUndo: () => void
  }
  notes: ResolvedForm["notes"]
  numberStyle: NumberStyle
  /** `keep`: the field whose note asked for the switch, the only one read again. */
  onNumberStyle: (style: NumberStyle, keep?: NumericPath) => void
  errors: FieldErrors
  onChange: (path: FieldPath, value: string) => void
  onBlur: (path: FieldPath) => void
  onMarket: (side: "source" | "target", market: string, currency: string) => void
  onSwap: () => void
  onFlipQuote: () => void
  support: CurrencySupport | null
  onCalculate: () => void
  busy: boolean
}

/** The Setup card: product, currencies, exchange rate and the Base assumptions. */
export function InputPanel({
  form,
  rateValue,
  latestRate,
  notes,
  numberStyle,
  onNumberStyle,
  errors,
  onChange,
  onBlur,
  onMarket,
  onSwap,
  onFlipQuote,
  support,
  onCalculate,
  busy,
}: InputPanelProps) {
  const source = form.sourceCurrency || "SRC"
  const target = form.targetCurrency || "TGT"
  const sourceSymbol = currencySymbol(source)
  const targetSymbol = currencySymbol(target)
  // "1 {base} = rate {quoted}": written the way the user chose (market convention by default).
  const { base: rateBase, quoted: rateQuoted } = quotePair(form.exchangeRateQuote, source, target)
  const reverse =
    rateValue !== null && rateValue > 0
      ? `Same as 1 ${rateQuoted} = ${toStyle(formatRate(1 / rateValue, 6), numberStyle)} ${rateBase}. `
      : ""
  const noteFor = (path: NumericPath) => {
    const note = notes[path]
    return note ? <FieldNoteText note={note} onStyle={(style) => onNumberStyle(style, path)} /> : undefined
  }
  const rateNote = noteFor("base.exchangeRate")
  const change = latestRate.change
  const ownMoved = change !== null && (change.before.best !== change.after.best || change.before.worst !== change.after.worst)
  const ownRates = (["best", "worst"] as const).some((scenario) => form[scenario].exchangeRate.trim() !== "")

  const base = (field: NumericField, props: { label: string; prefix?: string; suffix?: string; helper?: string }) => {
    const path: FieldPath = `base.${field}`
    return (
      <TextInput
        id={`input-${path}`}
        numeric
        value={form.base[field]}
        onChange={(value) => onChange(path, value)}
        onBlur={() => onBlur(path)}
        error={errors[path]}
        note={noteFor(`base.${field}`)}
        {...props}
      />
    )
  }

  return (
    <Card aria-labelledby="setup-heading" className="flex flex-col gap-5">
      <header className="flex items-center justify-between border-b border-line pb-3">
        <h2 id="setup-heading" className="text-xl font-semibold tracking-[-0.015em]">
          Setup
        </h2>
        <SectionLabel>Base assumptions</SectionLabel>
      </header>

      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          onCalculate()
        }}
      >
        <NumberStyleControl style={numberStyle} onChange={(style) => onNumberStyle(style)} />

        <div className="flex flex-col gap-3">
          <SectionLabel>Product</SectionLabel>
          <TextInput
            id="input-productName"
            label="Product name"
            value={form.productName}
            onChange={(value) => onChange("productName", value)}
            onBlur={() => onBlur("productName")}
            error={errors.productName}
            maxLength={120}
            placeholder="e.g. Handmade Leather Wallet"
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <SectionLabel>Markets and currency</SectionLabel>
          <div className="flex flex-col gap-1">
            <MarketSelect
              id="input-sourceCurrency"
              label="Source market (where costs are paid)"
              market={form.sourceMarket}
              currency={form.sourceCurrency}
              support={support}
              error={errors.sourceCurrency}
              onSelect={(market, currency) => onMarket("source", market, currency)}
            />
            <div className="-my-1 flex justify-center">
              <button
                type="button"
                onClick={onSwap}
                aria-label="Swap source and target markets"
                title="Swap source and target markets"
                className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[12px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Icon.Swap className="h-3.5 w-3.5 rotate-90" />
                Swap
              </button>
            </div>
            <MarketSelect
              id="input-targetCurrency"
              label="Target market (where it sells)"
              market={form.targetMarket}
              currency={form.targetCurrency}
              support={support}
              error={errors.targetCurrency}
              onSelect={(market, currency) => onMarket("target", market, currency)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <label
                htmlFor="input-base.exchangeRate"
                className="text-[13px] font-medium leading-[18px] text-ink-2"
              >
                Exchange rate
              </label>
              <div className="flex items-center gap-1">
                <UseLatestRateButton
                  id="use-latest-rate"
                  checking={latestRate.checking}
                  disabled={latestRate.pair === null}
                  onClick={latestRate.onUse}
                />
                <button
                  type="button"
                  onClick={onFlipQuote}
                  title={`Write the rate as 1 ${rateQuoted} = … ${rateBase}`}
                  className="flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-accent hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Icon.Swap className="h-3.5 w-3.5" />
                  Write as 1 {rateQuoted}
                </button>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <span className="whitespace-nowrap pt-2 font-mono text-sm text-ink-2">1 {rateBase} =</span>
              <TextInput
                id="input-base.exchangeRate"
                ariaLabel={`Exchange rate: ${rateQuoted} per 1 ${rateBase}`}
                numeric
                className="flex-1"
                value={form.base.exchangeRate}
                onChange={(value) => onChange("base.exchangeRate", value)}
                onBlur={() => onBlur("base.exchangeRate")}
                error={errors["base.exchangeRate"]}
                note={
                  rateNote && (
                    <span>
                      {rateNote}
                      {reverse && <span className="block text-ink-3">{reverse.trim()}</span>}
                    </span>
                  )
                }
                suffix={rateQuoted}
                helper={reverse.trim() || undefined}
                describedBy="rate-info"
              />
            </div>
            <div role="status" className="empty:hidden">
              {latestRate.offer ? (
                <MoveRatesPanel
                  offer={latestRate.offer}
                  numberStyle={numberStyle}
                  onChoose={latestRate.onChoose}
                  onCancel={latestRate.onCancel}
                />
              ) : (
                change && (
                  <RateChangeUndo change={change} numberStyle={numberStyle} onUndo={latestRate.onUndo} />
                )
              )}
            </div>
            <RateInfo
              id="rate-info"
              shown={form.base.exchangeRate}
              rate={rateValue}
              origin={form.rateOrigin}
              pair={latestRate.pair}
              state={latestRate.state}
              notes={
                form.rateOrigin?.kind === "reference" && ownRates && !latestRate.offer && !ownMoved
                  ? ["Best or Worst still uses a rate of its own. Check it under Scenario assumptions."]
                  : []
              }
              advice="Banks and marketplaces usually give a slightly worse rate than a reference rate."
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <SectionLabel>
            Costs in {source} (source currency)
          </SectionLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
            {base("productCost", { label: "Product cost", prefix: sourceSymbol, suffix: source })}
            {base("otherFixedCosts", {
              label: "Other fixed costs",
              prefix: sourceSymbol,
              suffix: source,
              helper: "packaging, handling",
            })}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <SectionLabel>
            Sales in {target} (target currency)
          </SectionLabel>
          <div className="grid grid-cols-2 gap-3">
            {base("sellingPrice", { label: "Selling price", prefix: targetSymbol })}
            {base("shippingCost", { label: "Shipping cost", prefix: targetSymbol })}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <SectionLabel>Fees (% of selling price)</SectionLabel>
          <div className="grid grid-cols-2 gap-3">
            {base("platformFeePercent", { label: "Platform fee", suffix: "%" })}
            {base("paymentFeePercent", { label: "Payment processing fee", suffix: "%" })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 border-t border-line pt-2">
          <Button type="submit" variant="primary" className="w-full py-3 text-sm" disabled={busy}>
            {busy ? "Calculating…" : "Calculate scenarios"}
          </Button>
          <span className="text-center text-[13px] text-ink-3">
            Results update automatically as you type
          </span>
        </div>
      </form>
    </Card>
  )
}
