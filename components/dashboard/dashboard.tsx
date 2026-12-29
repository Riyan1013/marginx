"use client"

/**
 * Home page. It answers one question: which of my products need attention?
 *
 * Zero is in the middle of the page. One line runs from the picture of all
 * products down through the list: losses on its left, profits on its right.
 *
 * Every saved analysis is calculated live by the engine as a quick estimate.
 * The page picks, counts and sorts those results and shows when each exchange
 * rate is from; it works out no figures and never adds up money.
 */

import Link from "next/link"
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { LegendsDashboardPanel } from "@/components/legends/dashboard-panel"
import { useEngineStatus } from "@/components/shell/engine-status"
import { Button, FadeOnChange, Icon, cx } from "@/components/studio/ui"
import { type SavedAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import type { EngineResult } from "@/lib/analyses/use-engine-results"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"
import {
  type Scale,
  type StatusFilter,
  type Summary,
  bandOf,
  breakEvenText,
  byAttention,
  evenScale,
  filtered,
  hasWorstCase,
  levelsOf,
  oddityOf,
  pictured,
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
/** In percent of the picture's width: a little more than a dot is wide. */
const DOTS_APART = 2.6

interface SavedProduct {
  key: string
  analysis: SavedAnalysis
  result: EngineResult
}

const hrefOf = ({ key }: SavedProduct) => `/studio?analysis=${encodeURIComponent(key)}`

interface Count {
  filter: StatusFilter
  tone: Tone
  one: string
  many: string
  /** The heading of the filtered list, and the end of "No product ..." when it is empty. */
  heading: string
  none: string
}

const COUNTS: readonly Count[] = [
  { filter: "loses_now", tone: "loss", one: "loses money now", many: "lose money now", heading: "Products losing money now", none: "loses money now" },
  {
    filter: "loses_worst",
    tone: "risk",
    one: "loses money in the worst case",
    many: "lose money in the worst case",
    heading: "Products losing money in the worst case",
    none: "loses money in the worst case",
  },
  {
    filter: "always_profitable",
    tone: "profit",
    one: "is profitable in every case",
    many: "are profitable in every case",
    heading: "Products profitable in every case",
    none: "is profitable in every case",
  },
]

/** One colour and one shape per meaning, on the counts, the picture and the rows. */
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

// ---------------------------------------------------------------- counts

/** A triangle, a diamond or a disc, so red and green are never told apart by colour alone. */
const Shape = ({ tone }: { tone?: Tone }) => <i aria-hidden="true" data-tone={tone} className={styles.shape} />

/** How many products it is true of. Pressed, it filters the list; pressed again, it shows every product. */
function CountButton({ count: { filter, tone, one, many }, products, known, active, onPick }: { count: Count; products: readonly SavedProduct[]; known: boolean; active: boolean; onPick: (filter: StatusFilter) => void }) {
  const total = filtered(products, filter).length
  return (
    <button type="button" aria-pressed={active} disabled={!known} onClick={() => onPick(filter)} data-tone={tone} data-none={total === 0 || undefined} className={cx(styles.count, styles.focus)}>
      <Shape tone={tone} />
      <span className={styles.number}>{known ? <FadeOnChange>{String(total)}</FadeOnChange> : "\u2013"}</span>
      <span>{total === 1 ? one : many}</span>
      <Icon.Close className={styles.undo} />
    </button>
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

// ---------------------------------------------------------------- the picture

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

const baseMargin = ({ base }: StudioAnalysisResponse["scenarios"]) => sidedText(formatPercent(base.profitMarginPercent), base.status)

/** A product's bar with its name at the losing end, or at the winning end when it has no loss. */
function Lane({ product, scale, dimmed }: { product: SavedProduct; scale: Scale; dimmed: boolean }) {
  if (product.result.kind !== "ok") return null
  const { data } = product.result
  const { from, to } = bandOf(data, scale)
  const losing = from < 50
  return (
    <Link href={hrefOf(product)} tabIndex={-1} className={styles.lane} data-dimmed={dimmed || undefined}>
      <span className={styles.plot}>
        <ProfitBand data={data} scale={scale} />
        <span className={styles.name} data-side={losing ? "loss" : "profit"} style={{ "--room": `${losing ? from : 100 - to}%` } as CSSProperties}>
          <span className="truncate">{product.analysis.name}</span>
          <span className={cx("flex-none text-ink-2 tabular-nums", styles.margin)}>{baseMargin(data.scenarios)}</span>
        </span>
      </span>
    </Link>
  )
}

/** Each product's Base margin, stacked where they are close. */
function Dots({ products, scale, dimmed, className }: { products: readonly SavedProduct[]; scale: Scale; dimmed: (product: SavedProduct) => boolean; className?: string }) {
  const answered = products.flatMap((product) => (product.result.kind === "ok" ? [{ product, scenarios: product.result.data.scenarios }] : []))
  if (answered.length === 0) return null
  const places = answered.map(({ scenarios }) => placeOf(scenarios.base.profitMarginPercent, scale))
  const levels = levelsOf(places, DOTS_APART)
  return (
    <span className={cx(styles.dots, className)} style={{ "--levels": Math.max(...levels) + 1 } as CSSProperties}>
      <span className={styles.plot}>
        {answered.map(({ product, scenarios }, index) => (
          <Link
            key={product.key}
            href={hrefOf(product)}
            tabIndex={-1}
            className={styles.dot}
            data-dimmed={dimmed(product) || undefined}
            style={{ left: `${places[index]}%`, "--level": levels[index] } as CSSProperties}
          >
            <Shape tone={toneOf(product)} />
            <span className={styles.tip} data-side={places[index] < 50 ? "loss" : "profit"}>
              {product.analysis.name} <span className="text-ink-2 tabular-nums">{baseMargin(scenarios)}</span>
            </span>
          </Link>
        ))}
      </span>
    </span>
  )
}

/** All products on one scale. The list below says the same in words and figures, so it is hidden from screen readers. */
function Picture({ products, scale, filter, lanes }: { products: readonly SavedProduct[]; scale: Scale; filter: StatusFilter | null; lanes: number }) {
  const { named, dots } = pictured(products)
  const kept = filter && new Set(filtered(products, filter))
  const dimmed = (product: SavedProduct) => kept !== null && !kept.has(product)
  return (
    <div aria-hidden="true" className={styles.picture} style={{ "--lanes": lanes } as CSSProperties}>
      <span className={styles.sides}>
        <span>Loss</span>
        <span>Profit</span>
      </span>
      <span className={styles.lanes}>
        {named.map((product) => (
          <Lane key={product.key} product={product} scale={scale} dimmed={dimmed(product)} />
        ))}
        <Dots products={dots} scale={scale} dimmed={dimmed} />
      </span>
      <Dots products={products} scale={scale} dimmed={dimmed} className={styles.strip} />
    </div>
  )
}

// ---------------------------------------------------------------- products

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
    <span className={styles.case}>
      <span className={styles.caseName}>
        <CaseName of={of} />{" "}
      </span>
      {scenario ? (
        <>
          <span className={cx("max-w-full text-[17px] font-semibold leading-6 tracking-[-0.01em] tabular-nums", tone ?? "text-ink")}>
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

  const breakEven = data && breakEvenText(data)
  const alarming = (tone === "loss" || tone === "risk") && standing !== "profitable" && standing !== "breaks_even"

  return (
    <li className="border-t border-line">
      <Link href={hrefOf(product)} className={cx(styles.row, styles.focus)}>
        <span data-tone={tone} className={styles.product}>
          <span className={styles.status}>
            <StatusIcon />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="line-clamp-2 break-words text-[17px] font-semibold leading-[22px] tracking-[-0.01em] text-ink">{analysis.name}</span>
            <span className="text-pretty text-[13px] leading-[18px] text-ink">
              <span className={alarming ? styles.figure : "text-ink-2"}>
                {verdict}
                {breakEven && "."}
              </span>
              {breakEven && ` ${breakEven}`}
            </span>
            {oddity && <span className="text-[13px] leading-[18px] text-warn">{oddity}</span>}
            <span className="text-xs leading-4 text-ink-2">
              {analysis.form.sourceCurrency} to {analysis.form.targetCurrency}. {rateDateText(analysis.form.rateOrigin, today)}
            </span>
          </span>
        </span>
        {data && (
          <span aria-hidden="true" className={styles.track}>
            <span className={styles.zero} />
            <ProfitBand data={data} scale={scale} />
          </span>
        )}
        {data ? (
          <span className={styles.cases}>
            <Case of="base" scenario={data.scenarios.base} currency={data.targetCurrency} tone={standing === "loses_now" ? "text-loss" : undefined} />
            <Case
              of="worst"
              scenario={hasWorstCase(data) ? data.scenarios.worst : null}
              currency={data.targetCurrency}
              tone={data.scenarios.worst.status !== "LOSS" ? undefined : standing === "loses_now" ? "text-loss" : "text-warn"}
            />
            {data.scenarios.best.changedFields.length > 0 && (
              // The picture is the only other place that shows it.
              <span className="sr-only">
                Best case {sidedText(formatMoney(data.scenarios.best.netProfit, data.targetCurrency), data.scenarios.best.status)}
              </span>
            )}
          </span>
        ) : (
          result.kind === "loading" && (
            <span className={styles.cases}>
              <span className={cx("h-6 w-20 self-center justify-self-end", styles.waiting)} />
            </span>
          )
        )}
      </Link>
    </li>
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

// ---------------------------------------------------------------- picture and list

function Products({ analyses }: { analyses: readonly SavedAnalysis[] }) {
  const items = useMemo(() => analyses.map(({ id, form }) => ({ key: id, form })), [analyses])
  const { results, retry } = useLiveResults(items)
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [filter, setFilter] = useState<StatusFilter | null>(null)
  const [all, setAll] = useState(false)
  // Bands are drawn once: not again when a filter brings a row back.
  const [drawn, setDrawn] = useState(false)
  const today = localToday()

  const products = byAttention(analyses.map((analysis) => ({ key: analysis.id, analysis, result: results[analysis.id] })))
  const summary = summarise(products)
  // From all products, so a filter never moves anything in the picture.
  const scale = evenScale(scaleOf(products))
  const arrows = products.some(({ result }) => result.kind === "ok" && bandOf(result.data, scale).beyond)
  const open = summary.waiting + summary.unanswered
  const ready = open === 0
  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => setDrawn(true), DRAWN_MS)
    return () => window.clearTimeout(timer)
  }, [ready])

  const pick = (next: StatusFilter) => {
    setFilter(filter === next ? null : next)
    setAll(false)
    setDrawn(true)
  }
  const chosen = COUNTS.find((count) => count.filter === filter)
  const shown = filter ? filtered(products, filter) : products
  const rows = all || shown.length <= MOST_ROWS ? shown : shown.slice(0, FIRST_ROWS)
  const soFar = open > 0 && summary.calculated > 0
  const gaps = gapsIn(summary)
  const known = summary.calculated > 0

  return (
    <div className={styles.fit}>
      <EngineMessage summary={summary} retry={retry} />
      <section aria-labelledby="products-title" data-draw={drawn ? undefined : ""} className={cx(styles.sheet, styles.appear)}>
        <div role="group" aria-label="Filter products" className={styles.counts}>
          {COUNTS.map((count) => (
            <CountButton key={count.filter} count={count} products={products} known={known} active={filter === count.filter} onPick={pick} />
          ))}
        </div>

        <div className={styles.lined}>
          {(known || summary.waiting > 0) && <Picture products={products} scale={scale} filter={filter} lanes={Math.min(ready ? summary.calculated : products.length, FIRST_ROWS)} />}

          <div className={styles.names}>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <h2 id="products-title" ref={title} tabIndex={-1} className="text-base font-semibold leading-6 tracking-[-0.01em] outline-none">
                {chosen ? chosen.heading : "Your products"}
              </h2>
              {filter && (
                <Button
                  className={cx("flex-none", styles.focus)}
                  onClick={() => {
                    pick(filter)
                    title.current?.focus() // this button goes away
                  }}
                >
                  Clear filter
                </Button>
              )}
            </div>
            <p role="status" className="sr-only">
              {filter && `Showing ${shown.length} of ${products.length} products.`}
            </p>
            <div aria-hidden="true" className={styles.caseNames}>
              {(["base", "worst"] as const).map((of) => (
                <span key={of}>
                  <CaseName of={of} />
                </span>
              ))}
            </div>
          </div>

          <ul ref={list} key={filter ?? "all"} className={styles.appear}>
            {rows.map((product) => (
              <ProductRow key={product.key} product={product} scale={scale} today={today} />
            ))}
          </ul>
          {chosen && shown.length === 0 && (
            <div className={cx("border-t border-line", styles.row, styles.appear)}>
              <p className={cx("text-[15px] leading-[22px] text-ink", styles.product)}>
                <span className={styles.status}>{chosen.tone === "profit" ? <Icon.Minus /> : <Icon.Check />}</span>
                <span>
                  {/* Those with inputs to fix are not spoken for. */}
                  {summary.invalid > 0 ? "None of the calculated products" : "No product"} {chosen.none}
                  {soFar && ", so far"}.
                </span>
              </p>
            </div>
          )}
        </div>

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
        <p className="border-t border-line px-4 py-3 text-xs leading-[18px] text-ink-2 sm:px-6">
          {["Profit per unit and margin, as a quick estimate.", ...(arrows ? ["An arrow means Base is beyond the scale."] : []), ...gaps].join(" ")}
        </p>
      </section>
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
            <div className={cx("h-[30rem]", styles.sheet)} />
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
