"use client"

/** Market Legends on the dashboard: a slim way in. Read-only: it only counts the cards in this browser. */

import Link from "next/link"
import { Icon } from "@/components/studio/ui"
import { useCollection } from "@/lib/legends/store"
import { LegendsNavIcon } from "./nav-icon"

export function LegendsDashboardPanel() {
  const collection = useCollection()
  const cards = collection.status === "ready" ? collection.cards.length : null
  return (
    <Link
      href="/legends"
      className="group flex items-center gap-3 rounded-card border border-[#e9c877]/20 bg-gradient-to-r from-[#e9c877]/[0.08] to-transparent px-4 py-3 transition-colors duration-150 hover:border-[#e9c877]/45 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#a9c4f8] sm:px-6"
    >
      <LegendsNavIcon className="h-5 w-5 shrink-0 text-[#e9c877]" />
      <span className="min-w-0 text-sm leading-5">
        <span className="font-semibold text-[#f3e2b4]">Market Legends</span>{" "}
        <span className="text-ink-2">
          {cards === null ? "" : cards === 0 ? "Turn a saved analysis into a card" : `${cards} ${cards === 1 ? "card" : "cards"} in your collection`}
        </span>
      </span>
      <Icon.ArrowRight className="ml-auto shrink-0 text-[#e9c877]" />
    </Link>
  )
}
