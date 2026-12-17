import type { ReactNode } from "react"
import { SCENARIO_KEYS, type ScenarioKey, type StudioAnalysisResponse } from "@/types/studio"
import { formatMoney, formatPercent } from "@/lib/studio/format"
import { SCENARIO_META, joinNames } from "./scenario-meta"
import { Icon, cx } from "./ui"

type Tone = "profit" | "warn" | "loss"

const TONE: Record<Tone, { box: string; badge: string; icon: typeof Icon.Check }> = {
  profit: {
    box: "verdict-glow border-profit/30 bg-profit-tint",
    badge: "bg-profit/15 text-profit",
    icon: Icon.Check,
  },
  warn: { box: "border-warn/30 bg-warn-tint", badge: "bg-warn/15 text-warn", icon: Icon.Warning },
  loss: { box: "border-loss/30 bg-loss-tint", badge: "bg-loss/15 text-loss", icon: Icon.Alert },
}

const Figure = ({ children, className }: { children: string; className?: string }) => (
  <span className={cx("font-mono text-sm tabular-nums text-ink", className)}>{children}</span>
)

/**
 * The headline. Tone rule: emerald when all three scenarios are profitable,
 * rose when Base loses money, amber otherwise. Text is built only from API values.
 */
export function VerdictBanner({ result }: { result: StudioAnalysisResponse }) {
  const { scenarios, summary, targetCurrency } = result
  const money = (value: number) => formatMoney(value, targetCurrency)

  // Ties go to the scenario the reader expects: Worst for "lowest", Best for "highest".
  const pickLowest = (value: (key: ScenarioKey) => number): ScenarioKey =>
    [...SCENARIO_KEYS].reverse().reduce((a, b) => (value(b) < value(a) ? b : a))
  const pickHighest = (value: (key: ScenarioKey) => number): ScenarioKey =>
    SCENARIO_KEYS.reduce((a, b) => (value(b) > value(a) ? b : a))
  const lowest = pickLowest((key) => scenarios[key].netProfit)
  const minKey = pickLowest((key) => scenarios[key].profitMarginPercent)
  const maxKey = pickHighest((key) => scenarios[key].profitMarginPercent)
  const minMargin = formatPercent(summary.marginRangePercent.min)
  const maxMargin = formatPercent(summary.marginRangePercent.max)

  const profitable = SCENARIO_KEYS.filter((key) => scenarios[key].status === "PROFITABLE")
  const losses = SCENARIO_KEYS.filter((key) => scenarios[key].status === "LOSS")
  const breakEvens = SCENARIO_KEYS.filter((key) => scenarios[key].status === "BREAK_EVEN")

  let tone: Tone
  let title: string
  let body: ReactNode

  if (summary.profitableCount === SCENARIO_KEYS.length) {
    tone = "profit"
    title = "Profitable in all 3 scenarios"
    body = (
      <>
        {minMargin === maxMargin ? (
          <>
            Margin is <Figure>{minMargin}</Figure> in every scenario.{" "}
          </>
        ) : (
          <>
            Margin ranges from <Figure>{minMargin}</Figure> ({SCENARIO_META[minKey].name}) to{" "}
            <Figure>{maxMargin}</Figure> ({SCENARIO_META[maxKey].name}).{" "}
          </>
        )}
        {lowest === "worst" ? "Worst-case profit is " : `Lowest profit (${SCENARIO_META[lowest].name}) is `}
        <Figure className="text-profit">{money(scenarios[lowest].netProfit)}</Figure> per unit.
      </>
    )
  } else {
    tone = scenarios.base.status === "LOSS" ? "loss" : "warn"
    const affected = losses.length > 0 ? losses : breakEvens
    const plural = affected.length > 1 ? "s" : ""
    title =
      losses.length > 0
        ? `Loss in the ${joinNames(affected)} scenario${plural}`
        : `Break-even in the ${joinNames(affected)} scenario${plural}`
    const lowestResult = scenarios[lowest]
    body = (
      <>
        {lowest === "worst" ? "Worst-case" : SCENARIO_META[lowest].name} net profit is{" "}
        <Figure className={lowestResult.status === "LOSS" ? "text-loss" : "text-ink"}>
          {money(lowestResult.netProfit)}
        </Figure>{" "}
        per unit (<Figure>{formatPercent(lowestResult.profitMarginPercent)}</Figure> margin).{" "}
        {profitable.length === 0
          ? "No scenario is profitable."
          : `${joinNames(profitable)} ${profitable.length === 1 ? "remains" : "remain"} profitable.`}
      </>
    )
  }

  const style = TONE[tone]
  const ToneIcon = style.icon
  return (
    <section
      aria-label="Profitability verdict"
      className={cx(
        "flex flex-col justify-between gap-4 rounded-card border p-6 sm:flex-row sm:items-center",
        style.box,
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cx("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full", style.badge)}>
          <ToneIcon className="h-5 w-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold tracking-[-0.015em]">{title}</h2>
          <p className="text-sm text-ink-2 text-pretty">{body}</p>
        </div>
      </div>
      <span className="shrink-0 self-start text-[13px] text-ink-2 sm:self-center">
        Figures rounded for display
      </span>
    </section>
  )
}
