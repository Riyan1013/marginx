"use client"

/**
 * One Market Legends card in 3D: tilt, holographic foil, a physical edge,
 * and an optional reveal (crystal charges, cracks, the card flips and settles).
 *
 * Structure (each level is preserve-3d, none sets opacity or filter, so the
 * 3D context is never flattened):
 *   stage (pointer target, CSS vars) > tilt > settle > flipper > edge slices + faces
 */

import { useEffect, useId, useRef } from "react"
import type { LegendCardData } from "@/lib/legends/types"
import { BackArt, CardDefs, FieldBase, FrontOverlay, H, W, WindowScene } from "./card-art"
import { useTilt } from "./use-tilt"

export const REVEAL_MS = 2500

export function LegendCard({
  data,
  revealing = false,
  onRevealEnd,
}: {
  data: LegendCardData
  revealing?: boolean
  onRevealEnd?: () => void
}) {
  const p = `lg${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const stage = useRef<HTMLDivElement>(null)
  useTilt(stage, !revealing)

  // The CSS animation is the timeline; this timer only reports the end (and
  // still fires when reduced motion shortens the animation).
  useEffect(() => {
    if (!revealing) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const timer = window.setTimeout(() => onRevealEnd?.(), reduce ? 350 : REVEAL_MS)
    return () => window.clearTimeout(timer)
  }, [revealing, onRevealEnd])

  const summary = `${data.tierLabel} card for ${data.productName}, ${data.destination}. Score ${data.score.toFixed(1)} out of 100. Unit margin ${data.unitMarginPercent.toFixed(1)}%, before overheads and income tax. Margin after stress ${data.stressedMarginPercent.toFixed(1)}%. Freight ${data.freightSharePercent.toFixed(1)}% of the selling price.${data.sample ? " Sample data, not an engine result." : ""}`

  return (
    <div ref={stage} className={`lg-stage tier-${data.tier}${revealing ? " is-revealing" : ""}`} role="img" aria-label={summary}>
      <CardDefs p={p} />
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
                <FieldBase p={p} />
                <WindowScene p={p} />
              </svg>
              <div className="lg-foil">
                <div className="lg-holo" />
                <div className="lg-glints" />
              </div>
              <svg className="lg-layer" viewBox={`0 0 ${W} ${H}`}>
                <FrontOverlay p={p} data={data} />
              </svg>
              <div className="lg-glare" />
              <div className="lg-sweep" />
            </div>
            <div className="lg-face lg-back" aria-hidden="true">
              <svg className="lg-layer" viewBox={`0 0 ${W} ${H}`}>
                <BackArt p={p} />
              </svg>
              <div className="lg-glare" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
