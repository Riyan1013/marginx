"use client"

/**
 * Market Legends home: the latest card, the collection count and a large Forge
 * button, followed by a short guide to what Market Legends is for.
 */

import Link from "next/link"
import { cardData } from "@/lib/legends/forge"
import { destinationOf } from "@/lib/legends/destinations"
import { type LegendRecord, isPersistent, shownImageId, useCollection, useImageUrl } from "@/lib/legends/store"
import { LegendCard } from "../legend-card"
import { HomeGuide } from "./home-guide"
import { CardBack, Notice, TIER_LABEL, TIER_ORDER, TierDot, formatDate } from "./world-ui"

export function LegendsHome() {
  const collection = useCollection()

  if (collection.status === "loading") {
    return (
      <div className="flex flex-col items-center gap-6 py-10" aria-busy="true">
        <CardBack width={240} loading />
        <p className="lgw-small">Opening your collection…</p>
      </div>
    )
  }

  const cards = collection.cards
  const latest = cards[0]

  return (
    <div className="flex flex-col gap-10">
      {collection.status === "error" && (
        <Notice tone="error" title="Your collection couldn't be opened">
          This browser refused access to its storage. You can still forge cards, but they won&apos;t be kept.
        </Notice>
      )}
      {!isPersistent() && collection.status === "ready" && (
        <Notice tone="info" title="Cards last until you close this tab">
          This browser doesn&apos;t allow saved storage here (for example, in some private windows).
        </Notice>
      )}
      {latest ? <WithCards latest={latest} cards={cards} /> : <Empty />}
      <HomeGuide action={<ForgeButton />} />
    </div>
  )
}

function ForgeButton() {
  return (
    <Link href="/legends/forge" className="lgw-forge">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2l2.4 6.2L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.6-.8z" />
      </svg>
      Forge a card
    </Link>
  )
}

function Empty() {
  return (
    <section className="grid items-center gap-10 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-16 md:py-10">
      <div className="lgw-rise order-2 flex flex-col items-center gap-5 text-center md:order-1 md:items-start md:text-left">
        <p className="lgw-eyebrow">Market Legends</p>
        <h1 className="lgw-title lg-serif">Turn your pricing into legends</h1>
        <p className="lgw-lead max-w-[46ch]">
          Forge a collectible card from a product&apos;s real figures. The MarginX engine tests its margin under pressure and
          grades it from Common to Legendary.
        </p>
        <div className="mt-2">
          <ForgeButton />
        </div>
        <p className="lgw-small max-w-[52ch]">
          Your collection is empty. Start from an analysis you saved in Scenario Studio, or type the figures in.{" "}
          <a href="#lgw-what" className="lgw-link">
            What is this for?
          </a>
        </p>
        <TierLadder />
      </div>
      <div className="order-1 flex justify-center md:order-2">
        <CardBack width="min(300px, 50vw)" className="lgw-float" />
      </div>
    </section>
  )
}

function TierLadder() {
  return (
    <ul className="mt-2 flex flex-wrap justify-center gap-2 md:justify-start" aria-label="Tiers, highest first">
      {TIER_ORDER.map((tier) => (
        <li key={tier} className="lgw-pill">
          <TierDot tier={tier} />
          {TIER_LABEL[tier]}
        </li>
      ))}
    </ul>
  )
}

function WithCards({ latest, cards }: { latest: LegendRecord; cards: readonly LegendRecord[] }) {
  const art = useImageUrl(shownImageId(latest))
  const counts = TIER_ORDER.map((tier) => ({ tier, n: cards.filter((c) => c.result.card.tier === tier).length })).filter((c) => c.n > 0)
  const data = cardData(latest)
  return (
    <section className="grid items-center gap-7 md:grid-cols-[auto_minmax(0,1fr)] md:gap-16">
      <div className="lgw-home-card flex justify-center pt-2">
        <Link href={`/legends/card/${latest.id}`} className="rounded-[22px]" aria-label={`Open ${data.productName}`}>
          <LegendCard data={data} category={latest.category} art={art} accent={destinationOf(latest.market).accent} />
        </Link>
      </div>
      <div className="lgw-rise flex flex-col items-center gap-6 text-center md:items-start md:text-left">
        <div className="order-1 flex flex-col gap-2">
          <p className="lgw-eyebrow">Latest card · {formatDate(latest.createdAt)}</p>
          <h1 className="lgw-title lg-serif">{data.productName}</h1>
          <p className="lgw-lead">
            {data.tierLabel}, score {data.score.toFixed(1)} out of 100{data.estimated ? " · estimated figures" : ""}.{" "}
            <Link href={`/legends/card/${latest.id}`} className="lgw-link">
              See why
            </Link>
          </p>
        </div>
        <div className="lgw-divider order-3 w-full max-w-md md:order-2" />
        <div className="order-4 flex flex-col gap-3 md:order-3">
          <p className="text-[15px] text-[#ece6d6]">
            <span className="lg-serif text-[28px] font-bold text-[#f3e2b4]">{cards.length}</span>{" "}
            {cards.length === 1 ? "card" : "cards"} in your collection
          </p>
          <ul className="flex flex-wrap justify-center gap-2 md:justify-start" aria-label="Cards by tier">
            {counts.map(({ tier, n }) => (
              <li key={tier} className="lgw-pill">
                <TierDot tier={tier} />
                {n} {TIER_LABEL[tier]}
              </li>
            ))}
          </ul>
        </div>
        <div className="order-2 flex flex-col items-center gap-4 sm:flex-row md:order-4 md:mt-2 md:items-center">
          <ForgeButton />
          <Link href="/legends/collection" className="lgw-btn is-quiet">
            Open collection
          </Link>
        </div>
      </div>
    </section>
  )
}
