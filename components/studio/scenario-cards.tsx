import { SCENARIO_KEYS, type ScenarioKey, type StudioAnalysisResponse } from "@/types/studio"
import { formatMoney, formatPercent, formatRate } from "@/lib/studio/format"
import { SCENARIO_META } from "./scenario-meta"
import { FadeOnChange, STATUS_FILL, STATUS_TEXT, StatusPill, cx } from "./ui"

interface ScenarioCardsProps {
  result: StudioAnalysisResponse
  selected: ScenarioKey
  onSelect: (key: ScenarioKey) => void
}

/** Best, Base, Worst side by side. Clicking a card selects it for the panels below. */
export function ScenarioCards({ result, selected, onSelect }: ScenarioCardsProps) {
  const money = (value: number) => formatMoney(value, result.targetCurrency)

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
      {SCENARIO_KEYS.map((key) => {
        const scenario = result.scenarios[key]
        const meta = SCENARIO_META[key]
        const isSelected = key === selected
        const breakEven = scenario.breakEven.sellingPrice
        const trackWidth = Math.min(Math.max(scenario.profitMarginPercent, 0), 100)

        const stats: [string, string][] = [
          ["Revenue", money(scenario.revenue)],
          ["Total cost", money(scenario.totalCosts)],
          ["Break-even price", breakEven.possible ? money(breakEven.price) : "Impossible"],
          ["Exchange rate", formatRate(scenario.inputs.exchangeRate)],
        ]

        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(key)}
            aria-pressed={isSelected}
            aria-label={`${meta.name} scenario: ${money(scenario.netProfit)} net profit per unit, ${formatPercent(scenario.profitMarginPercent)} margin`}
            className={cx(
              "card-highlight relative flex flex-col gap-4 overflow-hidden rounded-card border bg-surface p-6 text-left transition-colors duration-150",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              isSelected
                ? "border-line-strong ring-1 ring-accent/40"
                : key === "base"
                  ? "border-line-strong hover:border-ink-3"
                  : "border-line hover:border-line-strong",
            )}
          >
            <span className={cx("absolute inset-x-0 top-0 h-[3px]", meta.rule)} aria-hidden="true" />

            <div className="flex items-center justify-between gap-2">
              <span className="text-base font-semibold tracking-[-0.01em]">{meta.name}</span>
              <StatusPill status={scenario.status} />
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                Net profit / unit
              </span>
              <span
                className={cx(
                  "font-mono text-[32px] font-semibold leading-[38px] tracking-[-0.02em] tabular-nums",
                  scenario.status === "LOSS" ? "text-loss" : "text-ink",
                )}
              >
                <FadeOnChange>{money(scenario.netProfit)}</FadeOnChange>
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] text-ink-2">Profit margin</span>
                <span className={cx("font-mono text-sm tabular-nums", STATUS_TEXT[scenario.status])}>
                  {formatPercent(scenario.profitMarginPercent)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <div
                  className={cx("h-full rounded-full", STATUS_FILL[scenario.status])}
                  style={{ width: `${trackWidth}%` }}
                />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
              {stats.map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5">
                  <dt className="text-[12px] text-ink-3">{label}</dt>
                  <dd className="font-mono text-sm tabular-nums text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </button>
        )
      })}
    </div>
  )
}
