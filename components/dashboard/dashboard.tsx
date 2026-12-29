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
import { Button, FadeOnChange, Icon, cx } from "@/components/studio/ui"
import { type SavedAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import type { EngineResult } from "@/lib/analyses/use-engine-results"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"
import {
  type Filter,
  type Scale,
  type StatusFilter,
  type Summary,
  bandOf,
  byAttention,
  filtered,
  hasWorstCase,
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

const COUNTS: readonly { filter: StatusFilter; label: string; tone: Tone }[] = [
  { filter: "loses_now", label: "Lose money now", tone: "loss" },
  { filter: "loses_worst", label: "Lose money in worst case", tone: "risk" },
  { filter: "always_profitable", label: "Profitable in every case", tone: "profit" },
]

/** What the list says about itself: its heading, and the end of "No product ..." when nothing matches. */
const FILTERED: Record<Filter, { heading: string; none: string }> = {
  loses_now: { heading: "Products losing money now", none: "loses money now" },
  loses_worst: { heading: "Products losing money in the worst case", none: "loses money in the worst case" },
  always_profitable: { heading: "Products profitable in every case", none: "is profitable in every case" },
  lowest_margin: { heading: "Product with the lowest Base margin", none: "has a margin yet" },
}

/** One colour per meaning, on the cards, the bands and the rows. */
type Tone = "loss" | "risk" | "profit"

function toneOf({ result }: { result: EngineResult }): Tone | undefined {
  if (result.kind !== "ok") return undefined
  const standing = standingOf(result.data)
  if (standing === "loses_now") return "loss"
  if (standing === "loses_worst" || standing === "loses_best") return "risk"
  return standing === "profitable" ? "profit" : undefined
}

const LINK = "inline-flex items-center gap-2 rounded-input px-3.5 py-2 text-sm font-medium"
const PRIMARY = cx(LINK, "text-canvas", styles.primary, styles.focus)
const SECONDARY = cx(LINK, "border border-line bg-raised text-ink hover:border-line-strong", styles.focus)

// ---------------------------------------------------------------- summaries

const CARD = cx("flex min-w-0 flex-col items-start gap-1 p-4 text-left sm:p-5", styles.card, styles.focus)
const COUNT = "text-[34px] font-semibold leading-10 tracking-[-0.035em] tabular-nums sm:text-[42px] sm:leading-[48px]"
const LABEL = "text-sm leading-5 text-ink"

/** A summary that filters the list. Pressed again, it shows every product. */
function FilterCard({ active, tone, known = true, onPick, children }: { active: boolean; tone?: Tone; known?: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} disabled={!known} onClick={onPick} data-tone={tone} className={cx(CARD, "cursor-pointer disabled:cursor-default")}>
      {children}
      <Icon.Close className={styles.undo} />
    </button>
  )
}

/** One mark per product, in the order of the list, lit when the count includes it. */
function Tally({ products, counted }: { products: readonly SavedProduct[]; counted: ReadonlySet<SavedProduct> }) {
  return (
    <span aria-hidden="true" className={styles.tally} data-dense={products.length > 24 || undefined}>
      {products.map((product) => (
        <i key={product.key} data-tone={counted.has(product) ? toneOf(product) : undefined} />
      ))}
    </span>
  )
}

function CountCard({
  filter,
  label,
  tone,
  products,
  known,
  soFar,
  active,
  onPick,
}: {
  filter: StatusFilter
  label: string
  tone: Tone
  products: readonly SavedProduct[]
  /** False when nothing could be calculated. */
  known: boolean
  soFar: boolean
  active: boolean
  onPick: (filter: Filter) => void
}) {
  const counted = new Set(filtered(products, filter))
  return (
    <FilterCard active={active} tone={counted.size > 0 ? tone : undefined} known={known} onPick={() => onPick(filter)}>
      <span className={cx(COUNT, styles.figure)}>{known ? <FadeOnChange>{String(counted.size)}</FadeOnChange> : "–"}</span>
      <span className={LABEL}>
        {label}
        {soFar && <span className="text-ink-2">, so far</span>}
      </span>
      <Tally products={products} counted={counted} />
    </FilterCard>
  )
}

/** The lowest Base margin, and where every other product's Base margin is. */
function LowestCard({
  products,
  scale,
  soFar,
  active,
  onPick,
}: {
  products: readonly SavedProduct[]
  scale: Scale
  soFar: boolean
  active: boolean
  onPick: (filter: Filter) => void
}) {
  const lowest = filtered(products, "lowest_margin").at(0)
  if (lowest?.result.kind !== "ok") {
    return (
      <div className={CARD}>
        <span className={cx(COUNT, "text-ink-2")}>–</span>
        <span className={LABEL}>Lowest margin in Base</span>
      </div>
    )
  }
  const { base } = lowest.result.data.scenarios
  const tone = base.status === "LOSS" ? "loss" : undefined
  const margin = sidedText(formatPercent(base.profitMarginPercent), base.status)
  return (
    <FilterCard active={active} tone={tone} onPick={() => onPick("lowest_margin")}>
      <span className={cx(COUNT, styles.lowest, margin.length > 6 && styles.long, tone ? styles.figure : "text-ink")}>
        <FadeOnChange>{margin}</FadeOnChange>
      </span>
      <span className={cx(LABEL, "line-clamp-3 break-words")}>
        Lowest margin in Base{soFar && <span className="text-ink-2">, so far</span>}
        <span className="text-ink-2">: {lowest.analysis.name}</span>
      </span>
      <span aria-hidden="true" className={styles.margins} style={{ "--zero": `${placeOf(0, scale)}%` } as CSSProperties}>
        <span>
          {products.map(
            (product) =>
              product.result.kind === "ok" && (
                <i
                  key={product.key}
                  data-tone={toneOf(product)}
                  data-lowest={product === lowest || undefined}
                  style={{ left: `${placeOf(product.result.data.scenarios.base.profitMarginPercent, scale)}%` }}
                />
              ),
          )}
        </span>
      </span>
    </FilterCard>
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

/** Lowest to highest margin on one scale for all products, with the marks of Base and Worst case. The row says the same in words and figures. */
function ProfitBand({ data, scale }: { data: StudioAnalysisResponse; scale: Scale }) {
  const { from, to, base, cutLeft, cutRight, beyond } = bandOf(data, scale)
  const zero = placeOf(0, scale)
  const crosses = from < zero && to > zero
  const tone: Tone = standingOf(data) === "loses_now" ? "loss" : "risk"
  const worst = data.scenarios.worst.profitMarginPercent
  const worstOnTrack = hasWorstCase(data) && worst >= scale.from && worst <= scale.to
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
      {worstOnTrack && <span className={cx(styles.mark, styles.worst)} style={{ left: `${placeOf(worst, scale)}%` }} />}
      <span className={cx(styles.mark, styles.base)} data-beyond={beyond ?? undefined} style={{ left: `${base}%` }} />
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

/** The names of the two cases, with the marks they have on the bands. */
function CaseName({ of }: { of: "base" | "worst" }) {
  return (
    <>
      <i aria-hidden="true" className={cx(styles.key, of === "base" ? styles.base : styles.worst)} />
      {of === "base" ? "Base" : "Worst case"}
    </>
  )
}

/** One case: what is left per unit, and the margin under it. */
function Case({ of, scenario, currency, tone }: { of: "base" | "worst"; scenario: ScenarioResult | null; currency: string; tone?: string }) {
  return (
    <span className="flex min-w-0 flex-wrap content-start items-baseline gap-x-2 gap-y-0.5 md:flex-col md:flex-nowrap md:items-end md:justify-center">
      <span className="flex w-full items-center gap-2 pb-0.5 text-xs leading-4 text-ink-2 md:sr-only">
        <CaseName of={of} />{" "}
      </span>
      {scenario ? (
        <>
          <span className={cx("max-w-full text-[17px] font-semibold leading-6 tracking-[-0.01em] tabular-nums md:text-right", tone ?? "text-ink")}>
            <Profit scenario={scenario} currency={currency} />
          </span>
          <span className={cx("text-[13px] leading-[18px] tabular-nums", tone ?? "text-ink-2")}>
            <span className="sr-only"> margin </span>
            <FadeOnChange>{sidedText(formatPercent(scenario.profitMarginPercent), scenario.status)}</FadeOnChange>
          </span>
        </>
      ) : (
        <span className="text-[13px] leading-6 text-ink-2">Same as Base</span>
      )}
    </span>
  )
}

/** Very large amounts are set smaller, and may break only after a comma: never at the minus sign. */
function Profit({ scenario, currency }: { scenario: ScenarioResult; currency: string }) {
  const text = sidedText(formatMoney(scenario.netProfit, currency), scenario.status)
  const breaks = text.length > 14
  return (
    <span className={cx(text.length > 12 ? "text-xs" : text.length > 10 && "text-[14px]", !breaks && "whitespace-nowrap")}>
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
  const tone = result.kind === "invalid" || (oddity && standing !== "loses_now") ? "risk" : toneOf(product)
  const StatusIcon = tone === "loss" ? Icon.ArrowDown : tone === "risk" ? Icon.Warning : tone === "profit" ? Icon.Check : Icon.Minus

  return (
    <li className="border-t border-line">
      <Link
        href={hrefOf(product)}
        className={cx("min-h-[92px] px-4 py-4 sm:px-6 md:py-0", styles.columns, styles.row, styles.focus)}
      >
        <span data-tone={tone} className={cx("flex min-w-0 items-center gap-3.5 md:py-4", styles.wide)}>
          <span className={styles.status}>
            <StatusIcon />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="line-clamp-2 break-words text-base font-semibold leading-[22px] tracking-[-0.01em] text-ink">{analysis.name}</span>
            <span className={cx("text-[13px] leading-[18px]", (tone === "loss" || tone === "risk") && standing !== "profitable" && standing !== "breaks_even" ? styles.figure : "text-ink-2")}>{verdict}</span>
            {oddity && <span className="text-[13px] leading-[18px] text-warn">{oddity}</span>}
            <span className="text-xs leading-4 text-ink-2">
              {analysis.form.sourceCurrency} to {analysis.form.targetCurrency}. {rateDateText(analysis.form.rateOrigin, today)}
            </span>
          </span>
        </span>
        <Track scale={scale}>{data && <ProfitBand data={data} scale={scale} />}</Track>
        {data ? (
          <>
            <Case of="base" scenario={data.scenarios.base} currency={data.targetCurrency} tone={standing === "loses_now" ? "text-loss" : undefined} />
            <Case
              of="worst"
              scenario={hasWorstCase(data) ? data.scenarios.worst : null}
              currency={data.targetCurrency}
              tone={data.scenarios.worst.status !== "LOSS" ? undefined : standing === "loses_now" ? "text-loss" : "text-warn"}
            />
            {data.scenarios.best.changedFields.length > 0 && (
              // The band is the only other place that shows it.
              <span className="sr-only">
                Best case {sidedText(formatMoney(data.scenarios.best.netProfit, data.targetCurrency), data.scenarios.best.status)}
              </span>
            )}
          </>
        ) : (
          result.kind === "loading" && <span className={cx("h-6 w-20 self-center md:justify-self-end", styles.waiting)} />
        )}
      </Link>
    </li>
  )
}

function ColumnNames({ scale }: { scale: Scale }) {
  const zero = placeOf(0, scale)
  return (
    <div aria-hidden="true" className={cx("border-t border-line px-6 text-xs leading-9 text-ink-2", styles.columns, styles.names)}>
      <span>Product</span>
      <span className="relative block h-9">
        <span className="absolute" style={{ right: `calc(${100 - zero}% + 12px)` }}>
          Loss
        </span>
        <span className="absolute" style={{ left: `calc(${zero}% + 12px)` }}>
          Profit
        </span>
      </span>
      {(["base", "worst"] as const).map((of) => (
        <span key={of} className="flex items-center justify-end gap-2">
          <CaseName of={of} />
        </span>
      ))}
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
        <div className={cx("mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 text-sm text-ink sm:px-6", styles.sheet)}>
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

// ---------------------------------------------------------------- cards and list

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
  const shown = filter ? filtered(products, filter) : products
  const lit = filter === "lowest_margin" ? shown.map(toneOf).find((tone) => tone === "loss") : shown.length > 0 ? COUNTS.find((card) => card.filter === filter)?.tone : undefined
  const rows = all || shown.length <= MOST_ROWS ? shown : shown.slice(0, FIRST_ROWS)
  const starting = summary.calculated === 0 && summary.waiting > 0
  const soFar = open > 0 && summary.calculated > 0
  const gaps = gapsIn(summary)

  return (
    <div className={styles.fit}>
      <EngineMessage summary={summary} retry={retry} />
      {starting ? (
        <CardsSkeleton />
      ) : (
        <section aria-label="Overview" className={cx(styles.cards, styles.appear)}>
          {COUNTS.map((card) => (
            <CountCard key={card.filter} {...card} products={products} known={summary.calculated > 0} soFar={soFar} active={filter === card.filter} onPick={pick} />
          ))}
          <LowestCard products={products} scale={scale} soFar={soFar} active={filter === "lowest_margin"} onPick={pick} />
        </section>
      )}

      <section aria-labelledby="products-title" data-lit={filter ? (lit ?? "") : undefined} className={cx("mt-5", styles.sheet, styles.appear)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 py-5 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="products-title" ref={title} tabIndex={-1} className="text-lg font-semibold leading-6 tracking-[-0.015em] outline-none">
              {filter ? FILTERED[filter].heading : "Your products"}
            </h2>
            <p role="status" className="sr-only">
              {filter && `Showing ${shown.length} of ${products.length} products.`}
            </p>
            <p className="text-[13px] leading-[18px] text-ink-2">
              Profit per unit and margin, as a quick estimate.{arrows && " An arrow means Base is beyond the scale."}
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
        <ul ref={list} key={filter ?? "all"} className={cx(styles.list, styles.appear)} data-draw={drawn ? undefined : ""}>
          {rows.map((product) => (
            <ProductRow key={product.key} product={product} scale={scale} today={today} />
          ))}
        </ul>
        {filter && shown.length === 0 && (
          <p className={cx("flex min-h-[92px] items-center gap-3.5 border-t border-line px-4 py-4 text-[15px] text-ink sm:px-6", styles.appear)}>
            <span className={styles.status}>{filter === "loses_now" || filter === "loses_worst" ? <Icon.Check /> : <Icon.Minus />}</span>
            {/* Those with inputs to fix are not spoken for. */}
            {summary.invalid > 0 ? "None of the calculated products" : "No product"} {FILTERED[filter].none}
            {soFar && ", so far"}.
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
    </div>
  )
}

function CardsSkeleton() {
  return (
    <div aria-hidden="true" className={styles.cards}>
      {[...COUNTS.map(({ filter }) => filter), "lowest"].map((name) => (
        <div key={name} className={CARD}>
          <span className={cx("my-1 h-8 w-14 sm:h-10", styles.waiting)} />
          <span className={cx("h-5 w-32 max-w-full", styles.waiting)} />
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
    <div className={styles.page}>
      <main className="mx-auto flex w-full max-w-screen-xl flex-col gap-5 p-4 sm:p-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.03em]">Dashboard</h1>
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
          <div aria-hidden="true" className={styles.fit}>
            <CardsSkeleton />
            <div className={cx("mt-5 h-80", styles.sheet)} />
          </div>
        ) : empty ? (
          <Empty />
        ) : (
          <Products analyses={analyses} />
        )}

        {LEGENDS_ENABLED && <LegendsDashboardPanel />}
      </main>
    </div>
  )
}
