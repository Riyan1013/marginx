"use client"

/**
 * Market Legends on the dashboard: the latest cards from this browser and the way to
 * the next one. Read-only: it shows stored cards and never forges, recalculates or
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
    <section aria-labelledby="legends-title" className={`${cinzel.variable} ${styles.case}`}>
      <div className={styles.inside}>
        <div className={styles.hand}>
          {latest
            ? cards.slice(0, TURNS.length).map((record, index) => <SmallCard key={record.id} record={record} index={index} />)
            : TURNS.slice(0, 2).map((turn, index) => (
                <span key={turn} className={styles.card} style={slot(index)}>
                  <CardBack width="var(--card)" />
                </span>
              ))}
        </div>

        <div className={styles.words}>
          <h2 id="legends-title" className={`lg-serif ${styles.title}`}>
            <Link href="/legends" className={`rounded-sm ${FOCUS}`}>
              Market Legends
            </Link>
          </h2>
          {latest ? (
            <p className="text-sm leading-5 text-ink-2">
              <span className="line-clamp-2 break-words font-medium text-ink">{latest.productName}</span>
              <span className="inline-flex items-center gap-1.5">
                <TierDot tier={latest.tier} />
                {TIER_LABEL[latest.tier]}, score {latest.score.toFixed(1)}
              </span>
            </p>
          ) : (
            collection.status !== "loading" && <p className="text-sm leading-5 text-ink-2">Turn a saved analysis into a card.</p>
          )}
        </div>

        <Link href="/legends/forge" className={`${BUTTON} ${styles.forge}`}>
          Forge a card <Icon.ArrowRight />
        </Link>
      </div>
    </section>
  )
}
