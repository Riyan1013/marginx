"use client"

/**
 * Market Legends on the MarginX dashboard: a doorway into the card world with
 * the latest cards from this browser's collection. Read-only: it shows stored
 * cards and never forges, recalculates or requests artwork.
 */

import Link from "next/link"
import { cinzel } from "@/lib/legends/fonts"
import { destinationOf } from "@/lib/legends/destinations"
import { cardData } from "@/lib/legends/forge"
import { type LegendRecord, shownImageId, useCollection, useImageUrl } from "@/lib/legends/store"
import { LegendCard } from "./legend-card"
import { LegendsNavIcon } from "./nav-icon"
import { CardBack, TIER_LABEL, TIER_ORDER, TierDot } from "./world/world-ui"
import "./legends.css"
import "./world/world.css"

const GOLD_BUTTON =
  "inline-flex items-center gap-2 rounded-full bg-gradient-to-b from-[#f6e2a4] to-[#c99a3e] px-5 py-2.5 text-sm font-semibold text-[#1a1306] " +
  "shadow-[0_10px_28px_-10px_rgba(233,200,119,0.8),inset_0_1px_0_rgba(255,255,255,0.45)] transition-[filter,transform] duration-150 " +
  "hover:brightness-110 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e9c877] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a10]"

const QUIET_BUTTON =
  "inline-flex items-center gap-2 rounded-full border border-[#e9c877]/30 px-5 py-2.5 text-sm font-semibold text-[#f3e2b4] transition-colors duration-150 " +
  "hover:border-[#e9c877]/60 hover:bg-[#e9c877]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e9c877]"

/** Fan positions, front card last so it sits on top. */
const FAN = [
  "translate-x-[-58%] -rotate-[11deg] scale-[0.86] opacity-90",
  "translate-x-[58%] rotate-[11deg] scale-[0.86] opacity-90",
  "translate-x-0 rotate-0 scale-100",
]

function FanCard({ record, slot }: { record: LegendRecord; slot: string }) {
  const art = useImageUrl(shownImageId(record))
  return (
    <div className={`absolute left-1/2 top-1/2 -ml-[70px] -mt-[98px] transition-transform duration-300 ${slot}`}>
      <LegendCard
        data={cardData(record)}
        category={record.category}
        art={art}
        accent={destinationOf(record.market).accent}
        interactive={false}
      />
    </div>
  )
}

function Fan({ cards }: { cards: readonly LegendRecord[] | null }) {
  const shown = cards?.slice(0, 3) ?? []
  // Oldest of the three first, so the newest lands in the front slot.
  const ordered = [...shown].reverse()
  const slots = FAN.slice(FAN.length - Math.max(ordered.length, 1))
  return (
    <div className="lgd-fan relative h-[230px] w-[320px] max-sm:scale-90" aria-hidden="true">
      <span className="absolute left-1/2 top-1/2 h-40 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e9c877]/20 blur-3xl" />
      {ordered.length === 0
        ? FAN.map((slot) => (
            <div key={slot} className={`absolute left-1/2 top-1/2 -ml-[65px] -mt-[91px] ${slot}`}>
              <CardBack width={130} />
            </div>
          ))
        : ordered.map((record, i) => <FanCard key={record.id} record={record} slot={slots[i]} />)}
    </div>
  )
}

export function LegendsDashboardPanel() {
  const collection = useCollection()
  const cards = collection.status === "ready" ? collection.cards : null
  const latest = cards?.[0]
  const counts = cards
    ? TIER_ORDER.map((tier) => ({ tier, n: cards.filter((c) => c.result.card.tier === tier).length })).filter((c) => c.n > 0)
    : []

  return (
    <section
      aria-labelledby="legends-panel-title"
      className={`${cinzel.variable} relative overflow-hidden rounded-card border border-[#e9c877]/20 bg-[#0a0a10] px-6 py-7 sm:px-8`}
    >
      {/* Night sky: a warm glow behind the cards, a violet haze, and faint stars. */}
      <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-80 w-[28rem] rounded-full bg-[#e9c877]/10 blur-3xl" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-16 h-72 w-96 rounded-full bg-[#7c5cff]/10 blur-3xl" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-50 [background-image:radial-gradient(1px_1px_at_12%_22%,#fff8_50%,transparent_51%),radial-gradient(1px_1px_at_38%_78%,#fff6_50%,transparent_51%),radial-gradient(1.5px_1.5px_at_64%_18%,#f3e2b4aa_50%,transparent_51%),radial-gradient(1px_1px_at_86%_64%,#fff7_50%,transparent_51%),radial-gradient(1px_1px_at_52%_46%,#fff5_50%,transparent_51%)]"
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#e9c877]/60 to-transparent" />

      <div className="relative grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex flex-col items-start gap-4">
          <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e9c877]">
            <LegendsNavIcon className="h-4 w-4" />
            Market Legends
          </p>
          <h2
            id="legends-panel-title"
            className="lg-serif bg-gradient-to-b from-[#fbf0cf] to-[#d9b25f] bg-clip-text text-[26px] font-bold leading-tight text-transparent sm:text-[30px]"
          >
            Turn your pricing into legends
          </h2>
          <p className="max-w-[54ch] text-sm leading-6 text-[#b9b2a0]">
            Forge a collectible card from any saved analysis. The engine stress-tests the margin and grades it from
            Common to Legendary, with AI artwork for your product.
          </p>

          {latest ? (
            <div className="flex flex-col gap-2.5">
              <p className="text-[13px] text-[#d8d0bb]">
                <span className="text-[#8f8878]">Latest card:</span>{" "}
                <span className="font-semibold text-[#f3e2b4]">{latest.result.card.productName}</span>
                {" · "}
                <span className="inline-flex items-center gap-1.5 align-middle">
                  <TierDot tier={latest.result.card.tier} />
                  {TIER_LABEL[latest.result.card.tier]} {latest.result.card.score.toFixed(1)}
                </span>
              </p>
              <ul className="flex flex-wrap gap-2" aria-label="Cards by tier">
                <li className="rounded-full border border-[#e9c877]/25 bg-[#e9c877]/10 px-2.5 py-1 text-[12px] font-semibold text-[#f3e2b4]">
                  {cards!.length} {cards!.length === 1 ? "card" : "cards"}
                </li>
                {counts.map(({ tier, n }) => (
                  <li
                    key={tier}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[12px] text-[#d8d0bb]"
                  >
                    <TierDot tier={tier} />
                    {TIER_LABEL[tier]} {n}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            collection.status !== "loading" && (
              <p className="text-[13px] text-[#8f8878]">Your collection is empty. Your first card is one click away.</p>
            )
          )}

          <div className="mt-1 flex flex-wrap items-center gap-3">
            <Link href="/legends/forge" className={GOLD_BUTTON}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2l2.4 6.9L21 11l-6.6 2.1L12 20l-2.4-6.9L3 11l6.6-2.1z" />
              </svg>
              Forge a card
            </Link>
            <Link href={latest ? "/legends/collection" : "/legends"} className={QUIET_BUTTON}>
              {latest ? "Open collection" : "Enter Market Legends"}
            </Link>
          </div>
        </div>

        <div className="flex justify-center md:justify-end">
          <Fan cards={cards} />
        </div>
      </div>
    </section>
  )
}
