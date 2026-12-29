"use client"

/**
 * Market Legends on the dashboard: a slim strip with the latest cards from this
 * browser. Read-only: it shows stored cards and never forges, recalculates or
 * requests artwork.
 */

import Link from "next/link"
import type { CSSProperties } from "react"
import { Icon } from "@/components/studio/ui"
import { destinationOf } from "@/lib/legends/destinations"
import { cinzel } from "@/lib/legends/fonts"
import { cardData } from "@/lib/legends/forge"
import { type LegendRecord, shownImageId, useCollection, useImageUrl } from "@/lib/legends/store"
import styles from "./dashboard-panel.module.css"
import { LegendCard } from "./legend-card"
import { CardBack, TIER_LABEL, TierDot } from "./world/world-ui"
import "./legends.css"
import "./world/world.css"

/** The newest card lies in front, on the left. */
const TURNS = ["-4deg", "3deg", "9deg"]
const slot = (index: number) => ({ "--turn": TURNS[index], zIndex: TURNS.length - index }) as CSSProperties

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a9c4f8]"
const BUTTON = `inline-flex items-center gap-1.5 whitespace-nowrap rounded-input px-3.5 py-2 text-sm font-semibold transition-colors duration-150 ${FOCUS}`

function SmallCard({ record, index }: { record: LegendRecord; index: number }) {
  const art = useImageUrl(shownImageId(record))
  const { productName, tier, score } = record.result.card
  return (
    <Link
      href={`/legends/card/${encodeURIComponent(record.id)}`}
      aria-label={`${productName}, ${TIER_LABEL[tier]}, score ${score.toFixed(1)}. Open card`}
      className={styles.card}
      style={slot(index)}
    >
      <LegendCard data={cardData(record)} category={record.category} art={art} accent={destinationOf(record.market).accent} interactive={false} />
    </Link>
  )
}

export function LegendsDashboardPanel() {
  const collection = useCollection()
  const { cards } = collection
  const latest = cards[0]?.result.card
  return (
    <section
      aria-labelledby="legends-title"
      className={`${cinzel.variable} ${styles.strip} @container px-4 sm:px-6`}
    >
      <div className="flex flex-wrap items-center gap-x-4 @xl:flex-nowrap @xl:gap-x-6">
        <div className={styles.hand}>
          {latest
            ? cards.slice(0, TURNS.length).map((record, index) => <SmallCard key={record.id} record={record} index={index} />)
            : TURNS.slice(0, 2).map((turn, index) => (
                <span key={turn} className={styles.card} style={slot(index)}>
                  <CardBack width="var(--card)" />
                </span>
              ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id="legends-title" className="lg-serif text-base font-bold leading-6 @xl:text-lg text-[#f3e2b4]">
            Market Legends
          </h2>
          {latest ? (
            <p className="text-sm leading-5 text-ink-2">
              <span className="line-clamp-2 text-ink">{latest.productName}</span>
              <span className="inline-flex items-center gap-1.5">
                <TierDot tier={latest.tier} />
                {TIER_LABEL[latest.tier]}, score {latest.score.toFixed(1)}
              </span>
            </p>
          ) : (
            collection.status !== "loading" && <p className="text-sm leading-5 text-ink-2">Turn a saved analysis into a card.</p>
          )}
        </div>

        <div className="flex w-full flex-wrap gap-2 border-t border-[#e9c877]/15 py-3 @xl:w-auto @xl:border-0">
          {latest && (
            <Link href="/legends/collection" className={`${BUTTON} text-[#f3e2b4] hover:bg-[#e9c877]/10`}>
              {cards.length === 1 ? "Open collection" : `See all ${cards.length} cards`}
            </Link>
          )}
          <Link href="/legends/forge" className={`${BUTTON} border border-[#e9c877]/40 bg-[#e9c877]/10 text-[#f3e2b4] hover:border-[#e9c877]/70`}>
            Forge a card <Icon.ArrowRight />
          </Link>
        </div>
      </div>
    </section>
  )
}
