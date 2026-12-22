"use client"

/**
 * Stage 2 design preview: one Legendary card on a dark stage, with SAMPLE
 * data. Development only (the page returns 404 in production).
 */

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { cinzel } from "@/lib/legends/fonts"
import { SAMPLE_LEGENDARY } from "@/lib/legends/sample"
import { LegendCard } from "./legend-card"
import "./legends.css"

export function LegendsPreview() {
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

  return (
    <main className={`${cinzel.variable} lg-root flex flex-col`}>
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
        <h1 className="lg-serif mt-1 text-xl font-semibold text-[#f6ecd2] sm:text-2xl">Legendary card preview</h1>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 pb-4 pt-6">
        <div
          onClick={() => revealing && setRevealing(false)}
          className="cursor-pointer"
        >
          <LegendCard data={SAMPLE_LEGENDARY} revealing={revealing} onRevealEnd={end} />
        </div>
      </div>

      <footer className="flex flex-col items-center gap-3 px-5 pb-8 text-center">
        {revealing ? (
          <button type="button" className="lg-button" onClick={() => setRevealing(false)}>
            Skip reveal
          </button>
        ) : (
          <button type="button" className="lg-button lg-fade-in" onClick={() => setRevealing(true)}>
            Replay reveal
          </button>
        )}
        <p className="max-w-md text-[12px] leading-5 text-[#9c968a]">
          Design preview with sample figures, not engine results. Move your mouse over the card, or drag it on a touch screen, to tilt it.
        </p>
      </footer>
    </main>
  )
}
