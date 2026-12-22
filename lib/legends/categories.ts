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
