import type { CostLineKey, ScenarioResult } from "@/types/studio"
import { formatMoney, formatPercent } from "@/lib/studio/format"
import { SCENARIO_META } from "./scenario-meta"
import { Card, cx } from "./ui"

const SEGMENT_COLOR: Record<CostLineKey, string> = {
  productCost: "bg-bd-product",
  otherFixedCosts: "bg-bd-other",
  shipping: "bg-bd-shipping",
  platformFee: "bg-bd-platform",
  paymentFee: "bg-bd-payment",
}

/**
 * Where each unit's price goes: one bar of cost segments plus profit.
 * Segment widths are layout only: amount / max(revenue, total costs).
 */
export function CostBreakdown({ scenario, currency }: { scenario: ScenarioResult; currency: string }) {
  const money = (value: number) => formatMoney(value, currency)
  const scale = Math.max(scenario.revenue, scenario.totalCosts)
  const width = (value: number) => `${scale > 0 ? (Math.max(value, 0) / scale) * 100 : 0}%`
  const isLoss = scenario.netProfit < 0
  const name = SCENARIO_META[scenario.key].name

  return (
    <Card aria-labelledby="breakdown-heading" className="flex flex-col gap-5">
      <h2 id="breakdown-heading" className="text-base font-semibold tracking-[-0.01em]">
        Where each unit&apos;s price goes ({name})
      </h2>

      <div className="relative pt-1">
        <div
          className="flex h-5 w-full overflow-hidden rounded-full bg-raised"
          role="img"
          aria-label={`Selling price ${money(scenario.revenue)}: total costs ${money(scenario.totalCosts)}, net profit ${money(scenario.netProfit)}`}
        >
          {scenario.costBreakdown.map((line) => (
            <div
              key={line.key}
              className={cx("h-full border-r border-canvas/60 last:border-r-0", SEGMENT_COLOR[line.key])}
              style={{ width: width(line.amount) }}
              title={`${line.label}: ${money(line.amount)}`}
            />
          ))}
          {!isLoss && scenario.netProfit > 0 && (
            <div
              className="h-full bg-profit"
              style={{ width: width(scenario.netProfit) }}
              title={`Net profit: ${money(scenario.netProfit)}`}
            />
          )}
        </div>
        {isLoss && (
          // Costs exceed the price: mark where revenue ends.
          <div
            className="absolute top-0 flex h-full -translate-x-1/2 flex-col items-center"
            style={{ left: width(scenario.revenue) }}
            aria-hidden="true"
          >
            <span className="h-7 w-0.5 bg-loss" />
          </div>
        )}
        <div className="mt-2 flex justify-between text-[12px] text-ink-3">
          <span>{money(0)}</span>
          <span>
            {isLoss ? (
              <span className="text-loss">Costs exceed the price by {money(-scenario.netProfit)}</span>
            ) : (
              <>Selling price {money(scenario.revenue)}</>
            )}
          </span>
        </div>
      </div>

      <table className="w-full border-collapse text-left">
        <thead className="sr-only">
          <tr>
            <th scope="col">Cost</th>
            <th scope="col">Amount</th>
            <th scope="col">Share of total cost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {scenario.costBreakdown.map((line) => (
            <tr key={line.key}>
              <td className="py-2 text-[13px] text-ink">
                <span className="flex items-center gap-2">
                  <span className={cx("h-2.5 w-2.5 rounded-full", SEGMENT_COLOR[line.key])} aria-hidden="true" />
                  {line.label}
                </span>
              </td>
              <td className="py-2 text-right font-mono text-sm tabular-nums text-ink">{money(line.amount)}</td>
              <td className="w-20 py-2 text-right font-mono text-[12px] tabular-nums text-ink-3">
                ({formatPercent(line.sharePercent)})
              </td>
            </tr>
          ))}
          <tr>
            <td className="py-2 text-[13px] text-ink">
              <span className="flex items-center gap-2">
                <span
                  className={cx("h-2.5 w-2.5 rounded-full", isLoss ? "bg-loss" : "bg-profit")}
                  aria-hidden="true"
                />
                {isLoss ? "Net loss" : "Net profit"}
              </span>
            </td>
            <td
              className={cx(
                "py-2 text-right font-mono text-sm tabular-nums",
                isLoss ? "text-loss" : "text-profit",
              )}
            >
              {money(scenario.netProfit)}
            </td>
            <td />
          </tr>
        </tbody>
      </table>

      <p className="border-t border-line pt-3 font-mono text-[12px] tabular-nums text-ink-2">
        Total costs {money(scenario.totalCosts)}{" "}
        {isLoss
          ? `− Loss ${money(-scenario.netProfit)}`
          : `+ Net profit ${money(scenario.netProfit)}`}{" "}
        = Revenue {money(scenario.revenue)}
      </p>
    </Card>
  )
}
