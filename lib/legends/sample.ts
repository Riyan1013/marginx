import type { LegendCardData } from "./types"

/**
 * SAMPLE DATA for the design preview. Not an engine result. It is Legendary
 * only as a labelled design sample: real cards always follow the estimate rule.
 *
 * Chosen so it would score Legendary under the approved rules (v1):
 *   margin after stress 15.7% -> 43.75 of 43.75 (full at 15%)
 *   unit margin 22%           -> 33.00 of 37.5  (22/25 x 37.5)
 *   freight share 6%          -> 18.75 of 18.75 (full at 10% or less)
 *   total 95.5, and margin after stress is at least 8%.
 */
export const SAMPLE_LEGENDARY: LegendCardData = {
  productName: "Hand-loomed Silk Scarf",
  destination: "United Kingdom",
  tier: "legendary",
  tierLabel: "Legendary",
  score: 95.5,
  unitMarginPercent: 22,
  stressedMarginPercent: 15.7,
  freightSharePercent: 6,
  sample: true,
}
