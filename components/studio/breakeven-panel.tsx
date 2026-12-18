import { SCENARIO_KEYS, type ScenarioResult, type StudioAnalysisResponse } from "@/types/studio"
import { formatMoney, formatPercent, formatRate } from "@/lib/studio/format"
import { adverseDirection, rateUnit } from "@/lib/studio/quote"
import { SCENARIO_META } from "./scenario-meta"
import { Card, Icon, SectionLabel, cx } from "./ui"

interface BreakEvenPanelProps {
  result: StudioAnalysisResponse
  scenario: ScenarioResult
}

/** Break-even selling price (with a price ruler) and break-even exchange rate (with cushion). */
export function BreakEvenPanel({ result, scenario }: BreakEvenPanelProps) {
  const { sourceCurrency: source, targetCurrency: target } = result
  const money = (value: number) => formatMoney(value, target)
  const name = SCENARIO_META[scenario.key].name
  const priceResult = scenario.breakEven.sellingPrice
  const fx = scenario.breakEven.exchangeRate
  const rate = scenario.inputs.exchangeRate
  const unit = rateUnit(result.exchangeRateQuote, source, target) // e.g. "INR per USD"
  // The engine's cushion is how far the rate can move against the seller (the source currency strengthening).
  const [adverse, recovery] = adverseDirection(result.exchangeRateQuote) === "down" ? ["fall", "rise"] : ["rise", "fall"]

  const otherCushions = SCENARIO_KEYS.filter((key) => key !== scenario.key).map((key) => {
    const other = result.scenarios[key].breakEven.exchangeRate
    const value = other.kind === "rate" ? formatPercent(other.cushionPercent) : "n/a"
    return `${SCENARIO_META[key].name} case cushion ${value}`
  })

  return (
    <Card aria-labelledby="breakeven-heading" className="flex flex-col gap-5">
      <h2 id="breakeven-heading" className="text-base font-semibold tracking-[-0.01em]">
        Break-even analysis ({name})
      </h2>

      {/* Break-even selling price */}
      <div className="flex flex-col gap-3">
        <SectionLabel>Break-even selling price</SectionLabel>
        {priceResult.possible ? (
          <>
            <span className="font-mono text-xl font-semibold tabular-nums">{money(priceResult.price)}</span>
            <PriceRuler breakEven={priceResult.price} price={scenario.revenue} money={money} />
          </>
        ) : (
          <EdgeCase
            tone="loss"
            icon={Icon.Block}
            badge="Impossible"
            text="Break-even price impossible: combined fees are 100% or more of the selling price."
          />
        )}
      </div>

      {/* Break-even exchange rate */}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <SectionLabel>Break-even exchange rate</SectionLabel>
        {fx.kind === "rate" ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xl font-semibold tabular-nums">
                {formatRate(fx.rate, 2)} <span className="text-sm font-medium text-ink-2">{unit}</span>
              </span>
              <span
                className={cx(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                  fx.cushionPercent >= 0
                    ? "border-profit/30 bg-profit-tint text-profit"
                    : "border-loss/30 bg-loss-tint text-loss",
                )}
              >
                {fx.cushionPercent >= 0 ? <Icon.Shield className="h-3.5 w-3.5" /> : <Icon.Alert className="h-3.5 w-3.5" />}
                {fx.cushionPercent >= 0 ? `${formatPercent(fx.cushionPercent)} cushion` : "Below break-even"}
              </span>
            </div>
            <p className="text-sm text-ink-2 text-pretty">
              {fx.cushionPercent >= 0
                ? `The ${unit} rate can ${adverse} ${formatPercent(fx.cushionPercent)}, from ${formatRate(rate)} to ${formatRate(fx.rate, 2)}, before this product starts losing money (a stronger ${source} makes ${source} costs dearer).`
                : `Already below break-even. The ${unit} rate would need to ${recovery} from ${formatRate(rate)} to ${formatRate(fx.rate, 2)} to break even (a weaker ${source}).`}
            </p>
          </>
        ) : fx.kind === "not_applicable" ? (
          <EdgeCase
            tone="neutral"
            icon={Icon.Minus}
            badge="Not applicable"
            text={`Exchange-rate break-even doesn't apply: no costs are in ${source}.`}
          />
        ) : (
          <EdgeCase
            tone="warn"
            icon={Icon.Warning}
            badge="Unreachable"
            text={
              priceResult.possible
                ? "No exchange rate reaches break-even at this price and shipping cost."
                : "No exchange rate reaches break-even while fees are 100% or more of the price."
            }
          />
        )}
        <p className="text-[12px] text-ink-3">{otherCushions.join(" · ")}</p>
      </div>
    </Card>
  )
}

const EDGE_TONE = {
  loss: "border-loss/30 bg-loss-tint text-loss",
  warn: "border-warn/30 bg-warn-tint text-warn",
  neutral: "border-line-strong bg-raised text-ink-2",
} as const

function EdgeCase({
  tone,
  icon: EdgeIcon,
  badge,
  text,
}: {
  tone: keyof typeof EDGE_TONE
  icon: typeof Icon.Check
  badge: string
  text: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-xl font-semibold text-ink-3">—</span>
      <span
        className={cx(
          "inline-flex items-center gap-1 self-start rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
          EDGE_TONE[tone],
        )}
      >
        <EdgeIcon className="h-3.5 w-3.5" />
        {badge}
      </span>
      <p className="text-sm text-ink-2 text-pretty">{text}</p>
    </div>
  )
}

/**
 * A 0..1.25 x max(price, break-even) ruler with both markers. The band between
 * them is the safety margin (emerald) or the shortfall (rose). Layout only.
 */
function PriceRuler({
  breakEven,
  price,
  money,
}: {
  breakEven: number
  price: number
  money: (value: number) => string
}) {
  const max = Math.max(price, breakEven) * 1.25
  const pos = (value: number) => (max > 0 ? (value / max) * 100 : 0)
  // Keep the text labels inside the card even when a marker sits near an edge.
  const labelPos = (value: number) => Math.min(Math.max(pos(value), 14), 86)
  const low = Math.min(price, breakEven)
  const high = Math.max(price, breakEven)
  const safe = price >= breakEven

  return (
    <div
      className="relative mt-1 h-16"
      role="img"
      aria-label={`Break-even ${money(breakEven)}, your price ${money(price)}`}
    >
      {/* break-even label above the track */}
      <span
        className="absolute top-0 -translate-x-1/2 whitespace-nowrap font-mono text-[12px] tabular-nums text-loss"
        style={{ left: `${labelPos(breakEven)}%` }}
      >
        Break-even {money(breakEven)}
      </span>
      <div className="absolute inset-x-0 top-7 h-1.5 rounded-full bg-raised" />
      <div
        className={cx("absolute top-7 h-1.5 rounded-full", safe ? "bg-profit/60" : "bg-loss/60")}
        style={{ left: `${pos(low)}%`, width: `${pos(high) - pos(low)}%` }}
      />
      <span
        className="absolute top-[22px] h-4 w-4 -translate-x-1/2 rounded-full border-2 border-surface bg-loss"
        style={{ left: `${pos(breakEven)}%` }}
      />
      <span
        className="absolute top-[22px] h-4 w-4 -translate-x-1/2 rounded-full border-2 border-surface bg-accent"
        style={{ left: `${pos(price)}%` }}
      />
      {/* price label below the track */}
      <span
        className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap font-mono text-[12px] tabular-nums text-accent"
        style={{ left: `${labelPos(price)}%` }}
      >
        Your price {money(price)}
      </span>
    </div>
  )
}
