"use client"

/**
 * Home page. It answers one question: which of my products need attention?
 *
 * Every saved analysis is calculated live by the engine as a quick estimate.
 * The page picks, counts and sorts those results and shows when each exchange
 * rate is from; it works out no figures and never adds up money.
 */

import Link from "next/link"
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { LegendsDashboardPanel } from "@/components/legends/dashboard-panel"
import { useEngineStatus } from "@/components/shell/engine-status"
import { Button, FadeOnChange, Icon, Skeleton, cx } from "@/components/studio/ui"
import { type SavedAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import type { EngineResult } from "@/lib/analyses/use-engine-results"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"
import {
  type Filter,
  type Scale,
  type Summary,
  bandOf,
  byAttention,
  hasWorstCase,
  matches,
  oddityOf,
  placeOf,
  rateDateText,
  scaleOf,
  sidedText,
  standingOf,
  summarise,
  verdictOf,
} from "@/lib/dashboard/products"
import { useLiveResults } from "@/lib/dashboard/use-live-results"
import { LEGENDS_ENABLED } from "@/lib/legends/config"
import { formatMoney, formatPercent } from "@/lib/studio/format"
import { localToday } from "@/lib/studio/rates"
import type { ScenarioResult, StudioAnalysisResponse } from "@/types/studio"
import styles from "./dashboard.module.css"

/** Rows shown before "Show all", unless that would hide only one or two. */
const FIRST_ROWS = 6
const MOST_ROWS = 8
/** Long enough for the last band to be drawn. */
const DRAWN_MS = 900

interface SavedProduct {
  key: string
  analysis: SavedAnalysis
  result: EngineResult
}

const hrefOf = ({ key }: SavedProduct) => `/studio?analysis=${encodeURIComponent(key)}`

const FILTER_LABEL: Record<Filter, string> = {
  loses_now: "Lose money now",
  loses_worst: "Lose money in worst case",
}

const LINK = "inline-flex items-center gap-2 rounded-input px-3.5 py-2 text-sm font-medium"
const PRIMARY = cx(LINK, "bg-accent text-canvas hover:opacity-90", styles.focus)
const SECONDARY = cx(LINK, "border border-line bg-raised text-ink hover:border-line-strong", styles.focus)

// ---------------------------------------------------------------- summaries

const SUMMARY = "flex min-w-0 flex-col items-start gap-1 px-4 py-4 text-left sm:px-6"
const COUNT = "text-[28px] font-semibold leading-8 tracking-[-0.02em] tabular-nums"

function CountSummary({
  filter,
  count,
  soFar,
  active,
  onPick,
}: {
  filter: Filter
  /** Null when nothing could be calculated. */
  count: number | null
  soFar: boolean
  active: boolean
  onPick: (filter: Filter) => void
}) {
  const tone = !count ? "text-ink-2" : filter === "loses_now" ? "text-loss" : "text-warn"
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={count === null}
      onClick={() => onPick(filter)}
      className={cx(SUMMARY, styles.glass, styles.focus, "cursor-pointer disabled:cursor-default")}
    >
      <span className={cx(COUNT, tone)}>{count === null ? "–" : <FadeOnChange>{String(count)}</FadeOnChange>}</span>
      <span className="text-sm leading-5 text-ink">
        {FILTER_LABEL[filter]}
        {soFar && <span className="text-ink-2">, so far</span>}
      </span>
    </button>
  )
}

function LowestMargin({ product, soFar }: { product: SavedProduct | null; soFar: boolean }) {
  const layout = cx(SUMMARY, "col-span-2 border-t border-line sm:col-span-1 sm:border-l sm:border-t-0")
  if (product?.result.kind !== "ok") {
    return (
      <div className={layout}>
        <span className={cx(COUNT, "text-ink-2")}>–</span>
        <span className="text-sm leading-5 text-ink">Lowest margin in Base</span>
      </div>
    )
  }
  const { base } = product.result.data.scenarios
  return (
    <Link href={hrefOf(product)} className={cx(layout, styles.glass, styles.focus)}>
      <span className={cx(COUNT, base.status === "LOSS" ? "text-loss" : "text-ink")}>
        <FadeOnChange>{sidedText(formatPercent(base.profitMarginPercent), base.status)}</FadeOnChange>
      </span>
      <span className="w-full truncate text-sm leading-5 text-ink">
        Lowest margin in Base{soFar && <span className="text-ink-2">, so far</span>}
        <span className="text-ink-2">: {product.analysis.name}</span>
      </span>
    </Link>
  )
}

const some = (count: number, one: string, many: string) => (count === 0 ? [] : [count === 1 ? `1 product ${one}` : `${count} products ${many}`])

/** What the counts leave out. */
function gapsIn(summary: Summary<SavedProduct>): string[] {
  return [
    ...some(summary.waiting, "is still being calculated.", "are still being calculated."),
    ...some(summary.invalid, "has inputs to fix.", "have inputs to fix."),
  ]
}

// ---------------------------------------------------------------- products

/** Lowest to highest margin on one scale for all products, with a dot for Base. The row says the same in words and figures. */
function ProfitBand({ data, scale }: { data: StudioAnalysisResponse; scale: Scale }) {
  const { from, to, base, cutLeft, cutRight, beyond } = bandOf(data, scale)
  const zero = placeOf(0, scale)
  const crosses = from < zero && to > zero
  const tone = standingOf(data) === "loses_now" ? "now" : "worst"
  return (
    <>
      {to < zero && (
        <span className={cx(styles.part, styles.stem)} data-side="loss" data-tone={tone} data-cut={cutLeft ? "left" : undefined} style={{ left: `${to}%`, right: `${100 - zero}%` }} />
      )}
      {from > zero && (
        <span className={cx(styles.part, styles.stem)} data-side="profit" data-cut={cutRight && from === 100 ? "right" : undefined} style={{ left: `${zero}%`, right: `${100 - from}%` }} />
      )}
      {from < zero && (
        <span
          className={styles.part}
          data-side="loss"
          data-tone={tone}
          data-crosses={crosses || undefined}
          data-cut={cutLeft ? "left" : undefined}
          style={{ left: `${from}%`, right: `${100 - Math.min(to, zero)}%` }}
        />
      )}
      {to > zero && (
        <span
          className={styles.part}
          data-side="profit"
          data-crosses={crosses || undefined}
          data-cut={cutRight ? "right" : undefined}
          style={{ left: `${Math.max(from, zero)}%`, right: `${100 - to}%` }}
        />
      )}
      <span className={styles.dot} data-loss={tone === "now" || undefined} data-beyond={beyond ?? undefined} style={{ left: `${base}%` }} />
    </>
  )
}

function Track({ scale, children }: { scale: Scale; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cx(styles.track, styles.wide, "block", !children && "max-md:hidden")} style={{ "--zero": `${placeOf(0, scale)}%` } as CSSProperties}>
      <span className={styles.zero} />
      {children}
    </span>
  )
}

function Figure({ label, tone, children }: { label: string; tone: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col justify-center md:items-end">
      <span className="text-xs leading-4 text-ink-2 md:sr-only">{label} </span>
      <span className={cx("max-w-full text-[15px] leading-5 tabular-nums md:text-right", tone)}>{children}</span>
    </span>
  )
}

/** Very large amounts are set smaller, and may break only after a comma: never at the minus sign. */
function Profit({ scenario, currency }: { scenario: ScenarioResult; currency: string }) {
  const text = sidedText(formatMoney(scenario.netProfit, currency), scenario.status)
  const breaks = text.length > 14
  return (
    <span className={cx(text.length > 12 ? "text-xs" : text.length > 9 && "text-[13px]", !breaks && "whitespace-nowrap")}>
      <FadeOnChange>{breaks ? text.replace("-", "-\u2060").replaceAll(",", ",\u200B") : text}</FadeOnChange>
    </span>
  )
}

function ProductRow({ product, scale, today }: { product: SavedProduct; scale: Scale; today: string }) {
  const { analysis, result } = product
  const data = result.kind === "ok" ? result.data : null
  const standing = data && standingOf(data)
  const oddity = data && oddityOf(data)
  const verdict = data
    ? verdictOf(data)
    : { loading: "Calculating", invalid: "Inputs need fixing", unreachable: "No answer from the engine yet", ok: "" }[result.kind]
  const attention = standing === "loses_now" ? "text-loss" : standing === "loses_worst" || standing === "loses_best" || result.kind === "invalid" ? "text-warn" : "text-ink-2"

  return (
    <li className="border-t border-line">
      <Link
        href={hrefOf(product)}
        className={cx("min-h-[76px] px-4 py-3.5 sm:px-6 md:py-0", styles.columns, styles.glass, styles.focus)}
      >
        <span className={cx("flex min-w-0 flex-col justify-center gap-0.5 md:py-3", styles.wide)}>
          <span className="line-clamp-2 text-[15px] font-medium leading-5 text-ink">{analysis.name}</span>
          <span className={cx("text-[13px] leading-[18px]", attention)}>{verdict}</span>
          {oddity && <span className="text-[13px] leading-[18px] text-warn">{oddity}</span>}
          <span className="text-xs leading-4 text-ink-2">
            {analysis.form.sourceCurrency} to {analysis.form.targetCurrency}. {rateDateText(analysis.form.rateOrigin, today)}
          </span>
        </span>
        <Track scale={scale}>{data && <ProfitBand data={data} scale={scale} />}</Track>
        {data ? (
          <>
            <Figure label="Base profit" tone={cx("font-semibold", standing === "loses_now" ? "text-loss" : "text-ink")}>
              <Profit scenario={data.scenarios.base} currency={data.targetCurrency} />
            </Figure>
            {hasWorstCase(data) ? (
              <Figure
                label="Worst case"
                tone={cx("font-semibold", data.scenarios.worst.status !== "LOSS" ? "text-ink" : standing === "loses_now" ? "text-loss" : "text-warn")}
              >
                <Profit scenario={data.scenarios.worst} currency={data.targetCurrency} />
              </Figure>
            ) : (
              <Figure label="Worst case" tone="text-ink-2">
                <span className="text-[13px]">Same as Base</span>
              </Figure>
            )}
            <Figure label="Base margin" tone={standing === "loses_now" ? "text-loss" : "text-ink"}>
              <FadeOnChange>{sidedText(formatPercent(data.scenarios.base.profitMarginPercent), data.scenarios.base.status)}</FadeOnChange>
            </Figure>
            {data.scenarios.best.changedFields.length > 0 && (
              // The band is the only other place that shows it.
              <span className="sr-only">
                Best case {sidedText(formatMoney(data.scenarios.best.netProfit, data.targetCurrency), data.scenarios.best.status)}
              </span>
            )}
          </>
        ) : (
          result.kind === "loading" && <Skeleton className={cx("h-5 w-24 self-center", styles.wide)} />
        )}
      </Link>
    </li>
  )
}

function ColumnNames({ scale }: { scale: Scale }) {
  const zero = placeOf(0, scale)
  return (
    <div aria-hidden="true" className={cx("px-6 text-xs leading-8 text-ink-2", styles.columns, styles.names)}>
      <span>Product</span>
      <span className="relative block h-8">
        <span className="absolute" style={{ right: `calc(${100 - zero}% + 12px)` }}>
          Loss
        </span>
        <span className="absolute" style={{ left: `calc(${zero}% + 12px)` }}>
          Profit
        </span>
      </span>
      <span className="text-right">Base profit</span>
      <span className="text-right">Worst case</span>
      <span className="text-right">Base margin</span>
    </div>
  )
}

// ---------------------------------------------------------------- engine

/** Only when it explains why figures are missing. */
function EngineMessage({ summary, retry }: { summary: Summary<SavedProduct>; retry: () => void }) {
  const { status, recheck } = useEngineStatus()
  const starting = status === "waking" && summary.waiting > 0
  const { unanswered } = summary
  const down = unanswered > 0
  const checking = status === "checking"
  return (
    <div role="status">
      {(starting || down) && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-4 py-3 text-sm text-ink sm:px-6">
          <span className="flex items-center gap-2.5">
            <Icon.Plug className="text-warn" />
            {down
              ? summary.calculated === 0
                ? "The calculation engine cannot be reached. Trying again automatically."
                : `${unanswered} ${unanswered === 1 ? "product" : "products"} could not be calculated yet. Trying again automatically.`
              : "The calculation engine is starting. This can take up to a minute."}
          </span>
          {down && (
            <Button
              className={styles.focus}
              onClick={() => {
                recheck()
                retry()
              }}
            >
              {checking ? "Checking" : "Check again"}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- the sheet

function Products({ analyses }: { analyses: readonly SavedAnalysis[] }) {
  const items = useMemo(() => analyses.map(({ id, form }) => ({ key: id, form })), [analyses])
  const { results, retry } = useLiveResults(items)
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [filter, setFilter] = useState<Filter | null>(null)
  const [all, setAll] = useState(false)
  // Bands are drawn once: not again when a filter brings a row back.
  const [drawn, setDrawn] = useState(false)
  const today = localToday()

  const products = byAttention(analyses.map((analysis) => ({ key: analysis.id, analysis, result: results[analysis.id] })))
  const summary = summarise(products)
  // From all products, so a filter never changes a band.
  const scale = scaleOf(products)
  const arrows = products.some(({ result }) => result.kind === "ok" && bandOf(result.data, scale).beyond)
  const open = summary.waiting + summary.unanswered
  const ready = open === 0
  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => setDrawn(true), DRAWN_MS)
    return () => window.clearTimeout(timer)
  }, [ready])

  const pick = (next: Filter) => {
    setFilter(filter === next ? null : next)
    setAll(false)
    setDrawn(true)
  }
  const shown = filter ? products.filter((product) => matches(product, filter)) : products
  const rows = all || shown.length <= MOST_ROWS ? shown : shown.slice(0, FIRST_ROWS)
  const starting = summary.calculated === 0 && summary.waiting > 0
  const count = (value: number) => (summary.calculated === 0 ? null : value)
  const soFar = open > 0 && summary.calculated > 0
  const gaps = gapsIn(summary)

  return (
    <section aria-labelledby="products-title" className={cx(styles.sheet, styles.appear)}>
      <EngineMessage summary={summary} retry={retry} />
      {starting ? (
        <SummarySkeleton />
      ) : (
        <div className={cx("grid grid-cols-2 sm:grid-cols-[1fr_1fr_1.4fr] [&>button+button]:border-l [&>button]:border-line", styles.appear)}>
          <CountSummary filter="loses_now" count={count(summary.losesNow)} soFar={soFar} active={filter === "loses_now"} onPick={pick} />
          <CountSummary filter="loses_worst" count={count(summary.losesWorst)} soFar={soFar} active={filter === "loses_worst"} onPick={pick} />
          <LowestMargin product={summary.lowest} soFar={soFar} />
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-t border-line px-4 pb-3 pt-5 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="products-title" ref={title} tabIndex={-1} className="text-base font-semibold leading-6 outline-none">
            Your products
          </h2>
          <p className="text-[13px] leading-[18px] text-ink-2">
            Quick estimate per unit. Each band runs from the lowest to the highest margin. The dot is Base{arrows ? ", or an arrow when it is beyond the scale." : "."}
          </p>
          {gaps.length > 0 && <p className="text-[13px] leading-[18px] text-ink-2">{gaps.join(" ")}</p>}
        </div>
        {filter && (
          <Button
            className={styles.focus}
            onClick={() => {
              pick(filter)
              title.current?.focus() // this button goes away
            }}
          >
            <Icon.Close className="h-3.5 w-3.5" /> Clear filter
          </Button>
        )}
      </div>

      <ColumnNames scale={scale} />
      <ul ref={list} className={styles.list} data-draw={drawn ? undefined : ""}>
        {rows.map((product) => (
          <ProductRow key={product.key} product={product} scale={scale} today={today} />
        ))}
      </ul>
      {filter && shown.length === 0 && (
        <p className="border-t border-line px-4 py-6 text-sm text-ink-2 sm:px-6">
          {soFar ? "None so far." : "None of the calculated products."}
        </p>
      )}
      {shown.length > rows.length && (
        <div className="border-t border-line p-3 text-center">
          <Button
            variant="ghost"
            className={styles.focus}
            onClick={() => {
              flushSync(() => {
                setAll(true)
                setDrawn(true)
              })
              // This button goes away: carry on at the first product it brought.
              list.current?.children[FIRST_ROWS]?.querySelector("a")?.focus()
            }}
          >
            Show all {shown.length}
          </Button>
        </div>
      )}
    </section>
  )
}

function SummarySkeleton() {
  return (
    <div aria-hidden="true" className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1.4fr]">
      {["", "", "col-span-2 sm:col-span-1"].map((span, index) => (
        <div key={index} className={cx("flex flex-col gap-2 px-4 py-4 sm:px-6", span)}>
          <Skeleton className="h-7 w-12" />
          <Skeleton className="h-5 w-32 max-w-full" />
        </div>
      ))}
    </div>
  )
}

function Empty() {
  return (
    <section className={cx(styles.sheet, styles.appear, "flex flex-col items-start gap-6 px-6 py-12 sm:px-10 sm:py-16")}>
      <h2 className="max-w-[24ch] text-2xl font-semibold leading-8 tracking-[-0.02em]">
        See which products lose money before you sell them.
      </h2>
      <div className="flex flex-wrap gap-3">
        <Link href="/studio?new=1" className={PRIMARY}>
          Start with your product
        </Link>
        <Link href="/studio" className={SECONDARY}>
          Try the demo
        </Link>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- page

export default function Dashboard() {
  const hydrated = useHydrated()
  const analyses = useSavedAnalyses()
  const empty = hydrated && analyses.length === 0

  return (
    <main className="mx-auto flex w-full max-w-screen-xl flex-col gap-5 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Dashboard</h1>
        <div className="flex flex-wrap gap-2">
          {COST_MODEL_ENABLED && (
            <Link href="/bulk" className={SECONDARY}>
              <Icon.Rows /> Bulk check
            </Link>
          )}
          {/* On the empty page "Start with your product" is the main button. */}
          <Link href="/studio?new=1" className={empty ? SECONDARY : PRIMARY}>
            <Icon.Plus /> New analysis
          </Link>
        </div>
      </header>

      {!hydrated ? (
        <section aria-hidden="true" className={styles.sheet}>
          <SummarySkeleton />
          <div className="h-60 border-t border-line" />
        </section>
      ) : empty ? (
        <Empty />
      ) : (
        <Products analyses={analyses} />
      )}

      {LEGENDS_ENABLED && <LegendsDashboardPanel />}
    </main>
  )
}
