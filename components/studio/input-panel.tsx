import type { NumericField } from "@/types/studio"
import { currencySymbol } from "@/lib/studio/format"
import type { FieldErrors, FieldPath, StudioForm } from "@/lib/studio/form"
import { Button, Card, SectionLabel, TextInput } from "./ui"

interface InputPanelProps {
  form: StudioForm
  errors: FieldErrors
  onChange: (path: FieldPath, value: string) => void
  onBlur: (path: FieldPath) => void
  onCalculate: () => void
  busy: boolean
}

/** The Setup card: product, currencies, exchange rate and the Base assumptions. */
export function InputPanel({ form, errors, onChange, onBlur, onCalculate, busy }: InputPanelProps) {
  const source = form.sourceCurrency || "SRC"
  const target = form.targetCurrency || "TGT"
  const sourceSymbol = currencySymbol(source)
  const targetSymbol = currencySymbol(target)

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
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              id="input-sourceCurrency"
              label="Source currency"
              mono
              maxLength={3}
              value={form.sourceCurrency}
              onChange={(value) => onChange("sourceCurrency", value.toUpperCase())}
              onBlur={() => onBlur("sourceCurrency")}
              error={errors.sourceCurrency}
              placeholder="INR"
            />
            <TextInput
              id="input-targetCurrency"
              label="Target currency"
              mono
              maxLength={3}
              value={form.targetCurrency}
              onChange={(value) => onChange("targetCurrency", value.toUpperCase())}
              onBlur={() => onBlur("targetCurrency")}
              error={errors.targetCurrency}
              placeholder="USD"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="input-base.exchangeRate"
              className="text-[13px] font-medium leading-[18px] text-ink-2"
            >
              Exchange rate
            </label>
            <div className="flex items-start gap-2">
              <span className="whitespace-nowrap pt-2 font-mono text-sm text-ink-2">1 {target} =</span>
              <TextInput
                id="input-base.exchangeRate"
                ariaLabel={`Exchange rate: ${source} per 1 ${target}`}
                numeric
                className="flex-1"
                value={form.base.exchangeRate}
                onChange={(value) => onChange("base.exchangeRate", value)}
                onBlur={() => onBlur("base.exchangeRate")}
                error={errors["base.exchangeRate"]}
                suffix={source}
                helper={`Rate = units of ${source} per 1 ${target}. Manual entry.`}
              />
            </div>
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
