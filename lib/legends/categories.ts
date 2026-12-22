/** Product categories for card artwork. Same keys as the backend (finance/legends/artwork.py). */

export const CATEGORIES = [
  { key: "leather_fashion", label: "Leather and Fashion" },
  { key: "textiles", label: "Textiles" },
  { key: "food_spices", label: "Food and Spices" },
  { key: "electronics", label: "Electronics" },
  { key: "handicrafts_home", label: "Handicrafts and Home" },
  { key: "general_trade", label: "General Trade" },
] as const

export type CategoryKey = (typeof CATEGORIES)[number]["key"]

export function categoryLabel(key: string): string {
  return CATEGORIES.find((c) => c.key === key)?.label ?? "General Trade"
}

export function isCategory(value: unknown): value is CategoryKey {
  return typeof value === "string" && CATEGORIES.some((c) => c.key === value)
}

const HINTS: [CategoryKey, RegExp][] = [
  ["leather_fashion", /leather|wallet|bag|belt|shoe|boot|jacket|purse|handbag|sandal/i],
  ["textiles", /silk|scarf|cotton|linen|wool|shawl|saree|sari|fabric|textile|rug|carpet|towel|cushion|shirt|dress/i],
  ["food_spices", /spice|saffron|tea|coffee|pepper|masala|chutney|honey|cardamom|turmeric|rice|snack|sauce/i],
  ["electronics", /earbud|headphone|phone|charger|cable|speaker|electronic|watch|camera|laptop|led|battery/i],
  ["handicrafts_home", /vase|wood|carv|brass|ceramic|pottery|lamp|candle|decor|basket|bowl|marble|handicraft/i],
]

/** A first guess at the category from a product name; the user can change it. */
export function guessCategory(productName: string): CategoryKey {
  return HINTS.find(([, pattern]) => pattern.test(productName))?.[0] ?? "general_trade"
}
