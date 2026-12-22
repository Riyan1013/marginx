"use client"

/**
 * One Market Legends card in 3D: tilt, holographic foil, a physical edge,
 * and an optional reveal (crystal charges, cracks, the card flips and settles).
 *
 * Structure (each level is preserve-3d, none sets opacity or filter, so the
 * 3D context is never flattened):
 *   stage (pointer target, CSS vars) > tilt > settle > flipper > edge slices + faces
 *
 * The window shows the category emblem at once and fades the AI artwork in
 * when (and if) it loads, so the artwork never delays the card.
 */

import { type CSSProperties, useEffect, useId, useRef, useState } from "react"
import type { CategoryKey } from "@/lib/legends/categories"
import type { LegendCardData } from "@/lib/legends/types"
import { BackArt, CardDefs, FieldBase, FrontOverlay, H, W, WindowArt } from "./card-art"
import { TIER_THEMES } from "./tier-themes"
import { useTilt } from "./use-tilt"

export const REVEAL_MS = 2500

export function LegendCard({
  data,
  category,
  art,
  revealing = false,
  interactive = true,
  accent,
  onRevealEnd,
  onArtError,
}: {
  data: LegendCardData
  category: CategoryKey
  /** Artwork URL (blob:, data: or a path). Omit or null to show the emblem. */
  art?: string | null
  revealing?: boolean
  /** Tilt and moving foil. Turn off for grid thumbnails: one live card at a time. */
  interactive?: boolean
  /** Destination-market accent colour (presentation only). */
  accent?: string
  onRevealEnd?: () => void
  onArtError?: () => void
}) {
  const p = `lg${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const stage = useRef<HTMLDivElement>(null)
  useTilt(stage, interactive && !revealing)
  const theme = TIER_THEMES[data.tier]

  // Track which artwork has loaded or failed, so a new URL starts hidden again.
  const [loaded, setLoaded] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const showArt = art && failed !== art ? art : null

  // Preload in the browser rather than relying on the SVG <image> onLoad, which
  // can fire before hydration and be missed. The load event is always async.
  useEffect(() => {
    if (!art) return
    let live = true
    const img = new Image()
    img.onload = () => live && setLoaded(art)
    img.onerror = () => {
      if (!live) return
      setFailed(art)
      onArtError?.()
    }
    img.src = art
    return () => {
      live = false
    }
  }, [art, onArtError])

  // The CSS animation is the timeline; this timer only reports the end (and
  // still fires when reduced motion shortens the animation).
  useEffect(() => {
    if (!revealing) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const timer = window.setTimeout(() => onRevealEnd?.(), reduce ? 350 : REVEAL_MS)
    return () => window.clearTimeout(timer)
  }, [revealing, onRevealEnd])

  const summary = `${data.tierLabel} card for ${data.productName}, ${data.destination}. Score ${data.score.toFixed(1)} out of 100. Unit margin ${data.unitMarginPercent.toFixed(1)}%, before overheads and income tax. Margin after stress ${data.stressedMarginPercent.toFixed(1)}%. Freight ${data.freightSharePercent.toFixed(1)}% of the selling price.${data.sample ? " Sample data, not an engine result." : ""}${data.estimated ? " Estimated figures." : ""}${showArt && loaded === showArt ? " AI-generated artwork." : ""}`

  return (
    <div
      ref={stage}
      className={`lg-stage tier-${data.tier}${revealing ? " is-revealing" : ""}${interactive ? "" : " is-static"}`}
      role="img"
      aria-label={summary}
      style={accent ? ({ "--mk": accent } as CSSProperties) : undefined}
    >
      <CardDefs p={p} t={theme} />
      <CardDefs p={`${p}b`} t={TIER_THEMES.legendary} />
      {accent && <div className="lg-accent" aria-hidden="true" />}
      <div className="lg-burst" aria-hidden="true" />
      <div className="lg-shadow" aria-hidden="true" />
      <div className="lg-tilt">
        <div className="lg-settle">
          <div className="lg-flipper">
            {[-2, -1, 0, 1].map((z) => (
              <div key={z} className="lg-edge" style={{ transform: `translateZ(${z}px)` }} aria-hidden="true" />
            ))}
            <div className="lg-face lg-front" aria-hidden="true">
              <svg className="lg-layer" viewBox={`0 0 ${W} ${H}`}>
                <FieldBase p={p} t={theme} />
                <WindowArt
                  p={p}
                  t={theme}
                  category={category}
                  art={showArt}
                  artReady={!!showArt && loaded === showArt}
                />
              </svg>
              <div className="lg-foil">
                <div className="lg-holo" />
                <div className="lg-glints" />
              </div>
              <svg className="lg-layer" viewBox={`0 0 ${W} ${H}`}>
                <FrontOverlay p={p} t={theme} data={data} accent={accent} />
              </svg>
              <div className="lg-glare" />
              <div className="lg-sweep" />
            </div>
            <div className="lg-face lg-back" aria-hidden="true">
              <svg className="lg-layer" viewBox={`0 0 ${W} ${H}`}>
                <BackArt p={`${p}b`} t={TIER_THEMES.legendary} />
              </svg>
              <div className="lg-glare" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
