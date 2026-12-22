"use client"

/** Collection: every card in this browser, filterable by tier, with delete. */

import Link from "next/link"
import { useState } from "react"
import { clearArtJob } from "@/lib/legends/art"
import { destinationOf } from "@/lib/legends/destinations"
import { cardData } from "@/lib/legends/forge"
import { type LegendRecord, deleteCard, shownImageId, useCollection, useImageUrl } from "@/lib/legends/store"
import type { LegendTier } from "@/lib/legends/types"
import { LegendCard } from "../legend-card"
import { CardBack, ConfirmDialog, Notice, TIER_LABEL, TIER_ORDER, TierDot, TrashIcon, formatDate } from "./world-ui"

export function Collection() {
  const collection = useCollection()
  const [filter, setFilter] = useState<LegendTier | "all">("all")
  const [pending, setPending] = useState<LegendRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)

  if (collection.status === "loading") {
    return (
      <div className="flex flex-col items-center gap-6 py-10" aria-busy="true">
        <CardBack width={220} loading />
        <p className="lgw-small">Opening your collection…</p>
      </div>
    )
  }

  const cards = collection.cards
  if (cards.length === 0) return <EmptyCollection error={collection.status === "error"} />

  const count = (tier: LegendTier) => cards.filter((c) => c.result.card.tier === tier).length
  const shown = filter === "all" ? cards : cards.filter((c) => c.result.card.tier === filter)

  const remove = async () => {
    if (!pending) return
    setDeleting(true)
    try {
      await deleteCard(pending.id)
      clearArtJob(pending.id)
      setFailed(false)
    } catch {
      setFailed(true)
    }
    setDeleting(false)
    setPending(null)
  }

  return (
    <div className="flex flex-col gap-7">
      <header className="flex flex-col items-center gap-2 text-center sm:flex-row sm:items-end sm:justify-between sm:text-left">
        <div className="flex flex-col gap-2">
          <p className="lgw-eyebrow">Your collection</p>
          <h1 className="lgw-title lg-serif">
            {cards.length} {cards.length === 1 ? "card" : "cards"}
          </h1>
        </div>
        <Link href="/legends/forge" className="lgw-btn">
          Forge a card
        </Link>
      </header>

      <div className="lgw-filters" role="group" aria-label="Filter by tier">
        <button type="button" className="lgw-filter" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
          All <b>{cards.length}</b>
        </button>
        {TIER_ORDER.map((tier) => {
          const n = count(tier)
          return (
            <button key={tier} type="button" className="lgw-filter" aria-pressed={filter === tier} disabled={n === 0} onClick={() => setFilter(tier)}>
              <TierDot tier={tier} />
              {TIER_LABEL[tier]} <b>{n}</b>
            </button>
          )
        })}
      </div>

      {failed && (
        <Notice tone="error" title="That card couldn't be deleted">
          The browser refused the change. Try again.
        </Notice>
      )}

      {shown.length === 0 ? (
        <p className="lgw-lead py-10 text-center">No {filter !== "all" ? TIER_LABEL[filter] : ""} cards yet.</p>
      ) : (
        <ul className="lgw-grid" aria-label="Cards">
          {shown.map((card) => (
            <Tile key={card.id} card={card} onDelete={() => setPending(card)} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={pending !== null}
        title="Delete this card?"
        confirmLabel="Delete card"
        busy={deleting}
        onCancel={() => setPending(null)}
        onConfirm={remove}
      >
        <b className="text-[#ece6d6]">{pending?.result.card.productName}</b> and its artwork will be removed from this browser.
        This can&apos;t be undone.{pending?.analysisId ? " Your saved analysis in Scenario Studio is not affected." : ""}
      </ConfirmDialog>
    </div>
  )
}

function Tile({ card, onDelete }: { card: LegendRecord; onDelete: () => void }) {
  const art = useImageUrl(shownImageId(card))
  const data = cardData(card)
  return (
    <li className="lgw-tile">
      <Link href={`/legends/card/${card.id}`} className="lgw-tile-link" aria-label={`${data.productName}, ${data.tierLabel}, score ${data.score.toFixed(1)}. Open card`}>
        <LegendCard data={data} category={card.category} art={art} accent={destinationOf(card.market).accent} interactive={false} />
        <span className="lgw-tile-meta">
          <span className="lgw-tile-name">{data.productName}</span>
          <span className="lgw-small flex items-center gap-1.5">
            <TierDot tier={data.tier} />
            {data.tierLabel} · {formatDate(card.createdAt)}
          </span>
        </span>
      </Link>
      <button type="button" className="lgw-tile-delete" onClick={onDelete} aria-label={`Delete ${data.productName}`}>
        <TrashIcon />
      </button>
    </li>
  )
}

function EmptyCollection({ error }: { error: boolean }) {
  return (
    <section className="flex flex-col items-center gap-7 py-8 text-center">
      <div className="relative flex items-end justify-center" aria-hidden="true">
        <CardBack width={150} className="-mr-10 -rotate-[10deg] opacity-60" />
        <CardBack width={190} className="lgw-float relative z-10" />
        <CardBack width={150} className="-ml-10 rotate-[10deg] opacity-60" />
      </div>
      <div className="flex flex-col items-center gap-3">
        <p className="lgw-eyebrow">Your collection</p>
        <h1 className="lgw-title lg-serif">The vault is empty</h1>
        <p className="lgw-lead max-w-[46ch]">
          {error
            ? "This browser refused access to its storage, so cards can't be kept here."
            : "Every card you forge is kept here, in this browser. Forge your first one from a saved analysis or fresh figures."}
        </p>
      </div>
      <Link href="/legends/forge" className="lgw-forge">
        Forge a card
      </Link>
    </section>
  )
}
