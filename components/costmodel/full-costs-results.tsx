import { type CSSProperties, useState } from "react"
import { Card, FadeOnChange, Icon, STATUS_TEXT, StatusPill, cx } from "@/components/studio/ui"
import { NOTICE, longDate, sellingCurrency } from "@/lib/costmodel/form"
import type { FullCostsResponse, Step } from "@/lib/costmodel/types"
import { formatMoney } from "@/lib/studio/format"
import { type RateOrigin, originText } from "@/lib/studio/rates"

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

/**
 * The main figure with the "Estimate" notice beside it. It sticks to the top
 * of the page, so the result stays in view while the long form is filled in.
 * It takes its own space, and fields scroll clear of it when focused
 * (scroll margins in full-costs.tsx), so it never hides the field in use.
 */
export function ResultBar({ data, message, stale }: { data: FullCostsResponse | null; message: string | null; stale: boolean }) {
  return (
    <section
      aria-label="Main result"
      data-result-bar
      className="sticky top-0 z-20 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap items-center gap-x-4 gap-y-1.5 sm:gap-x-6">
        <div aria-live="polite" aria-atomic="true" className="flex min-w-0 max-w-full flex-col">
          <span className="text-[12px] leading-[16px] text-ink-2">
            Profit after full costs<span className="max-sm:sr-only">, per unit</span>
          </span>
          {data && (
            <span className={cx("flex flex-wrap items-center gap-x-3 transition-opacity duration-200", stale && "opacity-60")}>
              <span
                data-main-profit
                className={cx("break-all font-mono text-xl font-semibold leading-7 tabular-nums sm:text-2xl", STATUS_TEXT[data.result.status])}
              >
                <FadeOnChange>{show(data.result.profit, data.sellingCurrency)}</FadeOnChange>
              </span>
              <span className="max-sm:sr-only">
                <StatusPill status={data.result.status} />
              </span>
            </span>
          )}
          {data?.result.statusNote && <span className="text-[12px] leading-[16px] text-ink-2">{data.result.statusNote}</span>}
          {message && <span className={cx("text-[12px] leading-[16px]", data ? "text-warn" : "text-ink-3")}>{message}</span>}
        </div>
        <p className="flex min-w-[150px] flex-1 items-start gap-2 text-[12px] leading-[16px] text-ink sm:text-[13px] sm:leading-[18px]">
          <Icon.Warning className="mt-px h-3.5 w-3.5 shrink-0 text-warn" />
          {NOTICE}
        </p>
      </div>
    </section>
  )
}

/** Margin without tax, break-even price and home-currency profit, with the reasons under them. The profit itself is in the ResultBar. */
export function Headline({ data }: { data: FullCostsResponse }) {
  const { result, sellingCurrency: selling, homeCurrency: home } = data
  const uk = sellingCurrency(data.sellingMethod) === "GBP"
  const breakEven = result.breakEvenPrice
  return (
    <Card aria-labelledby="full-results-heading" className="flex flex-col gap-5">
      <h2 id="full-results-heading" className="text-base font-semibold tracking-[-0.01em]">
        Your result, per unit
      </h2>
      <dl className={cx("grid grid-cols-1 gap-5 min-[420px]:grid-cols-2", result.homeProfit !== null && "lg:grid-cols-3")}>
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

/** Share of the track a bar always fills, so a tiny step still shows as a sliver. */
const SLIVER = 0.6
const REVEAL_STAGGER_MS = 60

/**
 * One bar, placed with a transform only. It grows from where the step starts
 * the first time it is drawn, and slides when its value changes. `left`,
 * `width` and `from` are percentages of the track.
 */
function StepBar({ left, width, from, delay, colour, onDrawn }: { left: number; width: number; from: number; delay: number; colour: string; onDrawn: () => void }) {
  const [drawn, setDrawn] = useState(false)
  const size = Math.max(width, SLIVER)
  return (
    <span
      onTransitionEnd={() => {
        setDrawn(true)
        onDrawn()
      }}
      className={cx("step-bar absolute inset-0", !drawn && "step-bar-first", colour)}
      style={{
        transform: `translateX(${Math.min(left, 100 - size)}%) scaleX(${size / 100})`,
        transitionDelay: drawn ? "0ms" : `${delay}ms`,
        "--bar-from": `${from}%`,
      } as CSSProperties}
    />
  )
}

/**
 * "Where your profit goes": from the quick estimate to the profit after full costs, one
 * bar per missing cost. Every amount and running total comes from the backend;
 * the only arithmetic here places the bars.
 */
export function ProfitSteps({ data }: { data: FullCostsResponse }) {
  const { steps, sellingCurrency: selling, result } = data
  // Bars follow one another only when the chart first appears, not when a step is added later.
  const [revealed, setRevealed] = useState(false)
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
          From a quick estimate with these same figures to your profit after full costs, per unit. Each step is something the quick estimate does not count.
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
              <div className="relative h-3" aria-hidden="true">
                <div className="absolute inset-0 overflow-hidden rounded-[4px] bg-raised">
                  <StepBar
                    left={left}
                    width={width}
                    from={position(before)}
                    delay={revealed ? 0 : index * REVEAL_STAGGER_MS}
                    colour={stepColour(step, result.status)}
                    onDrawn={() => step.kind === "end" && setRevealed(true)}
                  />
                </div>
                {low < 0 && <span className="absolute -inset-y-1 w-px bg-ink-2 transition-[left] duration-300 motion-reduce:transition-none" style={{ left: `${position(0)}%` }} />}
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
        How it adds up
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
              Profit after full costs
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

/** The most important assumptions, with the rest, the rate date and the versions one click away. */
export function Assumptions({ data, rateOrigin }: { data: FullCostsResponse; rateOrigin: RateOrigin | null }) {
  const [all, setAll] = useState(false)
  const list = "flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-[19px] text-ink-2"
  return (
    <Card aria-labelledby="full-assumptions-heading" className="flex flex-col gap-3">
      <h2 id="full-assumptions-heading" className="text-base font-semibold tracking-[-0.01em]">
        What this estimate assumes
      </h2>
      <ul className={list}>
        {data.assumptions.filter((item) => item.important).map((item) => (
          <li key={item.text}>{item.text}</li>
        ))}
      </ul>
      <button
        type="button"
        aria-expanded={all}
        aria-controls="full-all-assumptions"
        onClick={() => setAll(!all)}
        className="flex items-center gap-1.5 self-start rounded-[4px] text-[13px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {all ? "Show fewer" : "See all assumptions"}
        <Icon.Chevron className={cx("h-3.5 w-3.5 transition-transform duration-150", all && "rotate-180")} />
      </button>
      <div id="full-all-assumptions" hidden={!all}>
        <ul className={list}>
          {data.assumptions.filter((item) => !item.important).map((item) => (
            <li key={item.text}>{item.text}</li>
          ))}
          {rateOrigin?.kind === "typed" && data.rateEnteredOn && <li>Exchange rate entered on {longDate(data.rateEnteredOn)}.</li>}
          {rateOrigin && rateOrigin.kind !== "typed" && <li>{originText(rateOrigin)}.</li>}
        </ul>
        <p className="mt-3 font-mono text-[11px] text-ink-3">
          Calculated with {data.calculationVersion}; quick estimate with {data.quickEstimate.calculationVersion}
        </p>
      </div>
    </Card>
  )
}
