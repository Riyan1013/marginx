"use client"

/**
 * Home page. Shows only real things:
 * - KPIs from the user's saved analyses, each a quick estimate recalculated live by the engine
 *   (counts, and one plain average of engine-reported margins; no other maths);
 * - a featured analysis (the latest saved one, else the labelled demo) with
 *   its engine results and its engine-calculated profit-vs-exchange-rate curve;
 * - shortcuts into the Studio, with live hints from the same engine data;
 * - the engine's and the AI Analyst's actual status.
 * No illustrative or hardcoded figures. Before anything is saved, KPIs show
 * empty states and the featured analysis is the demo, marked "Demo".
 */

import Link from "next/link"
import type { ReactNode } from "react"
import { savedCaption } from "@/components/analyses/analysis-list"
import { NewAnalysisLink } from "@/components/analyses/saved-analyses"
import { ENGINE_STATUS_DOT, ENGINE_STATUS_TEXT, useEngineStatus } from "@/components/shell/engine-status"
import { SCENARIO_META } from "@/components/studio/scenario-meta"
import { LegendsDashboardPanel } from "@/components/legends/dashboard-panel"
import { FxCurveChart, useSensitivity } from "@/components/studio/sensitivity-panel"
import { Card, Icon, SectionLabel, Skeleton, STATUS_TEXT, cx } from "@/components/studio/ui"
import { type AnalystStatus, useAnalystStatus } from "@/lib/analyst/api"
import { type SavedAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import type { EngineResult } from "@/lib/analyses/use-engine-results"
import { rateDateText, standingOf, verdictOf } from "@/lib/dashboard/products"
import { useLiveResults } from "@/lib/dashboard/use-live-results"
import { LEGENDS_ENABLED } from "@/lib/legends/config"
import { DEMO_FORM } from "@/lib/studio/demo"
import { type StudioForm, buildRequest } from "@/lib/studio/form"
import { formatMoney, formatPercent, formatRate } from "@/lib/studio/format"
import { adverseDirection, rateUnit } from "@/lib/studio/quote"
import { localToday } from "@/lib/studio/rates"
import type { ScenarioKey, StudioAnalysisResponse, StudioSensitivityResponse } from "@/types/studio"

const RECENT_LIMIT = 4
const SCENARIOS: readonly ScenarioKey[] = ["best", "base", "worst"]

interface Featured {
  key: string
  name: string
  form: StudioForm
  href: string
  isDemo: boolean
  caption: string
}

function featuredFrom(analyses: readonly SavedAnalysis[]): Featured {
  const latest = analyses[0]
  if (latest) {
    return {
      key: latest.id,
      name: latest.name,
      form: latest.form,
      href: `/studio?analysis=${encodeURIComponent(latest.id)}`,
      isDemo: false,
      caption: savedCaption(latest.savedAt),
    }
  }
  return { key: "demo", name: DEMO_FORM.productName, form: DEMO_FORM, href: "/studio", isDemo: true, caption: "Example analysis" }
}

// ---------------------------------------------------------------- small pieces

const LINK_PRIMARY =
  "inline-flex items-center gap-2 rounded-input bg-accent px-3 py-2 text-[13px] font-medium text-canvas hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
const LINK_SECONDARY =
  "inline-flex items-center gap-2 rounded-input border border-line bg-raised px-3 py-2 text-[13px] font-medium text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"

function Corridor({ source, target }: { source: string; target: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-[0.04em] text-ink-2">
      {source}
      <Icon.ArrowRight className="h-3 w-3 text-ink-3" />
      {target}
    </span>
  )
}

function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
        tone === "accent" ? "border-accent/30 bg-accent-tint text-accent" : "border-line bg-raised text-ink-2",
      )}
    >
      {children}
    </span>
  )
}

function Dot({ className }: { className: string }) {
  return <span className={cx("h-2 w-2 shrink-0 rounded-full", className)} aria-hidden="true" />
}

/** Base and worst case together, so a loss in the worst case is never behind a "Profitable". */
function Verdict({ data }: { data: StudioAnalysisResponse }) {
  const standing = standingOf(data)
  return (
    <span className={cx("text-[12px] leading-4", standing === "loses_now" ? "text-loss" : standing === "loses_worst" ? "text-warn" : "text-ink-2")}>
      {verdictOf(data)}
    </span>
  )
}

// ---------------------------------------------------------------- header

function Header() {
  return (
    <header className="card-highlight relative overflow-hidden rounded-card border border-line bg-surface px-6 py-7 sm:px-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_120%_at_100%_0%,rgb(91_141_239/0.14),transparent_60%)]"
      />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 max-w-2xl flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">Financial intelligence</span>
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">MarginX Dashboard</h1>
          <p className="text-sm leading-6 text-ink-2">
            What one unit really earns when you sell across borders: costs converted at your exchange rate, Best, Base
            and Worst cases, and how far the rate can move. Every figure is calculated by the engine.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/studio" className={LINK_SECONDARY}>
            <Icon.Chart /> Open demo
          </Link>
          <NewAnalysisLink />
        </div>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------- KPIs

interface KpiProps {
  label: string
  icon: ReactNode
  loading?: boolean
  value?: ReactNode
  detail: ReactNode
  valueClass?: string
}

function Kpi({ label, icon, loading, value, detail, valueClass }: KpiProps) {
  return (
    <Card className="flex min-h-[132px] flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>{label}</SectionLabel>
        <span className="flex h-7 w-7 items-center justify-center rounded-input bg-raised text-ink-3">{icon}</span>
      </div>
      {loading ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-4 w-36" />
        </div>
      ) : (
        <>
          <div
            className={cx(
              "font-mono text-[28px] font-semibold leading-none tabular-nums tracking-[-0.02em]",
              valueClass ?? "text-ink",
            )}
          >
            {value ?? <span className="text-ink-3">—</span>}
          </div>
          <p className="mt-auto text-[12px] leading-4 text-ink-3">{detail}</p>
        </>
      )}
    </Card>
  )
}

function Kpis({
  hydrated,
  analyses,
  results,
}: {
  hydrated: boolean
  analyses: readonly SavedAnalysis[]
  results: Record<string, EngineResult>
}) {
  const saved = analyses.map((analysis) => results[analysis.id] ?? { kind: "loading" as const })
  const ok = saved.flatMap((result) => (result.kind === "ok" ? [result.data] : []))
  const waiting = saved.filter((result) => result.kind === "loading").length
  const loading = !hydrated || (waiting > 0 && ok.length === 0)
  const unreachable = saved.some((result) => result.kind === "unreachable")
  const needFix = saved.filter((result) => result.kind === "invalid").length
  const empty = hydrated && analyses.length === 0

  const why = empty
    ? "Save an analysis in the Studio to see this"
    : unreachable && ok.length === 0
      ? "Engine unreachable"
      : "No analysis could be calculated"

  // Counts and one plain average of engine-reported margins: the only arithmetic on this page.
  const margins = ok.map((data) => data.scenarios.base.profitMarginPercent)
  const average = margins.length > 0 ? margins.reduce((sum, value) => sum + value, 0) / margins.length : null
  const profitable = ok.filter((data) => data.scenarios.base.status === "PROFITABLE").length
  const latest = analyses[0] ? results[analyses[0].id] : undefined
  const latestData = latest?.kind === "ok" ? latest.data : null

  return (
    <section aria-label="Financial overview" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        label="Saved analyses"
        icon={<Icon.Bookmark className="h-4 w-4" />}
        loading={!hydrated}
        value={analyses.length}
        detail={
          empty
            ? "Saved on this device. Nothing saved yet."
            : needFix > 0
              ? `Saved on this device · ${needFix} need attention`
              : "Saved on this device, recalculated live"
        }
      />
      <Kpi
        label="Average Base margin"
        icon={<Icon.Chart className="h-4 w-4" />}
        loading={loading && !empty}
        value={average !== null ? formatPercent(average) : undefined}
        detail={
          average !== null
            ? `Quick estimate, simple average across ${margins.length} of ${analyses.length}`
            : why
        }
      />
      <Kpi
        label="Profitable analyses"
        icon={<Icon.Check className="h-4 w-4" />}
        loading={loading && !empty}
        value={
          ok.length > 0 ? (
            <>
              {profitable}
              <span className="ml-1.5 font-sans text-base font-medium tracking-normal text-ink-3">of {ok.length}</span>
            </>
          ) : undefined
        }
        valueClass={ok.length > 0 && profitable === ok.length ? "text-profit" : undefined}
        detail={ok.length > 0 ? `In Base. In the worst case: ${ok.filter((data) => data.scenarios.worst.status === "PROFITABLE").length}` : why}
      />
      <Kpi
        label="Latest analysis profit"
        icon={<Icon.Sparkle className="h-4 w-4" />}
        loading={!hydrated || (!empty && (!latest || latest.kind === "loading"))}
        value={latestData ? formatMoney(latestData.scenarios.base.netProfit, latestData.targetCurrency) : undefined}
        valueClass={latestData ? STATUS_TEXT[latestData.scenarios.base.status] : undefined}
        detail={
          latestData && analyses[0]
            ? `Quick estimate per unit. ${verdictOf(latestData)}.`
            : latest?.kind === "invalid"
              ? "Latest analysis needs attention"
              : why
        }
      />
    </section>
  )
}

// ---------------------------------------------------------------- featured analysis

function ResultProblem({ result, href }: { result: EngineResult; href: string }) {
  if (result.kind === "invalid") {
    return (
      <p className="flex items-center gap-2 text-[13px] text-warn">
        <Icon.Warning className="h-4 w-4" /> The inputs need attention.{" "}
        <Link href={href} className="underline">
          Open to fix
        </Link>
      </p>
    )
  }
  return (
    <p className="flex items-center gap-2 text-[13px] text-ink-2">
      <Icon.Plug className="h-4 w-4 text-ink-3" /> The calculation engine is unreachable, so no figures are shown.
    </p>
  )
}

function FeaturedFigures({ data }: { data: StudioAnalysisResponse }) {
  const base = data.scenarios.base
  const fx = base.breakEven.exchangeRate
  const target = data.targetCurrency
  const unit = rateUnit(data.exchangeRateQuote, data.sourceCurrency, target)
  // The cushion is measured the way the rate moves against the seller.
  const [adverse, recovery] = adverseDirection(data.exchangeRateQuote) === "down" ? ["falls", "rises"] : ["rises", "falls"]
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Quick estimate per unit · Base</span>
          <span
            className={cx(
              "font-mono text-[40px] font-semibold leading-none tabular-nums tracking-[-0.03em]",
              STATUS_TEXT[base.status],
            )}
          >
            {formatMoney(base.netProfit, target)}
          </span>
        </div>
        <div className="flex flex-col gap-1 pb-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Profit margin</span>
          <span className="font-mono text-2xl font-semibold leading-none tabular-nums text-ink">
            {formatPercent(base.profitMarginPercent)}
          </span>
        </div>
        <div className="pb-1">
          <Verdict data={data} />
        </div>
      </div>

      <dl className="grid grid-cols-3 overflow-hidden rounded-input border border-line">
        {SCENARIOS.map((key) => {
          const scenario = data.scenarios[key]
          return (
            <div
              key={key}
              className="relative flex flex-col gap-1 border-line bg-raised/50 px-3 py-3 [&:not(:first-child)]:border-l"
            >
              <span className={cx("absolute inset-x-0 top-0 h-0.5", SCENARIO_META[key].rule)} aria-hidden="true" />
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">{SCENARIO_META[key].name}</dt>
              <dd className={cx("font-mono text-sm font-semibold tabular-nums", STATUS_TEXT[scenario.status])}>
                {formatMoney(scenario.netProfit, target)}
              </dd>
              <dd className="font-mono text-[12px] tabular-nums text-ink-2">{formatPercent(scenario.profitMarginPercent)}</dd>
            </div>
          )
        })}
      </dl>

      <p className="text-[13px] leading-5 text-ink-2">
        {fx.kind === "rate" ? (
          fx.cushionPercent >= 0 ? (
            <>
              Base profit reaches zero if the rate {adverse} to{" "}
              <span className="font-mono tabular-nums text-ink">
                {formatRate(fx.rate, 2)} {unit}
              </span>
              , a move of <span className="font-mono tabular-nums text-ink">{formatPercent(fx.cushionPercent)}</span>.
            </>
          ) : (
            <>
              Base breaks even only if the rate {recovery} to{" "}
              <span className="font-mono tabular-nums text-ink">
                {formatRate(fx.rate, 2)} {unit}
              </span>
              .
            </>
          )
        ) : fx.kind === "unreachable" ? (
          "Base loses money at every exchange rate: the price does not cover fees and shipping."
        ) : (
          `No ${data.sourceCurrency} costs, so the exchange rate does not change Base profit.`
        )}
      </p>
    </div>
  )
}

function FeaturedAnalysis({ featured, result }: { featured: Featured | null; result: EngineResult | undefined }) {
  const data = result?.kind === "ok" ? result.data : null
  return (
    <Card className="flex h-full flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SectionLabel>Featured analysis</SectionLabel>
          {featured && (
            <Badge tone={featured.isDemo ? "neutral" : "accent"}>{featured.isDemo ? "Demo" : "Latest saved"}</Badge>
          )}
        </div>
        {featured ? (
          <h2 className="truncate text-lg font-semibold tracking-[-0.01em]" title={featured.name}>
            {featured.name}
          </h2>
        ) : (
          <Skeleton className="h-6 w-48" />
        )}
        {featured && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
            <Corridor source={featured.form.sourceCurrency} target={featured.form.targetCurrency} />
            <span>{featured.caption}</span>
            <span>{rateDateText(featured.form.rateOrigin, localToday())}</span>
          </div>
        )}
      </div>

      <div className="flex-1">
        {!featured || !result || result.kind === "loading" ? (
          <div className="flex flex-col gap-4" aria-hidden="true">
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-20" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : data ? (
          <FeaturedFigures data={data} />
        ) : (
          <ResultProblem result={result} href={featured.href} />
        )}
      </div>

      {featured && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <span className="text-[12px] text-ink-3">
            {featured.isDemo ? "Save your own analysis to feature it here." : "Recalculated live by the engine."}
          </span>
          <Link href={featured.href} className={LINK_PRIMARY}>
            Open analysis <Icon.ArrowRight />
          </Link>
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- profitability overview

function ProfitabilityOverview({
  featured,
  sensitivity,
  invalid,
}: {
  featured: Featured | null
  sensitivity: { data: StudioSensitivityResponse | null; loading: boolean; failed: boolean }
  invalid: boolean
}) {
  const { data, loading, failed } = sensitivity
  const fx = data?.baseline.breakEvenExchangeRate
  return (
    <Card className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <SectionLabel>Profitability overview</SectionLabel>
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Profit across exchange rates</h2>
          <p className="text-[13px] text-ink-2">
            {featured ? `${featured.name}, Base scenario. ` : ""}Every point is a separate engine calculation.
          </p>
        </div>
        {fx?.kind === "rate" && data && (
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink-2">
            Break-even {formatRate(fx.rate, 2)} {rateUnit(data.exchangeRateQuote, data.sourceCurrency, data.targetCurrency)}
          </span>
        )}
      </div>

      {invalid ? (
        <p className="flex flex-1 items-center gap-2 text-[13px] text-ink-2">
          <Icon.Warning className="h-4 w-4 text-warn" /> This analysis has inputs that need attention, so there is no
          curve.
        </p>
      ) : failed && !data ? (
        <p className="flex flex-1 items-center gap-2 text-[13px] text-ink-2">
          <Icon.Alert className="h-4 w-4 text-warn" /> The curve could not be calculated right now. Check the engine
          status below.
        </p>
      ) : !data ? (
        <Skeleton className="h-[220px] rounded-input" />
      ) : (
        <div className={cx("transition-opacity duration-200", loading && "opacity-60")}>
          <FxCurveChart data={data} height={220} compact />
        </div>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- quick access

function Shortcut({
  href,
  icon,
  title,
  description,
  children,
}: {
  href: string
  icon: ReactNode
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className="card-highlight group relative flex flex-col gap-4 overflow-hidden rounded-card border border-line bg-surface p-5 transition-colors duration-150 hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent opacity-0 transition-opacity duration-150 group-hover:opacity-100"
      />
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-input border border-accent/20 bg-accent-tint text-accent">
            {icon}
          </span>
          <span className="text-sm font-semibold">{title}</span>
          <Icon.ArrowRight className="ml-auto shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink-2" />
        </div>
        <span className="text-[13px] leading-5 text-ink-2">{description}</span>
      </div>
      <div className="mt-auto rounded-input border border-line bg-raised/60 px-3 py-2.5 text-[12px] text-ink-2">
        {children}
      </div>
    </Link>
  )
}

function analystSummary(status: AnalystStatus): { dot: string; text: string } {
  if (status.kind === "loading") return { dot: "bg-ink-3", text: "Checking…" }
  if (status.kind === "error") return { dot: "bg-ink-3", text: "Status unavailable" }
  if (!status.available) return { dot: "bg-ink-3", text: "Not configured" }
  const provider = status.provider ?? "Available"
  return { dot: "bg-profit", text: status.fallback ? `${provider}, ${status.fallback} as fallback` : provider }
}

function QuickAccess({
  featured,
  result,
  sensitivity,
  analyst,
}: {
  featured: Featured | null
  result: EngineResult | undefined
  sensitivity: StudioSensitivityResponse | null
  analyst: AnalystStatus
}) {
  const studioHref = featured?.href ?? "/studio"
  const data = result?.kind === "ok" ? result.data : null
  const top = sensitivity?.drivers[0]
  const ai = analystSummary(analyst)
  return (
    <section aria-labelledby="quick-access" className="flex flex-col gap-3">
      <SectionLabel>
        <span id="quick-access">Quick access</span>
      </SectionLabel>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Shortcut
          href={studioHref}
          icon={<Icon.Tune className="h-5 w-5" />}
          title="Scenario Studio"
          description="Best, Base and Worst cases, cost breakdown, break-even price and exchange rate."
        >
          {data ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {SCENARIOS.map((key) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <span className={cx("h-1.5 w-3 rounded-full", SCENARIO_META[key].rule)} aria-hidden="true" />
                  {SCENARIO_META[key].name}
                  <span className={cx("font-mono tabular-nums", STATUS_TEXT[data.scenarios[key].status])}>
                    {formatPercent(data.scenarios[key].profitMarginPercent)}
                  </span>
                </span>
              ))}
            </span>
          ) : (
            "Scenario margins appear here once the engine answers."
          )}
        </Shortcut>
        <Shortcut
          href={`${studioHref}#sensitivity`}
          icon={<Icon.Chart className="h-5 w-5" />}
          title="What moves your profit"
          description="Which assumption matters most, and profit across exchange rates."
        >
          {top && sensitivity && top.swing > 0 ? (
            <span>
              Top driver: <span className="font-semibold text-ink">{top.label}</span>, a swing of{" "}
              <span className="font-mono tabular-nums text-ink">{formatMoney(top.swing, sensitivity.targetCurrency)}</span>{" "}
              for ±{sensitivity.stepPercent}%
            </span>
          ) : (
            "The top profit driver appears here once the engine answers."
          )}
        </Shortcut>
        <Shortcut
          href={`${studioHref}#analyst`}
          icon={<Icon.Sparkle className="h-5 w-5" />}
          title="AI Analyst"
          description="A plain-language explanation. The AI writes the words; every number comes from the engine."
        >
          <span className="flex items-center gap-2">
            <Dot className={ai.dot} />
            {ai.text}
          </span>
        </Shortcut>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- recent analyses

function RecentRow({ analysis, result }: { analysis: SavedAnalysis; result: EngineResult | undefined }) {
  const data = result?.kind === "ok" ? result.data : null
  return (
    <li>
      <Link
        href={`/studio?analysis=${encodeURIComponent(analysis.id)}`}
        className="group flex items-center gap-4 rounded-input px-3 py-3 transition-colors duration-150 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{analysis.name}</span>
          <span className="flex items-center gap-2 text-[12px] text-ink-3">
            <span className="font-mono">
              {analysis.form.sourceCurrency}→{analysis.form.targetCurrency}
            </span>
            {rateDateText(analysis.form.rateOrigin, localToday())}
          </span>
        </div>
        {!result || result.kind === "loading" ? (
          <Skeleton className="h-5 w-20" />
        ) : data ? (
          <div className="flex items-center gap-3">
            <span className={cx("font-mono text-sm font-semibold tabular-nums", STATUS_TEXT[data.scenarios.base.status])}>
              {formatMoney(data.scenarios.base.netProfit, data.targetCurrency)}
            </span>
            <span className="max-w-[9rem] text-right sm:max-w-none">
              <Verdict data={data} />
            </span>
          </div>
        ) : (
          <span className="text-[12px] text-ink-3">
            {result.kind === "invalid" ? "Needs attention" : "Engine unreachable"}
          </span>
        )}
        <Icon.ArrowRight className="shrink-0 text-ink-3 group-hover:text-ink-2" />
      </Link>
    </li>
  )
}

function RecentAnalyses({
  hydrated,
  analyses,
  results,
}: {
  hydrated: boolean
  analyses: readonly SavedAnalysis[]
  results: Record<string, EngineResult>
}) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between px-1">
        <SectionLabel>Recent analyses, quick estimate</SectionLabel>
        <Link href="/analyses" className="text-[13px] font-medium text-accent hover:underline">
          View all
        </Link>
      </div>
      {!hydrated ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : analyses.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-input border border-dashed border-line px-4 py-5">
          <p className="text-[13px] leading-5 text-ink-2">
            Nothing saved yet. Analyses you save in the Studio appear here and in the overview above, recalculated live
            by the engine.
          </p>
          <NewAnalysisLink primary={false} />
        </div>
      ) : (
        <>
          <ul className="-mx-1 flex flex-col divide-y divide-line">
            {analyses.slice(0, RECENT_LIMIT).map((analysis) => (
              <RecentRow key={analysis.id} analysis={analysis} result={results[analysis.id]} />
            ))}
          </ul>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line px-1 pt-4">
            <span className="text-[12px] text-ink-3">
              {analyses.length > RECENT_LIMIT
                ? `Showing the latest ${RECENT_LIMIT} of ${analyses.length}. Saved on this device.`
                : "Saved on this device. Opening one recalculates it with the engine."}
            </span>
            <NewAnalysisLink primary={false} />
          </div>
        </>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- system status

function StatusRow({ title, dot, state, children }: { title: string; dot: string; state: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-ink">{title}</span>
        <span className="flex items-center gap-2 whitespace-nowrap text-[12px] text-ink-2">
          <Dot className={dot} />
          {state}
        </span>
      </div>
      {children && <div className="text-[12px] leading-4 text-ink-3">{children}</div>}
    </div>
  )
}

function SystemStatus({ analyst }: { analyst: AnalystStatus }) {
  const { status, recheck } = useEngineStatus()
  const ai = analystSummary(analyst)
  const aiAvailable = analyst.kind === "ok" && analyst.available
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between">
        <SectionLabel>System status</SectionLabel>
        {status === "offline" && (
          <button
            type="button"
            onClick={recheck}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Icon.Refresh className="h-3.5 w-3.5" /> Check again
          </button>
        )}
      </div>
      <div className="flex flex-col divide-y divide-line">
        <StatusRow title="Calculation engine" dot={ENGINE_STATUS_DOT[status]} state={ENGINE_STATUS_TEXT[status]}>
          {status === "waking"
            ? "The engine host is starting up; the first answer can take up to a minute."
            : "The live engine: unit economics, currency conversion, scenarios, break-even and sensitivity."}
        </StatusRow>
        <StatusRow title="AI Analyst" dot={ai.dot} state={aiAvailable ? "Available" : ai.text}>
          {analyst.kind === "ok" && aiAvailable ? `${ai.text}${analyst.model ? ` · ${analyst.model}` : ""}` : undefined}
        </StatusRow>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- page

export default function Dashboard() {
  const hydrated = useHydrated()
  const analyses = useSavedAnalyses()
  const analyst = useAnalystStatus()

  const featured = hydrated ? featuredFrom(analyses) : null
  const inputs = !hydrated
    ? []
    : analyses.length > 0
      ? analyses.map((analysis) => ({ key: analysis.id, form: analysis.form }))
      : [{ key: "demo", form: DEMO_FORM }]
  const results = useLiveResults(inputs)
  const featuredResult = featured ? results[featured.key] : undefined

  const built = featured ? buildRequest(featured.form) : null
  const request = built?.kind === "ok" ? built.request : null
  // Asked for once the engine has answered for this product, so the curve comes back with the figures.
  const curve = useSensitivity(featuredResult?.kind === "ok" ? request : null, "base")
  const sensitivity = { ...curve, failed: curve.failed || featuredResult?.kind === "unreachable" }

  return (
    <main className="mx-auto flex w-full max-w-screen-xl flex-col gap-6 p-4 sm:p-8">
      <Header />
      <Kpis hydrated={hydrated} analyses={analyses} results={results} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <FeaturedAnalysis featured={featured} result={featuredResult} />
        </div>
        <div className="min-w-0 lg:col-span-7">
          <ProfitabilityOverview featured={featured} sensitivity={sensitivity} invalid={built?.kind === "invalid"} />
        </div>
      </div>

      <QuickAccess featured={featured} result={featuredResult} sensitivity={sensitivity.data} analyst={analyst} />

      {LEGENDS_ENABLED && <LegendsDashboardPanel />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 [&>section]:h-full">
          <RecentAnalyses hydrated={hydrated} analyses={analyses} results={results} />
        </div>
        <SystemStatus analyst={analyst} />
      </div>
    </main>
  )
}
