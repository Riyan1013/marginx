"use client"

/**
 * Stage 4 Part A design preview: all six tier frames (with the built-in
 * category emblems) and five real AI artworks, on SAMPLE data. One featured
 * card runs the full effects; the thumbnails are static. Development only
 * (the page returns 404 in production).
 */

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { CATEGORIES } from "@/lib/legends/categories"
import { cinzel } from "@/lib/legends/fonts"
import { SAMPLE_CARDS, type SampleCard } from "@/lib/legends/sample"
import { LegendCard } from "./legend-card"
import "./legends.css"

type Featured = { card: SampleCard; withArt: boolean }

const categoryLabel = (key: string) => CATEGORIES.find((c) => c.key === key)?.label ?? key

export function LegendsPreview() {
  const legendary = SAMPLE_CARDS.find((c) => c.key === "legendary")!
  const [featured, setFeatured] = useState<Featured>({ card: legendary, withArt: true })
  const [revealing, setRevealing] = useState(true)
  const end = useCallback(() => setRevealing(false), [])

  // Escape skips the reveal.
  useEffect(() => {
    if (!revealing) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRevealing(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [revealing])

  const feature = (card: SampleCard, withArt: boolean) => {
    setFeatured({ card, withArt })
    setRevealing(false)
    document.getElementById("lg-featured")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const art = featured.withArt ? featured.card.art : undefined
  const withArt = SAMPLE_CARDS.filter((c) => c.art)

  return (
    <main className={`${cinzel.variable} lg-root`}>
      <header className="flex items-center justify-between gap-4 px-5 pt-5 sm:px-8">
        <Link href="/" className="text-[13px] font-medium text-[#cdbf9c] hover:text-[#f3e2b4] focus-visible:outline-2 focus-visible:outline-[#5ff0e2]">
          ← Back to MarginX
        </Link>
        <span className="rounded-full border border-[#e9c877]/40 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e9c877]">
          Sample data
        </span>
      </header>

      <div className="flex flex-col items-center px-5 pt-3 text-center">
        <p className="lg-serif text-[13px] font-bold uppercase tracking-[0.32em] text-[#e9c877]">Market Legends</p>
        <h1 className="lg-serif mt-1 text-xl font-semibold text-[#f6ecd2] sm:text-2xl">Frames and artwork preview</h1>
      </div>

      <section id="lg-featured" aria-label="Featured card" className="flex scroll-mt-4 flex-col items-center px-4 pb-2 pt-6">
        <div onClick={() => revealing && setRevealing(false)} className="cursor-pointer">
          <LegendCard data={featured.card.data} category={featured.card.category} art={art} revealing={revealing} onRevealEnd={end} />
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2 text-[12px]">
          <span className="lg-chip">{featured.card.data.tierLabel}</span>
          <span className="lg-chip">{categoryLabel(featured.card.category)}</span>
          <span className="lg-chip">{art ? "AI-generated artwork" : "Built-in emblem"}</span>
        </div>
        <div className="mt-4">
          {revealing ? (
            <button type="button" className="lg-button" onClick={() => setRevealing(false)}>
              Skip reveal
            </button>
          ) : (
            <button type="button" className="lg-button lg-fade-in" onClick={() => setRevealing(true)}>
              Replay reveal
            </button>
          )}
        </div>
      </section>

      <Gallery
        title="Six frames"
        note="Each tier with its built-in category emblem, the fallback whenever AI artwork is missing or fails."
        cards={SAMPLE_CARDS}
        withArt={false}
        featured={featured}
        onPick={feature}
      />
      <Gallery
        title="AI artwork"
        note="Five real images from Cloudflare Workers AI (flux-1-schnell), placed in the window of each tier's frame."
        cards={withArt}
        withArt
        featured={featured}
        onPick={feature}
      />

      <footer className="px-5 pb-10 pt-4 text-center">
        <p className="mx-auto max-w-xl text-[12px] leading-5 text-[#9c968a]">
          Design preview with sample figures, not your products. Pick any card to view it large, then move your mouse over it, or drag it on a touch screen, to tilt it.
        </p>
      </footer>
    </main>
  )
}

function Gallery({
  title,
  note,
  cards,
  withArt,
  featured,
  onPick,
}: {
  title: string
  note: string
  cards: SampleCard[]
  withArt: boolean
  featured: Featured
  onPick: (card: SampleCard, withArt: boolean) => void
}) {
  return (
    <section aria-label={title} className="mx-auto max-w-[1320px] px-4 pt-12 sm:px-8">
      <h2 className="lg-serif text-center text-lg font-semibold text-[#f6ecd2]">{title}</h2>
      <p className="mx-auto mt-1 max-w-xl text-center text-[13px] leading-5 text-[#9c968a]">{note}</p>
      <ul className="lg-gallery mt-6">
        {cards.map((card) => {
          const active = featured.card.key === card.key && featured.withArt === withArt
          return (
            <li key={card.key}>
              <button
                type="button"
                className="lg-thumb"
                aria-pressed={active}
                aria-label={`View the ${card.data.tierLabel} card large${withArt ? ", with AI artwork" : ""}`}
                onClick={() => onPick(card, withArt)}
              >
                <LegendCard data={card.data} category={card.category} art={withArt ? card.art : undefined} interactive={false} />
                <span className="lg-thumb-label">
                  <span className="lg-serif">{card.data.tierLabel}</span>
                  <span>{withArt ? card.data.productName : categoryLabel(card.category)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
