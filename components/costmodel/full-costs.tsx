"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import { EngineUnreachable, InvalidBanner, LastValidBadge, ProgressLine, RateLimitNotice, ResultsSkeleton } from "@/components/studio/states"
import { Button, Card, Icon, cx } from "@/components/studio/ui"
import { evaluateFullCosts } from "@/lib/costmodel/api"
import {
  type FeeKey,
  type Marketplace,
  type OffsiteAdRequest,
  type OffsiteAdResponse,
  type Undo,
  OTHER,
  askEtsyAgain,
  buildWithEtsy,
  chooseMarketplace,
  currentAnswer,
  etsyRequest,
  isFeeKey,
  loadWithEtsy,
  offsiteAdRequest,
  ownFee,
  resetFee,
  switchMethodWithEtsy,
  taxState,
  undoMarketplace,
  withEtsyFees,
} from "@/lib/costmodel/etsy"
import { loadEtsyFees, loadOffsiteAd } from "@/lib/costmodel/etsy-api"
import {
  type FieldKey,
  type FullErrors,
  type FullForm,
  type NumericKey,
  type TypedFields,
  SELLING_METHODS,
  blankForm,
  buildFullRequest,
  changeHomeCurrency,
  changeRateIncludesMargin,
  exampleForm,
  fullRateOrigin,
  labelFor,
  localToday,
  pinFull,
  ratePair,
  rateTypedToday,
  resolveFull,
  withReferenceRate,
} from "@/lib/costmodel/form"
import type { FullCostsResponse, SellingMethod } from "@/lib/costmodel/types"
import { useLatestRate } from "@/lib/studio/latest-rate"
import type { NumberStyle } from "@/lib/studio/number-input"
import { setNumberStyle, useNumberStyle, usePinBeforeStyleChange } from "@/lib/studio/number-style"
import { storedRate } from "@/lib/studio/rates"
import { useTakeLatest } from "@/components/studio/rate-info"
import { ChoiceCards } from "./choice-cards"
import { OffsiteAdLine } from "./etsy-fees"
import { FullCostsForm } from "./full-costs-form"
import { Assumptions, CostLines, Headline, NotYourCost, ProfitSteps, ResultBar } from "./full-costs-results"

type Phase = "empty" | "missing" | "loading" | "ready" | "invalid" | "limited" | "off" | "unreachable"

interface Status {
  phase: Phase
  /** Wrong or refused values. */
  errors: FullErrors
  messages: string[]
  missing: FieldKey[]
  retryAfterSeconds: number
}

const CALM: Status = { phase: "empty", errors: {}, messages: [], missing: [], retryAfterSeconds: 0 }
const TYPING_DEBOUNCE_MS = 400

/** What the result bar says besides the figure: why there is none, or why it is an older one. */
function barMessage(chosen: boolean, status: Status, showResult: boolean): string | null {
  if (!chosen) return "Choose how you sell"
  if (status.phase === "unreachable" || status.phase === "off") return "Not available"
  if (showResult) return ["invalid", "missing", "limited"].includes(status.phase) ? "Last valid result" : null
  if (status.phase === "loading") return "Calculating…"
  if (status.phase === "invalid") return "Check the marked fields"
  return "Fill in your figures"
}

/** After a button that takes itself away: the keyboard goes on from the field it changed. */
const focusSoon = (selector: string) => window.requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus())

/** What is typed in Full costs. Held above the screen, because the list of counted costs reads it too. */
export function useFullForm() {
  const [form, setForm] = useState<FullForm>(() => blankForm(null))
  const [typed, setTyped] = useState<TypedFields>({})
  const [market, setMarket] = useState<Marketplace>(OTHER)
  const numberStyle = useNumberStyle()
  const resolved = useMemo(() => resolveFull(withEtsyFees(form, market), typed, numberStyle), [form, market, typed, numberStyle])
  const ownPin = usePinBeforeStyleChange(() => {
    const pinned = pinFull(form, typed, resolved)
    setForm(pinned.form)
    setTyped(pinned.typed)
  })
  return { form, setForm, typed, setTyped, market, setMarket, numberStyle, resolved, ownPin }
}

/** Scenario Studio, Full costs (Preview): one product, every cost, one result. */
export function FullCosts({ state }: { state: ReturnType<typeof useFullForm> }) {
  const { form, setForm, typed, setTyped, market, setMarket, numberStyle, resolved, ownPin } = state
  const built = useMemo(
    () => buildWithEtsy(buildFullRequest(form, resolved), form, resolved, market, numberStyle),
    [form, resolved, market, numberStyle],
  )
  // Recalculate only when what would be sent changes.
  const builtKey = JSON.stringify(built)
  const [trigger, setTrigger] = useState({ id: 0, immediate: true })
  const [status, setStatus] = useState<Status>(CALM)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<FullCostsResponse | null>(null)
  /** What the shown result was calculated from. */
  const [resultKey, setResultKey] = useState("")
  const [notice, setNotice] = useState<string | null>(null)
  /** Taking a reference rate unticked "already includes the provider's fee". */
  const [feeUnticked, setFeeUnticked] = useState(false)
  // How often the whole form was replaced (example, reset): a rate asked for before that is dropped.
  const [loads, setLoads] = useState(0)
  // Blank fields are only marked as errors once the user asks for a result.
  const [asked, setAsked] = useState(false)
  const [undo, setUndo] = useState<Undo | null>(null)
  const [ad, setAd] = useState<{ key: string; data: OffsiteAdResponse | null } | null>(null)
  const { report } = useEngineStatus()

  const recalculate = (immediate: boolean) => setTrigger((current) => ({ id: current.id + 1, immediate }))

  // Etsy's fees, asked for again whenever something they depend on changes.
  const asksEtsy = etsyRequest(form, resolved, market, numberStyle)
  const etsyKey = asksEtsy && JSON.stringify(asksEtsy)
  /** The fee boxes do not match the rest of the form yet, so nothing is calculated from them. */
  const waiting = etsyKey !== null && market.answeredFor !== etsyKey

  useEffect(() => {
    if (!waiting || etsyKey === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        const outcome = await loadEtsyFees(JSON.parse(etsyKey), controller.signal)
        if (outcome.kind === "aborted") return
        const answer = outcome.kind === "ok" ? outcome.data : null
        setMarket((current) => ({ ...current, answer, answeredFor: etsyKey, failed: answer === null }))
        recalculate(true)
      },
      trigger.immediate ? 0 : TYPING_DEBOUNCE_MS,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [waiting, etsyKey, trigger, setMarket])

  useEffect(() => {
    if (waiting) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        const next = JSON.parse(builtKey) as ReturnType<typeof buildFullRequest>
        if (next.kind !== "ok") {
          setPending(false)
          setStatus({
            ...CALM,
            phase: next.kind,
            errors: next.kind === "invalid" ? next.errors : {},
            missing: next.kind === "empty" ? [] : next.missing,
          })
          if (next.kind === "empty") setResult(null)
          return
        }
        setPending(true)
        setStatus((current) => (current.phase === "ready" ? current : { ...CALM, phase: "loading" }))
        const outcome = await evaluateFullCosts(next.request, controller.signal)
        if (outcome.kind === "aborted") return
        setPending(false)
        report(outcome.kind !== "unreachable")
        if (outcome.kind === "ok") {
          setResult(outcome.data)
          setResultKey(builtKey)
          setStatus({ ...CALM, phase: "ready" })
        } else if (outcome.kind === "invalid") {
          setStatus({ ...CALM, phase: "invalid", errors: outcome.errors, messages: outcome.messages })
        } else if (outcome.kind === "limited") {
          setStatus({ ...CALM, phase: "limited", messages: [outcome.message], retryAfterSeconds: outcome.retryAfterSeconds })
        } else {
          setStatus({ ...CALM, phase: outcome.kind })
        }
      },
      trigger.immediate ? 0 : TYPING_DEBOUNCE_MS,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [builtKey, trigger, report, waiting])

  // What an Offsite Ad would do to the result on the screen.
  const settled = status.phase === "ready" && !pending && !waiting && resultKey === builtKey
  const adKey = settled ? JSON.stringify(offsiteAdRequest(built, market, numberStyle)) : "null"
  useEffect(() => {
    if (adKey === "null") return
    const controller = new AbortController()
    void loadOffsiteAd(JSON.parse(adKey) as OffsiteAdRequest, controller.signal).then((outcome) => {
      if (outcome.kind !== "aborted") setAd({ key: adKey, data: outcome.kind === "ok" ? outcome.data : null })
    })
    return () => controller.abort()
  }, [adKey])

  // After a rate limit, recalculate once the wait is over.
  useEffect(() => {
    if (status.phase !== "limited") return
    const timer = window.setTimeout(() => recalculate(true), status.retryAfterSeconds * 1000)
    return () => window.clearTimeout(timer)
  }, [status])

  /** Replaces the form at once (a method switch, a currency, an example). */
  const apply = (next: { form: FullForm; typed: TypedFields }) => {
    setForm(next.form)
    setTyped(next.typed)
    recalculate(true)
  }

  const chooseMethod = (method: SellingMethod) => {
    const change = switchMethodWithEtsy(form, typed, resolved, market, method, localToday())
    setNotice(change.notice)
    setMarket(change.market)
    setUndo(null)
    setAsked(false)
    setResult(null) // never show one way of selling's figures under another
    apply(change)
  }

  const load = (loaded: FullForm, marketplace: Marketplace) => {
    const next = loadWithEtsy(loaded, marketplace)
    setMarket(next.market)
    setUndo(null)
    setLoads((count) => count + 1)
    setFeeUnticked(false)
    setNotice(null)
    setAsked(false)
    apply(next)
  }

  const typeNumber = (key: NumericKey, text: string) => {
    setTyped((current) => ({ ...current, [key]: { text, editing: true } }))
    if (isFeeKey(key)) {
      setMarket((current) => ownFee(current, key))
      setUndo(null) // it would take back what was just typed as well
    }
    // Typing a rate is entering it today.
    if (key === "exchangeRate") setForm((current) => rateTypedToday(current, localToday()))
    recalculate(false)
  }

  const blurNumber = (key: NumericKey) =>
    setTyped((current) => {
      const entry = current[key]
      return entry?.editing ? { ...current, [key]: { ...entry, editing: false } } : current
    })

  const chooseMarket = (name: Marketplace["name"]) => {
    const change = chooseMarketplace(form, typed, resolved, market, name)
    setNotice(null) // it may speak of the fees that leave now
    setMarket(change.market)
    setUndo(change.undo)
    apply(change)
  }

  const undoMarket = () => {
    if (!undo) return
    const change = undoMarketplace(form, typed, undo)
    setNotice(null)
    setMarket(change.market)
    setUndo(null)
    apply(change)
    focusSoon('input[name="marketplace"]:checked')
  }

  const resetToEtsy = (key: FeeKey) => {
    const change = resetFee(form, typed, market, key)
    setMarket(change.market)
    apply(change)
    focusSoon(`#full-${key}`)
  }

  const retryEtsy = () => {
    const change = askEtsyAgain(form, typed, resolved, market)
    setMarket(change.market)
    apply(change)
  }

  // The latest reference rate: loaded to check a typed rate, used only when the user asks.
  const pair = ratePair(form)
  const latestRate = useLatestRate(pair)
  const { checking, take } = useTakeLatest(
    pair,
    JSON.stringify([loads, pair, form.method, form.rateIncludesMargin, typed.exchangeRate?.text, form.text.exchangeRate]),
    (latest) => {
      setFeeUnticked(form.rateIncludesMargin)
      setForm((current) =>
        withReferenceRate(current, storedRate(latest), { kind: "reference", source: latest.source, date: latest.rateDate }),
      )
      setTyped((current) => {
        const next = { ...current }
        delete next.exchangeRate
        return next
      })
      recalculate(true)
    },
  )

  const changeNumberStyle = (style: NumberStyle, keep?: NumericKey) => {
    if (style === numberStyle) return
    const pinned = pinFull(form, typed, resolved, keep)
    setForm(pinned.form)
    setTyped(pinned.typed)
    setNumberStyle(style, ownPin)
  }

  const method = form.method
  const errors: FullErrors = { ...status.errors }
  if (asked) for (const key of status.missing) errors[key] = key === "price" || key === "exchangeRate" ? "Required" : "Required. Type 0 if there is none."
  const showResult = result !== null && result.sellingMethod === method && status.phase !== "unreachable" && status.phase !== "off"
  const stale = !settled
  const tax = taxState(market, numberStyle)
  const errorCount = Object.keys(errors).length + (market.name === "etsy" && tax.error ? 1 : 0)

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex min-h-16 w-full flex-wrap items-center justify-between gap-4 border-b border-line bg-surface px-4 py-3 sm:px-6">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
          <Link href="/" className="text-ink-3 hover:text-ink-2">
            MarginX
          </Link>
          <span className="text-ink-3">/</span>
          <span className="text-ink-2">Scenario Studio</span>
          <span className="text-ink-3">/</span>
          <span className="truncate font-medium text-ink">Full costs</span>
          <span className="rounded-full border border-line bg-raised px-3 py-1 text-[11px] font-semibold tracking-[0.06em] text-ink-2">
            Preview
          </span>
        </nav>
        {method && (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => load(exampleForm(method, localToday()), market)}>Load example</Button>
            <Button onClick={() => load(blankForm(method, localToday()), OTHER)}>Reset</Button>
          </div>
        )}
      </header>

      <ResultBar data={showResult ? result : null} message={barMessage(method !== null, status, showResult)} stale={stale} />

      {/* Anything focused scrolls clear of the result bar, label included. */}
      <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-5 p-4 sm:p-6 [&_a]:scroll-mt-32 [&_button]:scroll-mt-32 [&_input]:scroll-mt-32 [&_select]:scroll-mt-32">
        <ProgressLine active={pending && result !== null} />
        <Card>
          <ChoiceCards
            legend="How do you sell?"
            name="selling-method"
            options={SELLING_METHODS}
            value={method}
            onChange={chooseMethod}
            columns="md:grid-cols-2"
          />
        </Card>

        {notice && (
          <p role="status" className="flex items-start gap-3 rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-ink-2">
            <Icon.Swap className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            {notice}
          </p>
        )}

        {method && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
            <FullCostsForm
              form={form}
              resolved={resolved}
              errors={errors}
              numberStyle={numberStyle}
              busy={pending}
              latestRate={{ pair, state: latestRate, checking, onUse: take }}
              feeUnticked={feeUnticked}
              marketplace={{
                market,
                answer: currentAnswer(form, market),
                waiting,
                tax,
                undoable: undo !== null,
                onChoose: chooseMarket,
                onUndo: undoMarket,
                onReset: resetToEtsy,
                onRetry: retryEtsy,
                onAds: (ads) => {
                  setMarket((current) => ({ ...current, ads }))
                  recalculate(true)
                },
                onTax: (text) => {
                  setMarket((current) => ({ ...current, tax: { text, editing: true } }))
                  recalculate(false)
                },
                onTaxBlur: () => setMarket((current) => (current.tax?.editing ? { ...current, tax: { ...current.tax, editing: false } } : current)),
              }}
              onNumberStyle={changeNumberStyle}
              onNumber={typeNumber}
              onBlur={blurNumber}
              onSet={(change) => {
                setForm((current) => ({ ...current, ...change }))
                recalculate(false)
              }}
              onHomeCurrency={(currency) => apply(changeHomeCurrency(form, typed, currency))}
              onIncludesMargin={(on) => apply(changeRateIncludesMargin(form, typed, on))}
              onCalculate={() => {
                setAsked(true)
                recalculate(true)
              }}
            />

            <div className="flex min-w-0 flex-col gap-5">
              {status.phase === "empty" && (
                <Card className="flex flex-col items-center gap-3 py-12 text-center">
                  <h2 className="text-base font-semibold">See your profit after every cost you enter</h2>
                  <p className="max-w-md text-sm text-ink-2">Fill in your figures, or start from example figures and change them.</p>
                  <Button onClick={() => load(exampleForm(method, localToday()), market)}>Load example figures</Button>
                </Card>
              )}
              {status.phase === "missing" && !asked && (
                <p role="status" className="rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-ink-2">
                  Still needed: {status.missing.map((key) => labelFor(key, form)).join(", ")}. Type 0 for a cost you do not have.
                </p>
              )}
              {(status.phase === "invalid" || (status.phase === "missing" && asked)) && (
                <InvalidBanner fieldCount={errorCount} messages={status.messages} showingLastResults={showResult} />
              )}
              {status.phase === "limited" && <RateLimitNotice message={status.messages[0]} />}
              {status.phase === "unreachable" && <EngineUnreachable onRetry={() => recalculate(true)} retrying={pending} />}
              {status.phase === "off" && (
                <Card role="alert" className="flex flex-col items-center gap-2 py-12 text-center">
                  <h2 className="text-base font-semibold">Full costs is switched off on the server</h2>
                  <p className="max-w-md text-sm text-ink-2">Quick estimate still works.</p>
                </Card>
              )}
              {status.phase === "loading" && !showResult && (
                <>
                  <span className="sr-only" role="status">Calculating…</span>
                  <ResultsSkeleton />
                </>
              )}

              {showResult && result && (
                <div
                  aria-busy={pending}
                  className={cx("flex flex-col gap-5 transition-opacity duration-200", stale && "opacity-60")}
                >
                  {(status.phase === "invalid" || status.phase === "missing" || status.phase === "limited") && <LastValidBadge />}
                  <Headline data={result} />
                  {adKey !== "null" && (
                    <OffsiteAdLine ads={market.ads} data={ad?.key === adKey ? ad.data : null} loading={ad?.key !== adKey} />
                  )}
                  <ProfitSteps data={result} />
                  <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
                    <CostLines data={result} />
                    <div className="flex flex-col gap-5">
                      <NotYourCost data={result} />
                      <Assumptions data={result} rateOrigin={pair && fullRateOrigin(form)} />
                    </div>
                  </div>
                </div>
              )}
              <p className="text-[13px] text-ink-3">
                Not in this preview: saving, sensitivity, the AI Analyst and Market Legends cards. They still work with the Quick estimate. The break-even exchange rate is not shown here yet.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
