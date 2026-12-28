import { useState } from "react"
import type { NumericField } from "@/types/studio"
import { currencySymbol } from "@/lib/studio/format"
import type { NumberStyle } from "@/lib/studio/number-input"
import { rateUnit } from "@/lib/studio/quote"
import {
  FIELD_META,
  type FieldErrors,
  type FieldPath,
  type NumericPath,
  type ResolvedForm,
  type StudioForm,
  isOverridden,
} from "@/lib/studio/form"
import { FieldNoteText } from "./number-style"
import { SCENARIO_META } from "./scenario-meta"
import { Button, Card, Icon, TextInput, cx } from "./ui"

const PRIMARY_ROWS: readonly NumericField[] = ["sellingPrice", "shippingCost", "exchangeRate"]
const MORE_ROWS: readonly NumericField[] = [
  "productCost",
  "otherFixedCosts",
  "platformFeePercent",
  "paymentFeePercent",
]

// The names keep at least 7.5rem; in a narrow card the two input columns give way instead.
const ROW_GRID =
  "grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[minmax(7.5rem,1fr)_7rem_minmax(0,11rem)_minmax(0,11rem)] sm:gap-x-4"

interface ScenarioGridProps {
  /** The form as shown (numbers in the chosen style). */
  form: StudioForm
  /** Stored-format values, for telling which overrides differ from Base. */
  values: StudioForm
  notes: ResolvedForm["notes"]
  /** `keep`: the field whose note asked for the switch, the only one read again. */
  onNumberStyle: (style: NumberStyle, keep?: NumericPath) => void
  errors: FieldErrors
  onChange: (path: FieldPath, value: string) => void
  onBlur: (path: FieldPath) => void
  onClearOverrides: () => void
}

/**
 * Best/Worst overrides. Blank cells inherit from Base (the placeholder shows the
 * Base value); a cell that differs from Base shows an accent dot.
 */
export function ScenarioGrid({
  form,
  values,
  notes,
  onNumberStyle,
  errors,
  onChange,
  onBlur,
  onClearOverrides,
}: ScenarioGridProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const source = form.sourceCurrency || "SRC"
  const target = form.targetCurrency || "TGT"

  // Keep "More variables" open while any of its rows is overridden or has an error.
  const moreNeeded = MORE_ROWS.some(
    (field) =>
      (["best", "worst"] as const).some(
        (scenario) => form[scenario][field].trim() !== "" || errors[`${scenario}.${field}`],
      ),
  )
  const showMore = moreOpen || moreNeeded
  const hasOverrides = (["best", "worst"] as const).some((scenario) =>
    Object.values(form[scenario]).some((value) => value.trim() !== ""),
  )

  const unitLabel = (field: NumericField): string => {
    const unit = FIELD_META[field].unit
    if (unit === "source") return source
    if (unit === "target") return target
    if (unit === "percent") return "%"
    return rateUnit(form.exchangeRateQuote, source, target)
  }
  const prefix = (field: NumericField): string | undefined => {
    const unit = FIELD_META[field].unit
    if (unit === "source") return currencySymbol(source)
    if (unit === "target") return currencySymbol(target)
    return undefined
  }

  const row = (field: NumericField) => {
    const label = field === "paymentFeePercent" ? "Payment fee" : FIELD_META[field].label
    const baseText = form.base[field].trim()
    const pre = prefix(field)
    const suffix = FIELD_META[field].unit === "percent" ? "%" : undefined
    return (
      <div key={field} role="row" className={cx(ROW_GRID, "items-start py-3")}>
        <span role="rowheader" className="col-span-2 text-[13px] font-medium text-ink sm:col-span-1 sm:py-2 sm:leading-5">
          {label} <span className="font-normal text-ink-3">({unitLabel(field)})</span>
        </span>
        <span role="cell" className="col-span-2 font-mono text-sm tabular-nums text-ink-3 sm:col-span-1 sm:leading-9">
          <span className="text-[12px] font-sans text-ink-3 sm:hidden">Base </span>
          {baseText ? `${pre ?? ""}${baseText}${suffix ?? ""}` : "—"}
        </span>
        {(["best", "worst"] as const).map((scenario) => {
          const path = `${scenario}.${field}` as const
          const note = notes[path]
          return (
            <div key={scenario} role="cell" className="flex flex-col gap-1">
              <span className={cx("text-[11px] font-semibold uppercase tracking-[0.06em] sm:hidden", SCENARIO_META[scenario].text)}>
                {SCENARIO_META[scenario].name}
              </span>
              <TextInput
                id={`grid-${path}`}
                ariaLabel={`${SCENARIO_META[scenario].name} ${label.toLowerCase()}`}
                numeric
                compact
                value={form[scenario][field]}
                placeholder={baseText || undefined}
                onChange={(value) => onChange(path, value)}
                onBlur={() => onBlur(path)}
                prefix={pre}
                suffix={suffix}
                error={errors[path]}
                note={note ? <FieldNoteText note={note} onStyle={(style) => onNumberStyle(style, path)} /> : undefined}
                marked={!errors[path] && isOverridden(values, scenario, field)}
              />
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Card aria-labelledby="assumptions-heading" className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="assumptions-heading" className="text-base font-semibold tracking-[-0.01em]">
            Scenario assumptions
          </h2>
          <p className="text-[13px] text-ink-2">
            Override Best or Worst inputs. Blank cells inherit from Base.
          </p>
        </div>
        <Button variant="ghost" onClick={onClearOverrides} disabled={!hasOverrides}>
          Clear overrides
        </Button>
      </header>

      {/* A table from sm up; below that each variable stacks with Best/Worst side by side. */}
      <div role="table" aria-labelledby="assumptions-heading">
        <div
          role="row"
          className={cx(
            ROW_GRID,
            "hidden border-b border-line py-2 text-[11px] font-semibold uppercase tracking-[0.06em] sm:grid",
          )}
        >
          <span role="columnheader" className="text-ink-3">Variable</span>
          <span role="columnheader" className="text-ink-3">Base</span>
          <span role="columnheader" className={SCENARIO_META.best.text}>Best</span>
          <span role="columnheader" className={SCENARIO_META.worst.text}>Worst</span>
        </div>
        <div role="rowgroup" className="divide-y divide-line">
          {PRIMARY_ROWS.map(row)}
          {showMore && MORE_ROWS.map(row)}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setMoreOpen((open) => !open)}
        aria-expanded={showMore}
        disabled={moreNeeded}
        className="flex items-center gap-2 self-start rounded-input px-1 py-1 text-[13px] font-medium text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:hover:text-ink-2"
      >
        <Icon.Chevron className={cx("transition-transform duration-150", showMore && "rotate-180")} />
        {moreNeeded
          ? "All variables shown (some are overridden)"
          : showMore
            ? "Fewer variables"
            : "More variables (product cost, other costs, fees)"}
      </button>
    </Card>
  )
}
