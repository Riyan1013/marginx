"use client"

/**
 * "What moves your profit": a tornado chart of the seven inputs (each moved
 * -/+ step%) and net profit across exchange rates. Both are drawn from
 * POST /api/v1/studio/sensitivity; every plotted value is an engine result.
 * The code here only positions marks (layout maths), it computes no figures.
 */

import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { fetchSensitivity } from "@/lib/studio/api"
import { formatMoney, formatPercent, formatRate } from "@/lib/studio/format"
import { quotePair, rateSentence } from "@/lib/studio/quote"
import type {
  FxCurvePoint,
  ScenarioKey,
  SensitivityDriver,
  StudioAnalysisRequest,
  StudioSensitivityResponse,
} from "@/types/studio"
import { SCENARIO_META } from "./scenario-meta"
import { Card, Icon, SectionLabel, Skeleton, cx } from "./ui"

// ---------------------------------------------------------------- data

interface SensitivityState {
  signature: string
  data: StudioSensitivityResponse | null
  failed: boolean
}

export function useSensitivity(request: StudioAnalysisRequest | null, scenario: ScenarioKey) {
  const signature = request ? JSON.stringify({ request, scenario }) : ""
  const [state, setState] = useState<SensitivityState>({ signature: "", data: null, failed: false })
  // Bumped to fetch again after a rate limit has passed.
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!signature) return
    const controller = new AbortController()
    let timer: number | undefined
    const { request: analysis, scenario: key } = JSON.parse(signature) as {
      request: StudioAnalysisRequest
      scenario: ScenarioKey
    }
    fetchSensitivity({ analysis, scenario: key }, controller.signal).then((outcome) => {
      if (outcome.kind === "aborted") return
      if (outcome.kind === "limited") {
        // Keep showing the last figures (as loading) and try again once the limit has passed.
        timer = window.setTimeout(() => setRetry((count) => count + 1), outcome.retryAfterSeconds * 1000)
        return
      }
      setState((current) => ({
        signature,
        data: outcome.kind === "ok" ? outcome.data : current.data,
        failed: outcome.kind !== "ok",
      }))
    })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [signature, retry])

  return { data: state.data, loading: state.signature !== signature, failed: state.failed }
}

// ---------------------------------------------------------------- layout helpers

/** Evenly spaced "nice" ticks covering [min, max]. */
function niceTicks(min: number, max: number, target = 4): number[] {
  const span = max - min || Math.abs(max) || 1
  const raw = span / target
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalised = raw / magnitude
  const step = (normalised < 1.5 ? 1 : normalised < 3 ? 2 : normalised < 7 ? 5 : 10) * magnitude
  const start = Math.floor(min / step) * step
  const end = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let value = start; value <= end + step / 2; value += step) ticks.push(Number(value.toFixed(10)))
  return ticks
}

function ChartTooltip({ children, style }: { children: ReactNode; style: CSSProperties }) {
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute z-10 min-w-40 -translate-x-1/2 rounded-input border border-line-strong bg-raised px-3 py-2 text-[12px] shadow-lg"
      style={style}
    >
      {children}
    </div>
  )
}

function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group text-[13px]">
      <summary className="cursor-pointer select-none text-ink-3 hover:text-ink-2">Show data table</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-ink-3">
              {head.map((cell, index) => (
                <th key={index} scope="col" className="py-2 pr-4 font-semibold">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b border-line/60">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="py-1.5 pr-4 font-mono tabular-nums text-ink-2">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

// ---------------------------------------------------------------- tornado

function driverValue(driver: SensitivityDriver, value: number, data: StudioSensitivityResponse): string {
  if (driver.field === "platformFeePercent" || driver.field === "paymentFeePercent") return formatPercent(value, 2)
  if (driver.field === "exchangeRate") return formatRate(value)
  const currency = driver.field === "productCost" || driver.field === "otherFixedCosts" ? data.sourceCurrency : data.targetCurrency
  return formatMoney(value, currency)
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-[12px] text-ink-2">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-viz-2" aria-hidden="true" /> Input lowered
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-viz-1" aria-hidden="true" /> Input raised
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-px bg-ink-2" aria-hidden="true" /> Current profit
      </span>
    </div>
  )
}

function TornadoChart({ data }: { data: StudioSensitivityResponse }) {
  const [active, setActive] = useState<number | null>(null)
  const currency = data.targetCurrency
  const base = data.baseline.netProfit
  const values = data.drivers.flatMap((d) => [d.lowNetProfit, d.highNetProfit]).concat(base)
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const pad = (rawMax - rawMin || 1) * 0.06
  const min = rawMin - pad
  const max = rawMax + pad
  const pos = (value: number) => ((value - min) / (max - min)) * 100
  const zeroInside = min < 0 && max > 0
  const step = data.stepPercent

  const bar = (from: number, to: number, colour: string) => {
    const left = Math.min(pos(from), pos(to))
    const width = Math.abs(pos(to) - pos(from))
    if (width === 0) return null
    const rightward = to > from
    return (
      <span
        className={cx("absolute top-1/2 h-3.5 -translate-y-1/2", colour, rightward ? "rounded-r" : "rounded-l")}
        style={{ left: `${left}%`, width: `${width}%` }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <Legend />
      <div className="flex flex-col">
        {data.drivers.map((driver, index) => {
          const lowFirst = driver.lowNetProfit <= driver.highNetProfit
          return (
            <div
              key={driver.field}
              tabIndex={0}
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive((current) => (current === index ? null : current))}
              onFocus={() => setActive(index)}
              onBlur={() => setActive((current) => (current === index ? null : current))}
              aria-label={`${driver.label}: lowered by ${step}% to ${driverValue(driver, driver.lowValue, data)}, profit ${formatMoney(driver.lowNetProfit, currency)}; raised${driver.capped ? " (capped at 100%)" : ` by ${step}%`} to ${driverValue(driver, driver.highValue, data)}, profit ${formatMoney(driver.highNetProfit, currency)}`}
              className={cx(
                "relative grid grid-cols-[minmax(84px,132px)_minmax(0,1fr)_auto] items-center gap-2 sm:gap-3 rounded-input px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active === index && "bg-raised/60",
              )}
            >
              <span className="truncate text-[13px] text-ink">{driver.label}</span>
              <span className="relative h-7">
                {zeroInside && (
                  <span className="absolute inset-y-0 w-px border-l border-dashed border-ink-3/70" style={{ left: `${pos(0)}%` }} aria-hidden="true" />
                )}
                {bar(base, driver.lowNetProfit, "bg-viz-2")}
                {bar(base, driver.highNetProfit, "bg-viz-1")}
                <span className="absolute inset-y-0 w-px bg-ink-2" style={{ left: `${pos(base)}%` }} aria-hidden="true" />
                {active === index && (
                  <ChartTooltip style={{ left: `${pos(base)}%`, bottom: "calc(100% + 6px)" }}>
                    {(lowFirst
                      ? [["lowered", driver.lowValue, driver.lowNetProfit, "bg-viz-2"], ["raised", driver.highValue, driver.highNetProfit, "bg-viz-1"]]
                      : [["raised", driver.highValue, driver.highNetProfit, "bg-viz-1"], ["lowered", driver.lowValue, driver.lowNetProfit, "bg-viz-2"]]
                    ).map(([kind, input, profit, colour]) => (
                      <div key={kind as string} className="flex items-center gap-2 py-0.5">
                        <span className={cx("h-0.5 w-3 rounded-full", colour as string)} aria-hidden="true" />
                        <span className="font-mono font-semibold tabular-nums text-ink">{formatMoney(profit as number, currency)}</span>
                        <span className="text-ink-3">
                          {kind === "raised" && driver.capped ? "capped at" : kind} → {driverValue(driver, input as number, data)}
                        </span>
                      </div>
                    ))}
                  </ChartTooltip>
                )}
              </span>
              <span className="min-w-12 text-right font-mono text-[12px] sm:w-[92px] tabular-nums text-ink-2">
                {driver.swing === 0 ? "no effect" : formatMoney(driver.swing, currency)}
              </span>
            </div>
          )
        })}
      </div>
      <p className="text-[12px] leading-5 text-ink-3">
        Each input is moved {step}% down and up on its own, everything else held at the{" "}
        {SCENARIO_META[data.scenario].name} values; the bars show where profit per unit lands. The figure on the right is the
        swing: the gap in profit between the two.
        {zeroInside && " The dashed line is zero profit."}
        {data.drivers.some((d) => d.capped) && " A fee raised past 100% is capped at 100%."}
      </p>
      <DataTable
        caption="Profit when each input is lowered and raised"
        head={["Input", `−${step}%`, "Profit", `+${step}%`, "Profit", "Swing"]}
        rows={data.drivers.map((d) => [
          d.label,
          driverValue(d, d.lowValue, data),
          formatMoney(d.lowNetProfit, currency),
          driverValue(d, d.highValue, data),
          formatMoney(d.highNetProfit, currency),
          formatMoney(d.swing, currency),
        ])}
      />
    </div>
  )
}

// ---------------------------------------------------------------- FX curve

const CHART_HEIGHT = 260
const MARGIN = { top: 28, right: 20, bottom: 40, left: 64 }

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0)
      if (next > 0) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

/** `height` and `compact` (no footnote) are for the Dashboard's smaller copy; the Studio uses the defaults. */
export function FxCurveChart({
  data,
  height = CHART_HEIGHT,
  compact = false,
}: {
  data: StudioSensitivityResponse
  height?: number
  compact?: boolean
}) {
  const { ref, width } = useWidth<HTMLDivElement>()
  const points = data.fxCurve
  const currentRate = data.baseline.inputs.exchangeRate
  const currentIndex = Math.max(0, points.findIndex((p) => p.rate === currentRate))
  const [active, setActive] = useState<number | null>(null)
  const fx = data.baseline.breakEvenExchangeRate
  const breakEven = fx.kind === "rate" && points.some((p) => p.rate === fx.rate) ? fx.rate : null
  const { sourceCurrency: src, targetCurrency: tgt } = data
  // Rates are in the analysis' quote: "1 {rb} = rate {rq}".
  const { base: rb, quoted: rq } = quotePair(data.exchangeRateQuote, src, tgt)

  const innerWidth = Math.max(120, width - MARGIN.left - MARGIN.right)
  const innerHeight = height - MARGIN.top - MARGIN.bottom
  const xMin = points[0]?.rate ?? 0
  const xMax = points[points.length - 1]?.rate ?? 1
  const profits = points.map((p) => p.netProfit)
  const yTicks = niceTicks(Math.min(0, ...profits), Math.max(0, ...profits))
  const yMin = yTicks[0]
  const yMax = yTicks[yTicks.length - 1]
  const x = (rate: number) => MARGIN.left + ((rate - xMin) / (xMax - xMin || 1)) * innerWidth
  const y = (profit: number) => MARGIN.top + (1 - (profit - yMin) / (yMax - yMin || 1)) * innerHeight
  const xTicks = niceTicks(xMin, xMax, Math.max(3, Math.floor(innerWidth / 110))).filter((t) => t >= xMin && t <= xMax)
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.rate).toFixed(2)},${y(p.netProfit).toFixed(2)}`).join(" ")

  const nearest = (clientX: number, rect: DOMRect) => {
    const rate = xMin + ((clientX - rect.left - MARGIN.left) / innerWidth) * (xMax - xMin)
    let best = 0
    points.forEach((p, i) => {
      if (Math.abs(p.rate - rate) < Math.abs(points[best].rate - rate)) best = i
    })
    return best
  }
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) =>
    setActive(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    setActive((current) => {
      const from = current ?? currentIndex
      return Math.min(points.length - 1, Math.max(0, from + (event.key === "ArrowRight" ? 1 : -1)))
    })
  }

  const shown = active !== null ? points[active] : null
  const current = points[currentIndex]
  const labelRight = (px: number) => px > MARGIN.left + innerWidth * 0.6

  return (
    <div className="flex flex-col gap-4">
      <div ref={ref} className="relative w-full">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Net profit per unit from ${formatRate(xMin)} to ${formatRate(xMax)} ${rq} per ${rb}. Use the left and right arrow keys to read points.`}
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          className="block touch-none select-none rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {/* gridlines + y labels */}
          {yTicks.map((tick) => (
            <g key={`y${tick}`}>
              <line x1={MARGIN.left} x2={MARGIN.left + innerWidth} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-ink-3 font-mono text-[11px]">
                {formatMoney(tick, tgt)}
              </text>
            </g>
          ))}
          {/* x labels */}
          {xTicks.map((tick) => (
            <text key={`x${tick}`} x={x(tick)} y={MARGIN.top + innerHeight + 18} textAnchor="middle" className="fill-ink-3 font-mono text-[11px]">
              {formatRate(tick, 2)}
            </text>
          ))}
          <text x={MARGIN.left + innerWidth / 2} y={height - 4} textAnchor="middle" className="fill-ink-3 text-[11px]">
            Exchange rate ({rq} per 1 {rb}) → {rq} weaker
          </text>

          {/* zero-profit reference line */}
          {yMin < 0 && yMax > 0 && (
            <g>
              <line x1={MARGIN.left} x2={MARGIN.left + innerWidth} y1={y(0)} y2={y(0)} stroke="var(--color-ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />
            </g>
          )}
          {/* break-even rate reference line */}
          {breakEven !== null && (
            <g>
              <line x1={x(breakEven)} x2={x(breakEven)} y1={MARGIN.top} y2={MARGIN.top + innerHeight} stroke="var(--color-ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />
              <text
                x={x(breakEven) + (labelRight(x(breakEven)) ? -6 : 6)}
                y={MARGIN.top - 10}
                textAnchor={labelRight(x(breakEven)) ? "end" : "start"}
                className="fill-ink-2 text-[11px]"
              >
                Break-even rate {formatRate(breakEven, 2)}
              </text>
            </g>
          )}

          {/* the curve */}
          <path d={path} fill="none" stroke="var(--color-viz-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          {/* current rate marker */}
          {current && (
            <g>
              <circle cx={x(current.rate)} cy={y(current.netProfit)} r={5} fill="var(--color-viz-1)" stroke="var(--color-surface)" strokeWidth={2} />
              <text
                x={x(current.rate) + (labelRight(x(current.rate)) ? -10 : 10)}
                y={y(current.netProfit) + (current.netProfit >= 0 ? 16 : -10)}
                textAnchor={labelRight(x(current.rate)) ? "end" : "start"}
                className="fill-ink text-[11px] font-semibold"
              >
                Current {formatRate(current.rate, 2)}: {formatMoney(current.netProfit, tgt)}
              </text>
            </g>
          )}

          {/* crosshair */}
          {shown && (
            <g pointerEvents="none">
              <line x1={x(shown.rate)} x2={x(shown.rate)} y1={MARGIN.top} y2={MARGIN.top + innerHeight} stroke="var(--color-line-strong)" strokeWidth={1} />
              <circle cx={x(shown.rate)} cy={y(shown.netProfit)} r={4.5} fill="var(--color-viz-1)" stroke="var(--color-surface)" strokeWidth={2} />
            </g>
          )}
          {/* hit area */}
          <rect x={MARGIN.left} y={MARGIN.top} width={innerWidth} height={innerHeight} fill="transparent" />
        </svg>
        {shown && (
          <ChartTooltip style={{ left: Math.min(Math.max(x(shown.rate), 90), width - 90), top: 0 }}>
            <div className="font-mono text-[13px] font-semibold tabular-nums text-ink">{formatMoney(shown.netProfit, tgt)}</div>
            <div className="text-ink-3">
              profit per unit · margin <span className="font-mono tabular-nums text-ink-2">{formatPercent(shown.marginPercent)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-ink-2">
              <span className="h-0.5 w-3 rounded-full bg-viz-1" aria-hidden="true" />
              at 1 {rb} = <span className="font-mono tabular-nums">{formatRate(shown.rate)}</span> {rq}
            </div>
          </ChartTooltip>
        )}
        <span className="sr-only" aria-live="polite">
          {shown ? `${formatRate(shown.rate)} ${rq} per ${rb}: profit ${formatMoney(shown.netProfit, tgt)}, margin ${formatPercent(shown.marginPercent)}` : ""}
        </span>
      </div>
      {!compact && (
        <p className="text-[12px] leading-5 text-ink-3">
          {points.length} separate engine calculations of the {SCENARIO_META[data.scenario].name} scenario, changing only the
          exchange rate. Moving right means each {rb} buys more {rq}, so {src} costs{" "}
          {data.exchangeRateQuote === "source_per_target" ? "shrink" : "grow"} in {tgt}.
          {fx.kind === "not_applicable" && ` There are no ${src} costs, so the rate does not change profit.`}
          {fx.kind === "unreachable" && " Profit stays below zero at every rate: the price does not cover fees and shipping."}
          {fx.kind === "rate" && breakEven === null && ` The break-even rate (${formatRate(fx.rate, 2)}) is outside this range.`}
        </p>
      )}
      <DataTable
        caption="Net profit per unit by exchange rate"
        head={[`Rate (${rq} per ${rb})`, "Profit / unit", "Margin", "Status"]}
        rows={points.map((p: FxCurvePoint) => [
          formatRate(p.rate),
          formatMoney(p.netProfit, tgt),
          formatPercent(p.marginPercent),
          p.status === "PROFITABLE" ? "Profitable" : p.status === "LOSS" ? "Loss" : "Break-even",
        ])}
      />
    </div>
  )
}

// ---------------------------------------------------------------- panel

export function SensitivityPanel({
  request,
  scenario,
}: {
  request: StudioAnalysisRequest | null
  scenario: ScenarioKey
}) {
  const { data, loading, failed } = useSensitivity(request, scenario)
  const top = data?.drivers[0]

  return (
    <section id="sensitivity" aria-labelledby="sensitivity-title" className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="sensitivity-title" className="text-lg font-semibold tracking-[-0.01em]">
            What moves your profit
          </h2>
          <p className="text-[13px] text-ink-2">
            {SCENARIO_META[scenario].name} scenario. Every point and bar is calculated by the engine.
          </p>
        </div>
        {loading && data && <span className="text-[12px] text-ink-3">Updating…</span>}
      </div>

      {failed && !data && (
        <Card className="flex items-center gap-3 text-[13px] text-ink-2">
          <Icon.Alert className="text-warn" /> Sensitivity could not be calculated right now.
        </Card>
      )}

      {!data && !failed && (
        <div className="grid grid-cols-1 gap-5" aria-hidden="true">
          <Skeleton className="h-72 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      )}

      {data && (
        <div className={cx("grid grid-cols-1 gap-5 transition-opacity duration-200", loading && "opacity-60")}>
          <Card className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <SectionLabel>Biggest profit drivers (±{data.stepPercent}%)</SectionLabel>
              {top && top.swing > 0 && (
                <p className="text-sm text-ink">
                  <span className="font-semibold">{top.label}</span> moves profit most: between −{data.stepPercent}% and +
                  {data.stepPercent}% profit per unit differs by{" "}
                  <span className="font-mono tabular-nums">{formatMoney(top.swing, data.targetCurrency)}</span>.
                </p>
              )}
            </div>
            <TornadoChart data={data} />
          </Card>
          <Card className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <SectionLabel>Profit across exchange rates</SectionLabel>
              {data.baseline.breakEvenExchangeRate.kind === "rate" && (
                <p className="text-sm text-ink">
                  Profit reaches zero at{" "}
                  <span className="font-mono tabular-nums">
                    {rateSentence(
                      data.exchangeRateQuote,
                      data.sourceCurrency,
                      data.targetCurrency,
                      formatRate(data.baseline.breakEvenExchangeRate.rate, 2),
                    )}
                  </span>
                  .
                </p>
              )}
            </div>
            <FxCurveChart data={data} />
          </Card>
        </div>
      )}
    </section>
  )
}
