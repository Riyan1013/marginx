"use client"

import { useEffect, useRef, useState } from "react"
import type { ScenarioKey, StudioAnalysisResponse } from "@/types/studio"
import { analyse } from "@/lib/studio/api"
import { DEMO_FORM, isDemoForm } from "@/lib/studio/demo"
import {
  type FieldErrors,
  type FieldPath,
  type StudioForm,
  blankValues,
  buildRequest,
  emptyForm,
  getValue,
  setValue,
  tidyValue,
} from "@/lib/studio/form"
import { BreakEvenPanel } from "./breakeven-panel"
import { CostBreakdown } from "./cost-breakdown"
import { InputPanel } from "./input-panel"
import { ScenarioCards } from "./scenario-cards"
import { ScenarioGrid } from "./scenario-grid"
import { SCENARIO_META } from "./scenario-meta"
import {
  EmptyState,
  EngineUnreachable,
  InvalidBanner,
  LastValidBadge,
  ProgressLine,
  ResultsSkeleton,
} from "./states"
import { type EngineState, TopBar } from "./top-bar"
import { Icon, SegmentedControl, cx } from "./ui"
import { VerdictBanner } from "./verdict-banner"

const SCENARIO_OPTIONS = (["best", "base", "worst"] as const).map((key) => ({
  value: key,
  label: SCENARIO_META[key].name,
}))

/** One-line recap of the Setup form for the collapsed bar (raw input text, no maths). */
function setupSummary(form: StudioForm): string {
  const parts = [
    form.productName.trim(),
    form.base.sellingPrice.trim() && `${form.targetCurrency || "TGT"} ${form.base.sellingPrice.trim()}`,
    form.base.exchangeRate.trim() &&
      `1 ${form.targetCurrency || "TGT"} = ${form.base.exchangeRate.trim()} ${form.sourceCurrency || "SRC"}`,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : "Nothing entered yet"
}

/** The "Edit assumptions" bar shown above the Setup form below xl. */
function SetupToggle({
  open,
  locked,
  onToggle,
  summary,
  errorCount,
}: {
  open: boolean
  locked: boolean
  onToggle: () => void
  summary: string
  errorCount: number
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={locked}
      aria-expanded={open}
      aria-controls="setup-panel"
      className="flex items-center gap-3 rounded-card border border-line bg-surface px-5 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default xl:hidden"
    >
      <Icon.Tune className="h-5 w-5 shrink-0 text-accent" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold">{open ? "Setup" : "Edit assumptions"}</span>
        <span className="truncate text-[12px] text-ink-3">
          {errorCount > 0 ? (
            <span className="text-loss">
              {errorCount} field{errorCount === 1 ? " needs" : "s need"} attention
            </span>
          ) : (
            summary
          )}
        </span>
      </span>
      {!locked && <Icon.Chevron className={cx("shrink-0 transition-transform duration-150", open && "rotate-180")} />}
    </button>
  )
}

/** What the results area is showing. */
export type Phase = "loading" | "ready" | "invalid" | "empty" | "unreachable"

/** A recalculation request: immediate (button, retry, load) or debounced (typing). */
interface Trigger {
  id: number
  immediate: boolean
}

const TYPING_DEBOUNCE_MS = 400

export default function StudioDashboard() {
  const [form, setForm] = useState<StudioForm>(DEMO_FORM)
  const [trigger, setTrigger] = useState<Trigger>({ id: 0, immediate: true })
  const [result, setResult] = useState<StudioAnalysisResponse | null>(null)
  const [phase, setPhase] = useState<Phase>("loading")
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [messages, setMessages] = useState<string[]>([])
  const [engine, setEngine] = useState<EngineState>("unknown")
  const [selected, setSelected] = useState<ScenarioKey>("base")
  const [setupExpanded, setSetupExpanded] = useState(false)
  const lastSent = useRef<string | null>(null)

  // Recalculate whenever the form changes (debounced) or a trigger fires (immediately).
  // All state updates happen in the timer callback, never synchronously in the effect body.
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        const built = buildRequest(form)
        if (built.kind !== "ok") {
          setPending(false)
          setMessages([])
          setErrors(built.kind === "invalid" ? built.errors : {})
          setPhase(built.kind)
          // An empty form starts a new analysis: old results would be misleading.
          // Invalid input keeps the last valid results (dimmed) on screen.
          if (built.kind === "empty") setResult(null)
          lastSent.current = null
          return
        }

        // Re-formatting a field on blur produces the same request: skip it.
        const key = JSON.stringify(built.request)
        if (!trigger.immediate && key === lastSent.current) return
        lastSent.current = key

        setPending(true)
        const outcome = await analyse(built.request, controller.signal)
        if (outcome.kind === "aborted") return
        setPending(false)

        if (outcome.kind === "ok") {
          setResult(outcome.data)
          setErrors({})
          setMessages([])
          setPhase("ready")
          setEngine("connected")
        } else if (outcome.kind === "invalid") {
          setErrors(outcome.errors)
          setMessages(outcome.messages)
          setPhase("invalid")
          setEngine("connected")
        } else {
          setPhase("unreachable")
          setEngine("unreachable")
          lastSent.current = null
        }
      },
      trigger.immediate ? 0 : TYPING_DEBOUNCE_MS,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [form, trigger])

  const recalculate = (immediate: boolean) =>
    setTrigger((current) => ({ id: current.id + 1, immediate }))

  const handleChange = (path: FieldPath, value: string) => {
    setForm((current) => setValue(current, path, value))
    recalculate(false)
  }

  const handleBlur = (path: FieldPath) => {
    setForm((current) => {
      const tidy = tidyValue(path, getValue(current, path))
      return tidy === getValue(current, path) ? current : setValue(current, path, tidy)
    })
  }

  const loadForm = (next: StudioForm) => {
    setForm(next)
    recalculate(true)
  }

  const clearOverrides = () =>
    loadForm({ ...form, best: blankValues(), worst: blankValues() })

  // Results stay on screen (dimmed) while refreshing or while the inputs are invalid.
  const stale = phase !== "ready" || pending
  const errorCount = Object.keys(errors).length
  const setupErrorCount = Object.keys(errors).filter(
    (path) => !path.startsWith("best.") && !path.startsWith("worst."),
  ).length
  // Below xl the Setup form collapses; it opens itself when it needs attention.
  const setupOpen = setupExpanded || setupErrorCount > 0 || phase === "empty"
  const showResults = result !== null && phase !== "unreachable"

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar
        productName={form.productName.trim()}
        isDemo={isDemoForm(form)}
        engine={engine}
        onLoadDemo={() => loadForm(DEMO_FORM)}
        onReset={() => loadForm(emptyForm(form.sourceCurrency, form.targetCurrency))}
      />

      <main className="mx-auto w-full max-w-screen-2xl flex-1 p-4 sm:p-6">
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <aside className="flex flex-col gap-3 xl:sticky xl:top-24">
            <SetupToggle
              open={setupOpen}
              locked={setupOpen && !setupExpanded}
              onToggle={() => setSetupExpanded((open) => !open)}
              summary={setupSummary(form)}
              errorCount={setupErrorCount}
            />
            <div id="setup-panel" className={cx(setupOpen ? "block" : "hidden", "xl:block")}>
              <InputPanel
                form={form}
                errors={errors}
                onChange={handleChange}
                onBlur={handleBlur}
                onCalculate={() => recalculate(true)}
                busy={pending}
              />
            </div>
          </aside>

          <div className="flex min-w-0 flex-col gap-5">
            <ProgressLine active={pending && result !== null} />

            {phase === "invalid" && (
              <InvalidBanner fieldCount={errorCount} messages={messages} showingLastResults={result !== null} />
            )}
            {phase === "unreachable" && (
              <EngineUnreachable onRetry={() => recalculate(true)} retrying={pending} />
            )}
            {phase === "empty" && <EmptyState onLoadDemo={() => loadForm(DEMO_FORM)} />}
            {!result && (phase === "loading" || (pending && phase !== "unreachable")) && (
              <>
                <span className="sr-only" role="status">Calculating scenarios…</span>
                <ResultsSkeleton />
              </>
            )}

            {showResults && result && (
              <div
                aria-live="polite"
                className={cx("flex flex-col gap-3 transition-opacity duration-200", stale && "opacity-60")}
              >
                {phase === "invalid" && <LastValidBadge />}
                <VerdictBanner result={result} />
              </div>
            )}

            {/* Inputs: never dimmed, always editable (it is how invalid overrides get fixed). */}
            <ScenarioGrid
              form={form}
              errors={errors}
              onChange={handleChange}
              onBlur={handleBlur}
              onClearOverrides={clearOverrides}
            />

            {showResults && result && (
              <div
                aria-busy={pending}
                className={cx("flex flex-col gap-5 transition-opacity duration-200", stale && "opacity-60")}
              >
                <ScenarioCards result={result} selected={selected} onSelect={setSelected} />
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[13px] font-medium text-ink-2">Analyse scenario:</span>
                  <SegmentedControl
                    label="Analyse scenario"
                    options={SCENARIO_OPTIONS}
                    value={selected}
                    onChange={setSelected}
                  />
                </div>
                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
                  <CostBreakdown scenario={result.scenarios[selected]} currency={result.targetCurrency} />
                  <BreakEvenPanel result={result} scenario={result.scenarios[selected]} />
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-8 text-center text-[13px] text-ink-3">
          MarginX provides estimates based on your inputs. It is not financial, tax or legal advice.
        </p>
      </main>
    </div>
  )
}
