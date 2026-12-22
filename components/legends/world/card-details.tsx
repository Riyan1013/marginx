"use client"

/**
 * One card, large and interactive, with "Why this tier?" and its artwork
 * controls. The stored result shows at once; the same inputs are recalculated
 * in the background and the user is told if the engine now answers
 * differently (the stored card only changes when they say so).
 */

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { artProblem, forgeCard } from "@/lib/legends/api"
import { chooseArt, chooseEmblem, clearArtJob, requestCardArt, useArtJob } from "@/lib/legends/art"
import { categoryLabel } from "@/lib/legends/categories"
import { destinationOf } from "@/lib/legends/destinations"
import { type Difference, applyFreshResult, cardData, differences, revealDone, shouldReveal } from "@/lib/legends/forge"
import { type LegendRecord, MAX_REGENERATIONS, deleteCard, shownImageId, useCard, useImageUrl } from "@/lib/legends/store"
import type { ForgeResponse } from "@/lib/legends/types"
import { formatMoney, formatRate } from "@/lib/studio/format"
import { LegendCard } from "../legend-card"
import { CardBack, ChevronIcon, ConfirmDialog, Notice, SparkIcon, Spinner, TierDot, TrashIcon, formatDate } from "./world-ui"

export function CardDetails({ id }: { id: string }) {
  const { status, card } = useCard(id)

  if (status === "loading") {
    return (
      <div className="flex flex-col items-center gap-6 py-10" aria-busy="true">
        <CardBack width={260} loading />
        <p className="lgw-small">Fetching the card…</p>
      </div>
    )
  }
  if (!card) {
    return (
      <div className="flex flex-col items-center gap-5 py-12 text-center">
        <CardBack width={200} />
        <h1 className="lg-serif text-2xl text-[#f6ecd2]">This card isn&apos;t in your collection</h1>
        <p className="lgw-lead max-w-[48ch]">
          {status === "error"
            ? "This browser refused access to its storage, so saved cards can't be read."
            : "It may have been deleted, or it was forged in another browser. Cards are kept on the device that forged them."}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/legends/collection" className="lgw-btn">
            Open collection
          </Link>
          <Link href="/legends/forge" className="lgw-btn is-quiet">
            Forge a card
          </Link>
        </div>
      </div>
    )
  }
  return <Details card={card} />
}

function Details({ card }: { card: LegendRecord }) {
  const router = useRouter()
  const [revealing, setRevealing] = useState(() => shouldReveal(card.id))
  // Just forged: the result is fresh, so the background recheck is skipped.
  const [justForged] = useState(() => shouldReveal(card.id))
  const [whyOpen, setWhyOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const art = useImageUrl(shownImageId(card))
  const data = cardData(card)
  const accent = destinationOf(card.market).accent

  const endReveal = useCallback(() => {
    setRevealing(false)
    revealDone(card.id)
  }, [card.id])

  // Escape (or a click) skips the reveal.
  useEffect(() => {
    if (!revealing) return
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && endReveal()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [revealing, endReveal])

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteCard(card.id)
      clearArtJob(card.id)
      router.push("/legends/collection")
    } catch {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="lgw-detail">
      <div className="lgw-detail-card">
        <div onClick={() => revealing && endReveal()} className={revealing ? "cursor-pointer" : undefined}>
          <LegendCard data={data} category={card.category} art={art} accent={accent} revealing={revealing} onRevealEnd={endReveal} />
        </div>
        {revealing ? (
          <button type="button" className="lgw-btn is-quiet is-small" onClick={endReveal}>
            Skip reveal
          </button>
        ) : (
          <ArtControls card={card} artShown={!!art} />
        )}
      </div>

      {revealing ? (
        <div className="lgw-rise flex flex-col gap-3 lg:pt-16" role="status">
          <p className="lgw-eyebrow">
            {categoryLabel(card.category)} · {destinationOf(card.market).label}
          </p>
          <h1 className="lgw-title lg-serif">{data.productName}</h1>
          <p className="lgw-lead flex items-center gap-3">
            <Spinner /> The engine has spoken. Revealing the tier…
          </p>
          <p className="lgw-small">Press Escape or click the card to skip.</p>
        </div>
      ) : (
        <div className="lgw-rise flex flex-col gap-5">
          <Recheck card={card} skip={justForged} />
          <header className="flex flex-col gap-2">
            <p className="lgw-eyebrow">
              {categoryLabel(card.category)} · {destinationOf(card.market).label} · {formatDate(card.createdAt)}
            </p>
            <h1 className="lgw-title lg-serif">{data.productName}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <span className="lgw-pill is-gold">
                <TierDot tier={data.tier} />
                {data.tierLabel} · {data.score.toFixed(1)} / 100
              </span>
              {card.result.estimated ? (
                <span className="lgw-pill is-warn">Estimated figures</span>
              ) : (
                <span className="lgw-pill">Figures confirmed as real</span>
              )}
              {art && <span className="lgw-pill">AI-generated artwork</span>}
            </div>
          </header>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <Stat label="Unit margin" value={`${data.unitMarginPercent.toFixed(1)}%`} />
            <Stat label="After stress" value={`${data.stressedMarginPercent.toFixed(1)}%`} />
            <Stat label="Freight share" value={`${data.freightSharePercent.toFixed(1)}%`} />
          </div>
          <p className="lgw-small -mt-2">Unit margin, before overheads and income tax.</p>

          <div className="flex flex-col gap-3">
            <button type="button" className="lgw-why-toggle" aria-expanded={whyOpen} aria-controls="lgw-why" onClick={() => setWhyOpen((o) => !o)}>
              Why this tier?
              <ChevronIcon className="h-5 w-5" />
            </button>
            {whyOpen && <WhyTier id="lgw-why" result={card.result} />}
          </div>

          <FiguresUsed result={card.result} />

          <div className="flex flex-col gap-1 border-t border-[rgba(233,200,119,0.12)] pt-4">
            <p className="lgw-small">Based on projected figures. Not financial advice.</p>
            {art && <p className="lgw-small">AI-generated artwork. It illustrates the category and is not a photo of the product.</p>}
            <p className="lgw-small">Rules {card.result.rulesVersion} · Kept in this browser only.</p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link href="/legends/forge" className="lgw-btn">
              Forge another
            </Link>
            <Link href="/legends/collection" className="lgw-btn is-quiet">
              Collection
            </Link>
            <button type="button" className="lgw-btn is-quiet ml-auto" onClick={() => setConfirmDelete(true)}>
              <TrashIcon />
              Delete card
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this card?"
        confirmLabel="Delete card"
        busy={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      >
        <b className="text-[#ece6d6]">{data.productName}</b> and its artwork will be removed from this browser. This can&apos;t be
        undone.{card.analysisId ? " Your saved analysis in Scenario Studio is not affected." : ""}
      </ConfirmDialog>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="lgw-stat">
      <span className="lgw-stat-label">{label}</span>
      <span className="lgw-stat-value">{value}</span>
    </div>
  )
}

// ---------------------------------------------------------------- artwork controls

function ArtControls({ card, artShown }: { card: LegendRecord; artShown: boolean }) {
  const job = useArtJob(card.id)
  const { versions, selectedId, useEmblem, regenerations } = card.art
  const left = MAX_REGENERATIONS - regenerations
  const working = job.state === "working"
  const hasArt = versions.length > 0

  const status = working
    ? job.regenerating
      ? "Painting a new version…"
      : "Painting the artwork…"
    : artShown
      ? "AI-generated artwork"
      : "Showing the category emblem"

  return (
    <div className="flex w-full max-w-[420px] flex-col items-center gap-4">
      <p className="flex items-center gap-2 text-[13px] text-[#cfc6b0]" role="status" aria-live="polite">
        {working && <Spinner />}
        {status}
      </p>

      {hasArt && (
        <div className="lgw-versions" role="group" aria-label="Choose the picture">
          {versions.map((v, i) => (
            <VersionButton key={v.id} imageId={v.id} index={i} pressed={!useEmblem && selectedId === v.id} onClick={() => chooseArt(card.id, v.id)} />
          ))}
          <button type="button" className="lgw-version is-emblem" aria-pressed={useEmblem} onClick={() => chooseEmblem(card.id, true)} aria-label="Use the category emblem">
            Emblem
          </button>
        </div>
      )}

      {job.state === "failed" && <ArtProblem code={job.code} retryAfter={job.retryAfter} hasArt={hasArt} />}

      <div className="flex flex-wrap justify-center gap-2">
        {!hasArt ? (
          !working &&
          (job.state !== "failed" || artProblem(job.code, job.retryAfter).canRetry) && (
            <button type="button" className="lgw-btn is-small" onClick={() => requestCardArt(card.id)}>
              <SparkIcon />
              {job.state === "failed" ? "Try the artwork again" : "Create artwork"}
            </button>
          )
        ) : (
          <button
            type="button"
            className="lgw-btn is-small"
            onClick={() => requestCardArt(card.id)}
            disabled={working || left <= 0}
            title={left <= 0 ? "All 3 regenerations for this card are used" : undefined}
          >
            <SparkIcon />
            Regenerate art · {left} left
          </button>
        )}
        {hasArt && !useEmblem && (
          <button type="button" className="lgw-btn is-quiet is-small" onClick={() => chooseEmblem(card.id, true)}>
            Use emblem instead
          </button>
        )}
        {hasArt && useEmblem && (
          <button type="button" className="lgw-btn is-quiet is-small" onClick={() => chooseEmblem(card.id, false)}>
            Show the artwork
          </button>
        )}
      </div>
      {hasArt && (
        <p className="lgw-small text-center">
          A new version keeps the old one: pick any picture above. {left <= 0 ? "All 3 regenerations are used for this card." : ""}
        </p>
      )}
    </div>
  )
}

function VersionButton({ imageId, index, pressed, onClick }: { imageId: string; index: number; pressed: boolean; onClick: () => void }) {
  const url = useImageUrl(imageId)
  return (
    <button type="button" className="lgw-version" aria-pressed={pressed} onClick={onClick} aria-label={`Use artwork version ${index + 1}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: URL, nothing for next/image to optimise */}
      {url && <img src={url} alt="" />}
    </button>
  )
}

function ArtProblem({ code, retryAfter, hasArt }: { code: Parameters<typeof artProblem>[0]; retryAfter: number | null; hasArt: boolean }) {
  const problem = artProblem(code, retryAfter, hasArt)
  return (
    <Notice title={problem.title}>
      <span className="text-[13px]">{problem.detail}</span>
    </Notice>
  )
}

// ---------------------------------------------------------------- background recalculation

type RecheckState =
  | { state: "checking" }
  | { state: "same" }
  | { state: "changed"; fresh: ForgeResponse; diff: Difference[] }
  | { state: "offline" }
  | { state: "invalid" }
  | { state: "updated" }
  | { state: "kept" }

function Recheck({ card, skip }: { card: LegendRecord; skip: boolean }) {
  // Decided once when the card opens: a card that was just forged needs no recheck.
  const [skipped] = useState(skip)
  const [check, setCheck] = useState<RecheckState | null>(skipped ? null : { state: "checking" })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (skipped) return
    const controller = new AbortController()
    forgeCard(card.request, controller.signal).then((outcome) => {
      if (outcome.kind === "aborted") return
      if (outcome.kind === "unreachable") setCheck({ state: "offline" })
      else if (outcome.kind === "invalid") setCheck({ state: "invalid" })
      else {
        const diff = differences(card.result, outcome.data)
        setCheck(diff.length ? { state: "changed", fresh: outcome.data, diff } : { state: "same" })
      }
    })
    return () => controller.abort()
    // Once per opened card, with the stored inputs at that moment (not again when its art changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id, skipped])

  if (!check) return null
  if (check.state === "checking") {
    return (
      <p className="lgw-small flex items-center gap-2" role="status">
        <Spinner /> Showing the stored result while the engine rechecks it…
      </p>
    )
  }
  if (check.state === "same") {
    return (
      <p className="lgw-small flex items-center gap-2" role="status">
        <span className="lgw-dot is-online" aria-hidden="true" /> Rechecked just now: the engine gives the same result.
      </p>
    )
  }
  if (check.state === "updated") {
    return <Notice tone="info" title="Card updated">It now shows the engine&apos;s latest result.</Notice>
  }
  if (check.state === "kept") {
    return <p className="lgw-small">Keeping the stored result. It will be rechecked next time you open the card.</p>
  }
  if (check.state === "offline") {
    return (
      <p className="lgw-small flex items-center gap-2" role="status">
        <span className="lgw-dot is-offline" aria-hidden="true" /> Couldn&apos;t recheck with the engine right now. Showing the stored result.
      </p>
    )
  }
  if (check.state === "invalid") {
    return (
      <Notice tone="error" title="The engine no longer accepts these figures">
        This can happen after a currency stops being supported. The stored result is shown unchanged.
      </Notice>
    )
  }
  return (
    <Notice
      tone="info"
      title="The engine now gives a different result"
      action={
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="lgw-btn is-small"
            disabled={saving}
            onClick={async () => {
              setSaving(true)
              await applyFreshResult(card.id, check.fresh)
              setSaving(false)
              setCheck({ state: "updated" })
            }}
          >
            Update card
          </button>
          <button type="button" className="lgw-btn is-quiet is-small" onClick={() => setCheck({ state: "kept" })}>
            Keep stored
          </button>
        </div>
      }
    >
      <ul className="mt-1 flex flex-col gap-0.5 text-[13px]">
        {check.diff.map((d) => (
          <li key={d.label}>
            {d.label}: {d.before} → <b className="text-[#ece6d6]">{d.after}</b>
          </li>
        ))}
      </ul>
    </Notice>
  )
}

// ---------------------------------------------------------------- why this tier

function WhyTier({ id, result }: { id: string; result: ForgeResponse }) {
  const lowered = result.limits.filter((l) => l.lowered)
  const other = result.limits.filter((l) => !l.lowered)
  const cur = result.targetCurrency
  return (
    <div id={id} className="lgw-panel lgw-rise flex flex-col gap-6 p-5 sm:p-6">
      <section className="flex flex-col gap-2">
        <h3 className="lgw-label">The verdict</h3>
        <p className="text-[14px] leading-6 text-[#cfc6b0]">{result.tierReasons[0]}</p>
        {lowered.length > 0 && (
          <p className="text-[14px] leading-6 text-[#ffd29a]">
            Lowered from {result.scoreTierLabel} to {result.card.tierLabel}:
          </p>
        )}
        {lowered.map((l) => (
          <p key={l.key} className="flex gap-2 text-[14px] leading-6 text-[#ece6d6]">
            <span aria-hidden="true" className="text-[#ffd29a]">
              ▸
            </span>
            {l.message}
          </p>
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h3 className="lgw-label">Score parts</h3>
        {result.scoreParts.map((part) => (
          <div key={part.key} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="text-[#ece6d6]">
                {part.label} <span className="text-[#9c968a]">· {part.valuePercent.toFixed(1)}%</span>
              </span>
              <span className="tabular-nums text-[#f3e2b4]">
                {part.points.toFixed(2)} / {part.maxPoints.toFixed(2)}
              </span>
            </div>
            <div className="lgw-bar" role="img" aria-label={`${part.points.toFixed(2)} of ${part.maxPoints.toFixed(2)} points`}>
              <i style={{ width: `${Math.max(0, Math.min(100, (part.points / part.maxPoints) * 100))}%` }} />
            </div>
            <p className="lgw-small">{part.message}</p>
          </div>
        ))}
        <p className="text-right text-[13px] text-[#cfc6b0]">
          Total <b className="tabular-nums text-[#f3e2b4]">{result.card.score.toFixed(1)}</b> out of 100
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="lgw-label">Stress test</h3>
        <p className="text-[14px] leading-6 text-[#cfc6b0]">{result.stress.message}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[300px] text-[13px]">
            <caption className="sr-only">Base and stressed results per unit, in {cur}</caption>
            <thead>
              <tr className="text-left text-[#9c968a]">
                <th scope="col" className="pb-2 font-medium">Per unit ({cur})</th>
                <th scope="col" className="pb-2 text-right font-medium">Base</th>
                <th scope="col" className="pb-2 text-right font-medium">Stressed</th>
              </tr>
            </thead>
            <tbody className="tabular-nums text-[#ece6d6]">
              <Row label="Shipping" a={formatMoney(result.base.shippingCost, cur)} b={formatMoney(result.stress.result.shippingCost, cur)} />
              <Row label="Exchange rate" a={formatRate(result.base.exchangeRate)} b={formatRate(result.stress.result.exchangeRate)} />
              <Row label="Net profit" a={formatMoney(result.base.netProfit, cur)} b={formatMoney(result.stress.result.netProfit, cur)} />
              <Row label="Unit margin" a={`${result.base.profitMarginPercent.toFixed(2)}%`} b={`${result.stress.result.profitMarginPercent.toFixed(2)}%`} />
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="lgw-label">Limits</h3>
        {result.limits.length === 0 && <p className="lgw-small">No limits apply: the tier comes straight from the score.</p>}
        {lowered.length > 0 && <p className="lgw-small">Applied above.</p>}
        {other.map((l) => (
          <p key={l.key} className="lgw-small">
            {l.message}
          </p>
        ))}
        {!result.estimated && <p className="lgw-small">You confirmed these figures are real, so no estimate limit applies.</p>}
      </section>
    </div>
  )
}

function Row({ label, a, b }: { label: string; a: string; b: string }) {
  return (
    <tr className="border-t border-[rgba(236,230,214,0.08)]">
      <th scope="row" className="py-2 text-left font-normal text-[#cfc6b0]">
        {label}
      </th>
      <td className="py-2 text-right">{a}</td>
      <td className="py-2 text-right">{b}</td>
    </tr>
  )
}

function FiguresUsed({ result }: { result: ForgeResponse }) {
  const { inputs, sourceCurrency: src, targetCurrency: tgt } = result
  const rate =
    src === tgt
      ? "Same currency"
      : result.exchangeRateQuote === "source_per_target"
        ? `1 ${tgt} = ${formatRate(inputs.exchangeRate)} ${src}`
        : `1 ${src} = ${formatRate(inputs.exchangeRate)} ${tgt}`
  return (
    <details className="lgw-panel group px-5 py-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold text-[#ece6d6]">
        Figures used
        <ChevronIcon className="h-4 w-4 text-[#e9c877] transition-transform group-open:rotate-180" />
      </summary>
      <dl className="lgw-dl mt-4">
        <dt>Product cost</dt>
        <dd>{formatMoney(inputs.productCost, src)}</dd>
        <dt>Other fixed costs</dt>
        <dd>{formatMoney(inputs.otherFixedCosts, src)}</dd>
        <dt>Shipping cost</dt>
        <dd>{formatMoney(inputs.shippingCost, tgt)}</dd>
        <dt>Selling price</dt>
        <dd>{formatMoney(inputs.sellingPrice, tgt)}</dd>
        <dt>Platform fee</dt>
        <dd>{inputs.platformFeePercent}%</dd>
        <dt>Payment fee</dt>
        <dd>{inputs.paymentFeePercent}%</dd>
        <dt>Exchange rate</dt>
        <dd>{rate}</dd>
        <dt>Source</dt>
        <dd>{result.inputSource === "saved" ? "Saved analysis" : result.inputSource === "demo" ? "Demo figures" : "Entered here"}</dd>
      </dl>
    </details>
  )
}
