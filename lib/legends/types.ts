export type LegendTier = "common" | "uncommon" | "rare" | "epic" | "legendary" | "unstable"

/** What one card shows. In real use every figure comes from the backend. */
export interface LegendCardData {
  productName: string
  /** Destination market, e.g. "United Kingdom". */
  destination: string
  tier: LegendTier
  tierLabel: string
  /** 0 to 100, one decimal. */
  score: number
  /** Unit margin, before overheads and income tax (%). */
  unitMarginPercent: number
  /** Unit margin in the stress case (%). */
  stressedMarginPercent: number
  /** Freight as a share of the selling price (%). */
  freightSharePercent: number
  /** True for illustrative data that did not come from the engine. */
  sample?: boolean
}
