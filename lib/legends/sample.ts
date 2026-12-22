import type { CategoryKey } from "./categories"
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

export interface SampleCard {
  key: string
  category: CategoryKey
  data: LegendCardData
  /** AI artwork generated for the preview (Cloudflare flux-1-schnell), if any. */
  art?: string
}

/**
 * One SAMPLE card per tier for the frame preview. Apart from the Legendary
 * design sample above, each figure is the real result of POST
 * /api/v1/legends/forge (rules v1) for the sample inputs in the comment,
 * forged as if the figures were confirmed, rounded to 2 d.p. The inputs are
 * made up to show each tier; they are not real products or prices.
 */
export const SAMPLE_CARDS: SampleCard[] = [
  {
    key: "common",
    category: "general_trade",
    // INR -> USD at 84: product 1150 + other 164 INR, freight 9, price 32 USD, fees 12% + 3%
    data: { productName: "Steel Storage Tins", destination: "USA", tier: "common", tierLabel: "Common", score: 17.1, unitMarginPercent: 7.99, stressedMarginPercent: -8.64, freightSharePercent: 28.12, sample: true },
  },
  {
    key: "uncommon",
    category: "leather_fashion",
    // INR -> EUR at 92: product 1250 + other 193 INR, freight 6.4, price 32 EUR, fees 12% + 3%
    data: { productName: "Brown Leather Wallet", destination: "Europe", tier: "uncommon", tierLabel: "Uncommon", score: 45.2, unitMarginPercent: 15.99, stressedMarginPercent: 3.41, freightSharePercent: 20, sample: true },
    art: "/legends/samples/wallet.jpg",
  },
  {
    key: "rare",
    category: "food_spices",
    // INR -> GBP at 106: product 1400 + other 176 INR, freight 4.48, price 28 GBP, fees 10% + 2.9%
    data: { productName: "Spice Gift Box", destination: "UK", tier: "rare", tierLabel: "Rare", score: 62.3, unitMarginPercent: 18, stressedMarginPercent: 7.21, freightSharePercent: 16, sample: true },
    art: "/legends/samples/spice-box.jpg",
  },
  {
    key: "epic",
    category: "electronics",
    // CNY -> USD at 7.2: product 150 + other 21.6 CNY, freight 3.9, price 39 USD, fees 8% + 2.9%
    data: { productName: "Wireless Earbuds", destination: "USA", tier: "epic", tierLabel: "Epic", score: 74.2, unitMarginPercent: 17.99, stressedMarginPercent: 9.77, freightSharePercent: 10, sample: true },
    art: "/legends/samples/earbuds.jpg",
  },
  {
    key: "legendary",
    category: "textiles",
    data: SAMPLE_LEGENDARY,
    art: "/legends/samples/scarf.jpg",
  },
  {
    key: "unstable",
    category: "handicrafts_home",
    // INR -> USD at 84: product 3200 + other 400 INR, freight 38, price 85 USD, fees 10% + 2.5%
    data: { productName: "Carved Wooden Vase", destination: "Middle East", tier: "unstable", tierLabel: "Unstable", score: 0, unitMarginPercent: -7.63, stressedMarginPercent: -32.63, freightSharePercent: 44.71, sample: true },
    art: "/legends/samples/vase.jpg",
  },
]
