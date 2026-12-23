"use client"

/**
 * AI Analyst panel. The AI writes the words; every figure is a fact segment
 * that the server filled in from engine results (highlighted, with its source
 * on hover). This component renders segments as-is and adds no numbers.
 */

import { type FormEvent, useState } from "react"
import { type ExplainOutcome, type Segment, explainAnalysis, useAnalystStatus } from "@/lib/analyst/api"
import type { StudioAnalysisRequest } from "@/types/studio"
import { Button, Card, Icon, Skeleton, cx } from "./ui"

/** A fact longer than this is a phrase ("if the exchange rate rises from ..."), not a figure. */
const SHORT_FACT_CHARS = 24

function Segments({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "text" ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <span
            key={index}
            title={`From the engine: ${segment.label}`}
            className={cx(
              "rounded-[6px] bg-accent-tint px-1.5 py-px text-ink ring-1 ring-inset ring-accent/30",
              segment.display.length <= SHORT_FACT_CHARS
                ? // A figure ("₹3,053.74", "76.3%") stays on one line.
                  "whitespace-nowrap font-mono text-[0.95em] tabular-nums"
                : // A phrase wraps like the text around it; the highlight repeats on each line.
                  "box-decoration-clone break-words leading-[1.9]",
            )}
          >
            {segment.display}
            <span className="sr-only"> (engine figure: {segment.label})</span>
          </span>
        ),
      )}
    </>
  )
}

interface Run {
  /** The analysis request + question this explanation was made for. */
  signature: string
  outcome: ExplainOutcome
}

export function AnalystPanel({ request }: { request: StudioAnalysisRequest | null }) {
  const status = useAnalystStatus()
  const [question, setQuestion] = useState("")
  const [run, setRun] = useState<Run | null>(null)
  const [busy, setBusy] = useState(false)

  const available = status.kind === "ok" && status.available
  const currentRequest = request ? JSON.stringify(request) : null
  const outdated = run !== null && currentRequest !== null && JSON.parse(run.signature).request !== currentRequest

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!request || busy) return
    const asked = question.trim() || null
    setBusy(true)
    const outcome = await explainAnalysis(request, asked)
    setBusy(false)
    if (outcome.kind !== "aborted") {
      setRun({ signature: JSON.stringify({ request: JSON.stringify(request), question: asked }), outcome })
    }
  }

  const outcome = run?.outcome

  return (
    <Card id="analyst" className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-input bg-accent-tint text-accent">
            <Icon.Sparkle className="h-5 w-5" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold tracking-[-0.01em]">AI Analyst</h2>
            <p className="max-w-2xl text-[13px] leading-5 text-ink-2">
              The AI explains this analysis in plain English. It cannot type numbers: every highlighted figure is
              inserted by the server from engine results, and any answer containing another number is rejected.
            </p>
          </div>
        </div>
        {status.kind === "ok" && (
          <span
            className={cx(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.04em]",
              available ? "border-profit/30 bg-profit-tint text-profit" : "border-line bg-raised text-ink-2",
            )}
          >
            <span className={cx("h-1.5 w-1.5 rounded-full", available ? "bg-profit" : "bg-ink-3")} aria-hidden="true" />
            {available ? "Available" : "Not configured"}
          </span>
        )}
      </div>

      {status.kind === "ok" && !available && (
        <p className="rounded-input border border-line bg-raised px-4 py-3 text-[13px] leading-5 text-ink-2">
          The AI Analyst needs an API key on the backend:{" "}
          <code className="font-mono text-ink">GEMINI_API_KEY</code> (primary) and/or{" "}
          <code className="font-mono text-ink">GROQ_API_KEY</code> (fallback). Everything else in MarginX works without
          it.
        </p>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="analyst-question" className="sr-only">
          Question for the AI Analyst (optional)
        </label>
        <input
          id="analyst-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          placeholder="Optional: ask a question, e.g. How exposed am I to the rupee?"
          disabled={!available}
          className="min-w-0 flex-1 rounded-input border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
        />
        <Button type="submit" variant="primary" disabled={!available || !request || busy}>
          {busy ? <Icon.Refresh className="animate-spin" /> : <Icon.Sparkle />}
          {busy ? "Explaining…" : "Explain this analysis"}
        </Button>
      </form>
      <p id="analyst-notice" className="-mt-2 flex items-start gap-2 text-[12px] leading-5 text-ink-3">
        <Icon.Shield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Clicking sends this analysis (your prices, costs, fees, exchange rate and question) to Google Gemini, or
          to Groq if Gemini cannot answer. Nothing is sent until you click.
        </span>
      </p>

      {busy && (
        <div className="flex flex-col gap-3" role="status" aria-label="The AI Analyst is writing the explanation">
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}

      {!busy && outcome?.kind === "ok" && (
        <article className={cx("flex flex-col gap-5 transition-opacity duration-200", outdated && "opacity-60")}>
          {outdated && (
            <p className="flex items-center gap-2 text-[13px] text-warn">
              <Icon.Warning /> The inputs changed after this explanation. Explain again to update it.
            </p>
          )}
          <p className="text-base font-medium leading-7 text-ink">
            <Segments segments={outcome.data.headline} />
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {outcome.data.sections.map((section, index) => (
              <section key={index} className="flex flex-col gap-2 rounded-input border border-line bg-raised/40 p-4">
                <h3 className="text-sm font-semibold text-ink">{section.title}</h3>
                <p className="text-[14px] leading-6 text-ink-2">
                  <Segments segments={section.body} />
                </p>
              </section>
            ))}
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-3 text-[12px] text-ink-3">
            <Icon.Shield className="h-3.5 w-3.5 text-profit" />
            Grounding check passed{outcome.data.attempts > 1 ? " after one correction" : ""}. Highlighted figures come
            from the engine ({outcome.data.factCount} facts available). Written by {outcome.data.provider} (
            {outcome.data.model}){outcome.data.fallbackUsed ? ", the fallback provider" : ""}. Not financial advice.
          </p>
        </article>
      )}

      {!busy && outcome && outcome.kind !== "ok" && (
        <p role="alert" className="flex items-start gap-2 rounded-input border border-line bg-raised px-4 py-3 text-[13px] leading-5 text-ink-2">
          <Icon.Alert className="mt-0.5 text-warn" />
          {outcome.kind === "unreachable"
            ? "The engine could not be reached. Check the connection and try again."
            : outcome.kind === "aborted"
              ? null
              : outcome.message}
        </p>
      )}
    </Card>
  )
}
