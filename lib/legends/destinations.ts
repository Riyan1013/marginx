/**
 * Destination markets for a card. PRESENTATION ONLY: the market sets the
 * card's colour accents and the destination line on its name plate. It never
 * reaches the engine's calculation and never changes the score or tier.
 */

export const DESTINATIONS = [
  { key: "usa", label: "USA", accent: "#62b6ff" },
  { key: "europe", label: "Europe", accent: "#8f9bff" },
  { key: "uk", label: "UK", accent: "#ff7a8a" },
  { key: "middle_east", label: "Middle East", accent: "#3fd6a5" },
  { key: "other", label: "Other", accent: "#e9c877" },
] as const

export type DestinationKey = (typeof DESTINATIONS)[number]["key"]

const EUROPE = new Set(["DE", "FR", "IT", "ES", "NL", "IE", "BE", "AT", "PT", "FI", "GR", "LU"])
const MIDDLE_EAST = new Set(["AE", "SA", "QA", "KW", "BH", "OM"])

/** A sensible default from a Studio target market (ISO country code). */
export function destinationForMarket(marketId: string | undefined): DestinationKey {
  if (marketId === "US") return "usa"
  if (marketId === "GB") return "uk"
  if (marketId && EUROPE.has(marketId)) return "europe"
  if (marketId && MIDDLE_EAST.has(marketId)) return "middle_east"
  return "other"
}

export function destinationOf(key: string | undefined) {
  return DESTINATIONS.find((d) => d.key === key) ?? DESTINATIONS[DESTINATIONS.length - 1]
}
