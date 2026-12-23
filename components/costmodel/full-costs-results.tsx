import { formatMoney } from "@/lib/studio/format"
import { Card, STATUS_TEXT, StatusPill, cx } from "@/components/studio/ui"
import { sellingCurrency } from "@/lib/costmodel/form"
import type { FullCostsResponse, Step } from "@/lib/costmodel/types"

const show = (value: string, currency: string) => formatMoney(Number(value), currency)

function Figure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-[13px] leading-[18px] text-ink-2">{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className={cx("font-mono text-xl font-semibold tabular-nums sm:text-2xl", tone ?? "text-ink")}>{value}</span>
        {note && <span className="text-[12px] leading-[17px] text-ink-3">{note}</span>}
      </dd>
    </div>
  )
}

/** Profit, margin without tax, break-even price and home-currency profit, with the reasons under them. */
export function Headline({ data }: { data: FullCostsResponse }) {
  const { result, sellingCurrency: selling, homeCurrency: home } = data
  const uk = sellingCurrency(data.sellingMethod) === "GBP"
  const breakEven = result.breakEvenPrice
  return (
    <Card aria-labelledby="full-results-heading" className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="full-results-heading" className="text-base font-semibold tracking-[-0.01em]">
          Real profit per unit
        </h2>
        <StatusPill status={result.status} />
      </header>
      <dl className={cx("grid grid-cols-1 gap-5 min-[420px]:grid-cols-2", result.homeProfit !== null ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        <Figure
          label="Profit"
          value={show(result.profit, selling)}
          tone={STATUS_TEXT[result.status]}
          note={result.statusNote ?? "After expected returns"}
        />
        <Figure
          label={uk ? "Margin without VAT" : "Margin without tax"}
          value={`${result.marginPercent}%`}
          note={uk ? `${result.marginWithTaxPercent}% of the price with VAT` : "Profit ÷ price without tax"}
        />
        <Figure
          label="Break-even price"
          value={breakEven.possible && breakEven.price !== null ? show(breakEven.price, selling) : "None"}
          note={breakEven.possible ? (uk ? "Including VAT" : "Without US sales tax") : "No price covers these costs"}
        />
        {result.homeProfit !== null && (
          <Figure label={`Profit in ${home}`} value={show(result.homeProfit, home)} note={`At 1 ${selling} = ${data.exchangeRate} ${home}`} />
        )}
      </dl>
      <div className="flex flex-col gap-2 border-t border-line pt-4 text-sm text-ink-2">
        {data.reasons.map((reason) => (
          <p key={reason.code}>{reason.message}</p>
        ))}
        {data.warnings.map((warning) => (
          <p key={warning.code} className="text-warn">
            {warning.message}
          </p>
        ))}
      </div>
    </Card>
  )
}

function stepColour(step: Step, status: FullCostsResponse["result"]["status"]): string {
  if (step.kind === "start") return "bg-ink-3"
  if (step.kind === "end") return status === "LOSS" ? "bg-loss" : "bg-profit"
  return Number(step.amount) < 0 ? "bg-viz-2" : "bg-viz-1"
}

/**
 * "Where your profit goes": from the quick estimate to the real profit, one
 * bar per missing cost. Every amount and running total comes from the backend;
 * the only arithmetic here places the bars.
 */
export function ProfitSteps({ data }: { data: FullCostsResponse }) {
  const { steps, sellingCurrency: selling, result } = data
  const totals = [0, ...steps.map((step) => Number(step.after))]
  const low = Math.min(...totals)
  const high = Math.max(...totals)
  const position = (value: number) => (high === low ? 0 : ((value - low) / (high - low)) * 100)

  return (
    <Card aria-labelledby="full-steps-heading" className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 id="full-steps-heading" className="text-base font-semibold tracking-[-0.01em]">
          Where your profit goes
        </h2>
        <p className="text-[13px] text-ink-2">
          From a quick estimate with these same figures to your real profit, per unit. Each step is something the quick estimate does not count.
        </p>
      </header>
      <ol className="flex flex-col gap-4">
        {steps.map((step, index) => {
          const after = Number(step.after)
          const before = step.kind === "change" ? Number(steps[index - 1].after) : 0
          const left = position(Math.min(before, after))
          const width = position(Math.max(before, after)) - left
          const total = step.kind !== "change"
          const amount = `${!total && Number(step.amount) > 0 ? "+" : ""}${show(step.amount, selling)}`
          return (
            <li key={step.key} data-step={step.key} className={cx("flex flex-col gap-1.5", step.kind === "end" && "border-t border-line pt-4")}>
              <div className="flex items-start justify-between gap-4">
                <span className="flex min-w-0 flex-col">
                  <span className={cx("text-sm text-ink", total && "font-semibold")}>{step.label}</span>
                  <span className="text-[12px] leading-[17px] text-ink-3">{step.detail}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end font-mono tabular-nums">
                  <span className={cx("text-sm", total && "font-semibold", step.kind === "end" ? STATUS_TEXT[result.status] : "text-ink")}>
                    {amount}
                  </span>
                  {!total && <span className="text-[12px] leading-[17px] text-ink-3">leaves {show(step.after, selling)}</span>}
                </span>
              </div>
              <div className="relative h-3 rounded-[4px] bg-raised" aria-hidden="true">
                {/* The bar never vanishes: a tiny step still shows as a sliver. */}
                <span
                  className={cx("absolute inset-y-0 min-w-[2px] rounded-[3px]", stepColour(step, result.status))}
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
                {low < 0 && <span className="absolute -inset-y-1 w-px bg-ink-2" style={{ left: `${position(0)}%` }} />}
              </div>
            </li>
          )
        })}
      </ol>
      {low < 0 && <p className="text-[12px] text-ink-3">The thin upright line marks zero. Bars to its left are a loss.</p>}
    </Card>
  )
}

function RuleAndBase({ rule, base }: { rule: string; base: string }) {
  return (
    <>
      <span className="block text-[13px] leading-[18px] text-ink-2">{rule}</span>
      <span className="block text-[12px] leading-[17px] text-ink-3">{base}</span>
    </>
  )
}

/** Every cost the seller pays, with its rule and what the rule applies to. */
export function CostLines({ data }: { data: FullCostsResponse }) {
  const { result, sellingCurrency: selling } = data
  const taxed = Number(result.taxInPrice) !== 0
  const total = "py-2.5 text-right align-top font-mono text-sm tabular-nums"
  return (
    <Card aria-labelledby="full-lines-heading" className="flex flex-col gap-4">
      <h2 id="full-lines-heading" className="text-base font-semibold tracking-[-0.01em]">
        Every cost you pay
      </h2>
      <table className="w-full border-collapse text-left">
        <thead className="sr-only">
          <tr>
            <th scope="col">Cost, rule and base</th>
            <th scope="col">Amount per unit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          <tr>
            <th scope="row" className="py-2.5 pr-4 font-normal">
              <span className="block text-sm font-medium text-ink">{taxed ? "Price without VAT" : "Selling price"}</span>
              {taxed && <RuleAndBase rule="The price minus the VAT inside it" base={`Price with VAT ${show(result.price, selling)}`} />}
            </th>
            <td className={cx(total, "text-ink")}>{show(result.priceWithoutTax, selling)}</td>
          </tr>
          {data.lines.map((line) => (
            <tr key={line.key} data-line={line.key}>
              <th scope="row" className="py-2.5 pr-4 font-normal">
                <span className="block text-sm text-ink">{line.label}</span>
                <RuleAndBase rule={line.rule} base={line.base} />
              </th>
              <td className={cx(total, "text-ink")}>{show(line.amount, selling)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="py-2.5 pr-4 text-sm font-semibold text-ink">
              Real profit
            </th>
            <td className={cx(total, "font-semibold", STATUS_TEXT[result.status])}>{show(result.profit, selling)}</td>
          </tr>
        </tbody>
      </table>
      {result.roundedForDisplay && <p className="text-[12px] text-ink-3">Figures rounded for display.</p>}
    </Card>
  )
}

/** Costs the buyer pays: listed apart, never part of the seller's costs. */
export function NotYourCost({ data }: { data: FullCostsResponse }) {
  if (data.notYourCost.length === 0) return null
  return (
    <Card aria-labelledby="full-buyer-heading" className="flex flex-col gap-4">
      <h2 id="full-buyer-heading" className="text-base font-semibold tracking-[-0.01em]">
        Not your cost
      </h2>
      <ul className="flex flex-col divide-y divide-line">
        {data.notYourCost.map((item) => (
          <li key={item.key} data-buyer={item.key} className="flex items-start justify-between gap-4 py-2.5">
            <span className="min-w-0">
              <span className="block text-sm text-ink">{item.label}</span>
              <RuleAndBase rule={item.rule} base={item.base} />
              <span className="mt-1 block text-[13px] leading-[18px] text-ink-2">{item.explanation}</span>
            </span>
            <span className="shrink-0 font-mono text-sm tabular-nums text-ink-2">
              {item.amount === null ? "Not calculated" : show(item.amount, data.sellingCurrency)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function Assumptions({ data }: { data: FullCostsResponse }) {
  return (
    <Card aria-labelledby="full-assumptions-heading" className="flex flex-col gap-3">
      <h2 id="full-assumptions-heading" className="text-base font-semibold tracking-[-0.01em]">
        What this estimate assumes
      </h2>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-[19px] text-ink-2">
        {data.assumptions.map((text) => (
          <li key={text}>{text}</li>
        ))}
        {data.rateEnteredOn && <li>Exchange rate entered on {data.rateEnteredOn}.</li>}
      </ul>
      <p className="font-mono text-[11px] text-ink-3">
        Calculated with {data.calculationVersion}; quick estimate with {data.quickEstimate.calculationVersion}
      </p>
    </Card>
  )
}
