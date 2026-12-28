"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import { saveAnalysis } from "@/lib/analyses/store"
import type { ScenarioKey, StudioAnalysisRequest, StudioAnalysisResponse } from "@/types/studio"
import { analyse } from "@/lib/studio/api"
import { useCurrencySupport } from "@/lib/studio/currencies"
import { useLatestRate } from "@/lib/studio/latest-rate"
import { type RateChange, type Rates, moveOffer, ratesOf, undoable, withRates } from "@/lib/studio/move-rates"
import { quotePair, rateSentence } from "@/lib/studio/quote"
import { localToday, originOf, storedRate } from "@/lib/studio/rates"
import { orderWarnings } from "@/lib/studio/scenario-order"
import type { LatestRate } from "@/types/rates"
import { DEMO_FORM, isDemoForm } from "@/lib/studio/demo"
import { parseInputNumber } from "@/lib/studio/format"
import {
  type FieldErrors,
  type FieldPath,
  type NumericPath,
  type StudioForm,
  type TypedInputs,
  blankValues,
  buildRequest,
  changeMarket,
  emptyForm,
  flipRateQuote,
  getValue,
  isNumericPath,
  keepTyped,
  pinAmbiguous,
  resolveForm,
  setValue,
  swapMarkets,
  tidyValue,
} from "@/lib/studio/form"
import type { NumberStyle } from "@/lib/studio/number-input"
import { setNumberStyle, useNumberStyle, usePinBeforeStyleChange } from "@/lib/studio/number-style"
import { AnalystPanel } from "./analyst-panel"
import { BreakEvenPanel } from "./breakeven-panel"
import { CompareRate } from "./compare-rate"
import { CostBreakdown } from "./cost-breakdown"
import { InputPanel } from "./input-panel"
import { OrderWarnings } from "./move-rates-panel"
import { useTakeLatest } from "./rate-info"
import { ScenarioCards } from "./scenario-cards"
import { ScenarioGrid } from "./scenario-grid"
import { SensitivityPanel } from "./sensitivity-panel"
import { SCENARIO_META } from "./scenario-meta"
import {
  EmptyState,
  EngineUnreachable,
  RateLimitNotice,
  InvalidBanner,
  LastValidBadge,
  ProgressLine,
  ResultsSkeleton,
} from "./states"
import { TopBar } from "./top-bar"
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
      rateSentence(form.exchangeRateQuote, form.sourceCurrency || "SRC", form.targetCurrency || "TGT", form.base.exchangeRate.trim()),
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
export type Phase = "loading" | "ready" | "invalid" | "empty" | "unreachable" | "limited"

/** A recalculation request: immediate (button, retry, load) or debounced (typing). */
interface Trigger {
  id: number
  immediate: boolean
}

const TYPING_DEBOUNCE_MS = 400

interface StudioDashboardProps {
  /** Form to start from (a saved analysis, a blank form); defaults to the demo. */
  initialForm?: StudioForm
  /** Id of the saved analysis being edited, if any. */
  savedId?: string | null
  /** One-line message shown above the results (e.g. "saved analysis not found"). */
  notice?: string
}

export default function StudioDashboard({ initialForm = DEMO_FORM, savedId: initialSavedId = null, notice }: StudioDashboardProps) {
  // Stored-format text; fields the user typed in are read from `typed` instead.
  const [form, setForm] = useState<StudioForm>(initialForm)
  const [typed, setTyped] = useState<TypedInputs>({})
  const numberStyle = useNumberStyle()
  const { values, shown, notes, inputErrors } = useMemo(
    () => resolveForm(form, typed, numberStyle),
    [form, typed, numberStyle],
  )
  // Recalculate only when what would be sent changes: a number-style switch or
  // a blur that only re-shows a value never triggers a request.
  const inputKey = JSON.stringify({ values, inputErrors })
  const [trigger, setTrigger] = useState<Trigger>({ id: 0, immediate: true })
  const [result, setResult] = useState<StudioAnalysisResponse | null>(null)
  // The request that produced `result` (sensitivity and the AI Analyst re-use it).
  const [resultRequest, setResultRequest] = useState<StudioAnalysisRequest | null>(null)
  const [phase, setPhase] = useState<Phase>("loading")
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [messages, setMessages] = useState<string[]>([])
  const { report } = useEngineStatus()
  const [savedId, setSavedId] = useState<string | null>(initialSavedId)
  // The form as it was last saved (or opened), to tell whether there are unsaved changes.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(
    initialSavedId ? JSON.stringify(initialForm) : null,
  )
  const [saveFailed, setSaveFailed] = useState(false)
  const [selected, setSelected] = useState<ScenarioKey>("base")
  const [setupExpanded, setSetupExpanded] = useState(false)
  // What a market change cleared, so the user knows why fields are empty.
  const [routeNotice, setRouteNotice] = useState<string | null>(null)
  const support = useCurrencySupport()
  const supportedCodes = support?.codes ?? null
  // How often the whole form was replaced (demo, reset): a rate asked for before that is dropped.
  const [loads, setLoads] = useState(0)
  const lastSent = useRef<string | null>(null)
  const [limit, setLimit] = useState<{ message: string; retryAfterSeconds: number } | null>(null)

  // After a rate limit, recalculate once the wait is over.
  useEffect(() => {
    if (phase !== "limited" || !limit) return
    const timer = window.setTimeout(
      () => setTrigger((current) => ({ id: current.id + 1, immediate: true })),
      limit.retryAfterSeconds * 1000,
    )
    return () => window.clearTimeout(timer)
  }, [phase, limit])

  // Recalculate whenever the inputs change (debounced) or a trigger fires (immediately).
  // All state updates happen in the timer callback, never synchronously in the effect body.
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        const inputs = JSON.parse(inputKey) as { values: StudioForm; inputErrors: FieldErrors }
        const built = buildRequest(inputs.values, supportedCodes, inputs.inputErrors)
        if (built.kind !== "ok") {
          setPending(false)
          setMessages([])
          setErrors(built.kind === "invalid" ? built.errors : {})
          setPhase(built.kind)
          // An empty form starts a new analysis: old results would be misleading.
          // Invalid input keeps the last valid results (dimmed) on screen.
          if (built.kind === "empty") {
            setResult(null)
            setResultRequest(null)
          }
          lastSent.current = null
          return
        }

        // Re-formatting a field on blur produces the same request: skip it.
        const key = JSON.stringify(built.request)
        if (!trigger.immediate && key === lastSent.current) return
        lastSent.current = key

        setPending(true)
        const outcome = await analyse(built.request, controller.signal)
        if (outcome.kind === "aborted") {
          lastSent.current = null // unanswered: the same inputs must be sent again
          return
        }
        setPending(false)

        if (outcome.kind === "ok") {
          setResult(outcome.data)
          setResultRequest(built.request)
          setErrors({})
          setMessages([])
          setPhase("ready")
          report(true)
        } else if (outcome.kind === "invalid") {
          setErrors(outcome.errors)
          setMessages(outcome.messages)
          setPhase("invalid")
          report(true)
        } else if (outcome.kind === "limited") {
          // Rate limited: keep the last results, say why, and retry by itself.
          setLimit({ message: outcome.message, retryAfterSeconds: outcome.retryAfterSeconds })
          setPhase("limited")
          report(true)
          lastSent.current = null
        } else {
          setPhase("unreachable")
          report(false)
          lastSent.current = null
        }
      },
      trigger.immediate ? 0 : TYPING_DEBOUNCE_MS,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [inputKey, trigger, report, supportedCodes])

  const recalculate = (immediate: boolean) =>
    setTrigger((current) => ({ id: current.id + 1, immediate }))

  const handleChange = (path: FieldPath, value: string) => {
    if (isNumericPath(path)) {
      setTyped((current) => ({ ...current, [path]: { text: value, editing: true } }))
      if (path === "base.exchangeRate") {
        setForm((current) => ({ ...current, rateOrigin: { kind: "typed", date: localToday() } }))
      }
    } else setForm((current) => setValue(current, path, value))
    recalculate(false)
  }

  const handleBlur = (path: FieldPath) => {
    if (isNumericPath(path)) {
      // Show the value in the chosen style; keep the typed text so a style switch can re-read it.
      setTyped((current) => {
        const entry = current[path]
        return entry?.editing ? { ...current, [path]: { ...entry, editing: false } } : current
      })
      return
    }
    setForm((current) => {
      const tidy = tidyValue(path, getValue(current, path))
      return tidy === getValue(current, path) ? current : setValue(current, path, tidy)
    })
  }

  const loadForm = (next: StudioForm) => {
    setLoads((count) => count + 1)
    setRateChange(null)
    setForm(next)
    setTyped({})
    setRouteNotice(null)
    recalculate(true)
  }

  /** A currency change makes every displayed figure meaningless: drop it at once. */
  const applyRouteChange = (next: StudioForm, routeNote: string | null) => {
    if (next.sourceCurrency !== form.sourceCurrency || next.targetCurrency !== form.targetCurrency) {
      setResult(null)
      setResultRequest(null)
    }
    setForm(next)
    setTyped(keepTyped(typed, values, next))
    setRouteNotice(routeNote)
    recalculate(true)
  }

  const handleMarket = (side: "source" | "target", market: string, currency: string) => {
    const change = changeMarket(values, side, market, currency)
    applyRouteChange(change.form, change.notice)
  }

  const handleSwap = () => {
    const change = swapMarkets(values)
    applyRouteChange(change.form, change.notice)
  }

  // Same rate written the other way round: results stay valid and recalculate in the new quote.
  const handleFlipQuote = () => {
    let next = flipRateQuote(values)
    // A rate that is not a number yet stays as typed, so it is never turned into one.
    for (const scenario of ["base", "best", "worst"] as const) {
      const path = `${scenario}.exchangeRate` as const
      if (inputErrors[path]) next = setValue(next, path, getValue(values, path))
    }
    setForm(next)
    setTyped(keepTyped(typed, values, next))
    recalculate(true)
  }

  // The latest reference rate: loaded to check a typed rate, used only when the user asks.
  const { sourceCurrency, targetCurrency, exchangeRateQuote } = values
  const pair =
    sourceCurrency !== targetCurrency &&
    [sourceCurrency, targetCurrency].every((code) => /^[A-Z]{3}$/.test(code) && (!supportedCodes || supportedCodes.has(code)))
      ? quotePair(exchangeRateQuote, sourceCurrency, targetCurrency)
      : null
  const latestRate = useLatestRate(pair)

  // Only the exchange rates change; everything else stays as it is on screen.
  const setRates = (rates: Rates, origin: StudioForm["rateOrigin"]) => {
    const next = withRates(values, rates, origin)
    setForm(next)
    setTyped(keepTyped(typed, values, next))
    recalculate(true)
  }
  const [rateChange, setRateChange] = useState<RateChange | null>(null)
  const applyLatest = (latest: LatestRate, rates: Rates = { ...ratesOf(values), base: storedRate(latest) }) => {
    const before = ratesOf(values)
    const changed = (["best", "base", "worst"] as const).some((key) => rates[key] !== before[key])
    setRateChange(pair && changed ? { pair, before, after: rates, origin: values.rateOrigin } : null)
    setRates(rates, originOf(latest))
  }

  // Best or Worst has its own rate: ask first. The question goes away when any rate or the pair changes.
  const ratesKey = JSON.stringify([loads, pair, ratesOf(values)])
  const [asking, setAsking] = useState<{ key: string; latest: LatestRate } | null>(null)
  const asked = asking?.key === ratesKey ? asking.latest : null
  const offer = asked && pair ? moveOffer(values, storedRate(asked), pair, inputErrors) : null
  const change = undoable(rateChange, values, pair)
  const { checking, take } = useTakeLatest(pair, ratesKey, (latest) => {
    if (pair && moveOffer(values, storedRate(latest), pair, inputErrors)) setAsking({ key: ratesKey, latest })
    else applyLatest(latest)
  })
  // The pressed button disappears: keep the keyboard where the user was.
  const backToRate = () => document.getElementById("use-latest-rate")?.focus()
  const latestRateControls = {
    pair,
    state: latestRate,
    checking,
    onUse: take,
    offer,
    onChoose: (move: boolean) => {
      if (!asked || !offer) return
      setAsking(null)
      applyLatest(asked, move ? offer.moved : undefined)
      backToRate()
    },
    onCancel: () => {
      setAsking(null)
      backToRate()
    },
    change,
    onUndo: () => {
      if (!change) return
      setRateChange(null)
      setRates(change.before, change.origin)
      backToRate()
    },
  }

  const ownPin = usePinBeforeStyleChange(() => {
    const pinned = pinAmbiguous(form, typed, { values, notes })
    setForm(pinned.form)
    setTyped(pinned.typed)
  })

  // Only the field whose note asked for the switch (`keep`) is read again in the new style.
  const changeNumberStyle = (style: NumberStyle, keep?: NumericPath) => {
    if (style === numberStyle) return
    const pinned = pinAmbiguous(form, typed, { values, notes }, keep)
    setForm(pinned.form)
    setTyped(pinned.typed)
    setNumberStyle(style, ownPin)
    if (keep) recalculate(true)
  }

  const isSaved = savedSnapshot !== null && savedSnapshot === JSON.stringify(values)
  const canSave = phase === "ready" && !pending && !isSaved && Object.keys(inputErrors).length === 0

  // Saves stored-format text ("1,400.00", "1.085"), the same format as before.
  const handleSave = () => {
    const id = saveAnalysis({ id: savedId, name: values.productName, form: values })
    if (!id) {
      setSaveFailed(true)
      return
    }
    setSaveFailed(false)
    setSavedId(id)
    setSavedSnapshot(JSON.stringify(values))
    // Keep the URL pointing at this analysis so a refresh or a shared bookmark reopens it.
    window.history.replaceState(null, "", `/studio?analysis=${encodeURIComponent(id)}`)
  }

  const clearOverrides = () => {
    const next = { ...values, best: blankValues(), worst: blankValues() }
    setForm(next)
    setTyped(keepTyped(typed, values, next))
    setRouteNotice(null)
    recalculate(true)
  }

  // Results stay on screen (dimmed) while refreshing or while the inputs are invalid.
  const stale = phase !== "ready" || pending
  const errorCount = Object.keys(errors).length
  const setupErrorCount = Object.keys(errors).filter(
    (path) => !path.startsWith("best.") && !path.startsWith("worst."),
  ).length
  // Below xl the Setup form collapses; it opens itself when it needs attention.
  const setupOpen = setupExpanded || setupErrorCount > 0 || phase === "empty"
  // Never show figures for a different currency pair than the one on screen.
  const routeMatches =
    result !== null && result.sourceCurrency === form.sourceCurrency && result.targetCurrency === form.targetCurrency
  const showResults = routeMatches && phase !== "unreachable"

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar
        productName={form.productName.trim()}
        isDemo={isDemoForm(values)}
        onLoadDemo={() => loadForm(DEMO_FORM)}
        onReset={() => loadForm(emptyForm(values))}
        save={{
          label: isSaved ? "Saved" : savedId ? "Save changes" : "Save analysis",
          saved: isSaved,
          disabled: !canSave,
          failed: saveFailed,
          onSave: handleSave,
        }}
      />

      <main className="mx-auto w-full max-w-screen-2xl flex-1 p-4 sm:p-6">
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
          <aside className="flex flex-col gap-3 xl:sticky xl:top-24">
            <SetupToggle
              open={setupOpen}
              locked={setupOpen && !setupExpanded}
              onToggle={() => setSetupExpanded((open) => !open)}
              summary={setupSummary(shown)}
              errorCount={setupErrorCount}
            />
            <div id="setup-panel" className={cx(setupOpen ? "block" : "hidden", "xl:block")}>
              <InputPanel
                form={shown}
                rateValue={inputErrors["base.exchangeRate"] ? null : parseInputNumber(values.base.exchangeRate)}
                latestRate={latestRateControls}
                notes={notes}
                numberStyle={numberStyle}
                onNumberStyle={changeNumberStyle}
                errors={errors}
                onChange={handleChange}
                onBlur={handleBlur}
                onMarket={handleMarket}
                onSwap={handleSwap}
                onFlipQuote={handleFlipQuote}
                support={support}
                onCalculate={() => recalculate(true)}
                busy={pending}
              />
            </div>
          </aside>

          <div className="flex min-w-0 flex-col gap-5">
            <ProgressLine active={pending && result !== null} />

            {notice && (
              <p role="status" className="rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-ink-2">
                {notice}
              </p>
            )}
            {routeNotice && (
              <p
                role="status"
                className="flex items-start gap-3 rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-ink-2"
              >
                <Icon.Swap className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                <span className="flex-1">{routeNotice}</span>
                <button
                  type="button"
                  onClick={() => setRouteNotice(null)}
                  className="shrink-0 text-ink-3 hover:text-ink"
                  aria-label="Dismiss"
                >
                  ×
                </button>
              </p>
            )}

            {/* An opened saved analysis keeps its rate; the latest one is only offered. */}
            {initialSavedId && pair && values.base.exchangeRate.trim() !== "" && (
              <CompareRate
                values={values}
                shownRate={shown.base.exchangeRate}
                inputErrors={inputErrors}
                pair={pair}
                numberStyle={numberStyle}
                isSaved={isSaved}
                onAccept={applyLatest}
              />
            )}

            {phase === "invalid" && (
              <InvalidBanner fieldCount={errorCount} messages={messages} showingLastResults={showResults} />
            )}
            {phase === "limited" && limit && <RateLimitNotice message={limit.message} />}
            {phase === "unreachable" && (
              <EngineUnreachable onRetry={() => recalculate(true)} retrying={pending} />
            )}
            {phase === "empty" && <EmptyState onLoadDemo={() => loadForm(DEMO_FORM)} />}
            {!showResults && (phase === "loading" || (pending && phase !== "unreachable")) && (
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
                <OrderWarnings warnings={orderWarnings(result, numberStyle)} />
              </div>
            )}

            {/* Inputs: never dimmed, always editable (it is how invalid overrides get fixed). */}
            <ScenarioGrid
              form={shown}
              values={values}
              notes={notes}
              onNumberStyle={changeNumberStyle}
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
                <AnalystPanel request={resultRequest} />
                <SensitivityPanel request={resultRequest} scenario={selected} />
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
