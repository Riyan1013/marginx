/**
 * Markets for the Studio's source and target selectors: PRESENTATION ONLY.
 *
 * A market is a country with the currencies used there. Requests and every
 * calculation use the ISO 4217 code alone; the market name and flag never
 * reach the engine. Which codes the engine accepts comes from the backend
 * (GET /api/v1/studio/currencies), not from this list: a market currency the
 * engine does not support is shown as unsupported and cannot be chosen.
 *
 * A market lists every currency in general use there, the default first among
 * those the engine supports, so a country is never assumed to have exactly one.
 */

export interface Market {
  /** ISO 3166-1 alpha-2 country code; also picks the flag. */
  id: string
  name: string
  /** ISO 4217 codes in use in this market. */
  currencies: readonly string[]
  /** Other names people search for. */
  aliases?: readonly string[]
}

export const MARKETS: readonly Market[] = [
  { id: "IN", name: "India", currencies: ["INR"], aliases: ["Bharat"] },
  { id: "US", name: "United States", currencies: ["USD"], aliases: ["USA", "America"] },
  { id: "GB", name: "United Kingdom", currencies: ["GBP"], aliases: ["UK", "Britain", "England"] },
  { id: "DE", name: "Germany", currencies: ["EUR"], aliases: ["Deutschland"] },
  { id: "FR", name: "France", currencies: ["EUR"] },
  { id: "IT", name: "Italy", currencies: ["EUR"] },
  { id: "ES", name: "Spain", currencies: ["EUR"] },
  { id: "NL", name: "Netherlands", currencies: ["EUR"], aliases: ["Holland"] },
  { id: "IE", name: "Ireland", currencies: ["EUR"] },
  { id: "JP", name: "Japan", currencies: ["JPY"] },
  { id: "CN", name: "China", currencies: ["CNY"] },
  { id: "AU", name: "Australia", currencies: ["AUD"] },
  { id: "CA", name: "Canada", currencies: ["CAD"] },
  // Panama uses both the US dollar and its own balboa.
  { id: "PA", name: "Panama", currencies: ["USD", "PAB"] },
]

const BY_ID = new Map(MARKETS.map((market) => [market.id, market]))

export function findMarket(id: string | undefined): Market | undefined {
  return id ? BY_ID.get(id) : undefined
}

/** The first market that uses `currency`, for forms saved before markets existed. */
export function defaultMarketFor(currency: string): Market | undefined {
  return MARKETS.find((market) => market.currencies[0] === currency) ?? MARKETS.find((m) => m.currencies.includes(currency))
}

/** The market's currencies the engine supports; all of them while support is unknown. */
export function supportedCurrencies(market: Market, supported: ReadonlySet<string> | null): string[] {
  return market.currencies.filter((code) => !supported || supported.has(code))
}

/**
 * How well a market matches a search: 0 name starts with it, 1 a code or alias
 * starts with it, 2 contains it anywhere; null for no match. Empty query: 0.
 */
export function matchRank(market: Market, query: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const name = market.name.toLowerCase()
  const others = [market.id, ...market.currencies, ...(market.aliases ?? [])].map((text) => text.toLowerCase())
  if (name.startsWith(q) || name.split(" ").some((word) => word.startsWith(q))) return 0
  if (others.some((text) => text.startsWith(q))) return 1
  if (name.includes(q) || others.some((text) => text.includes(q))) return 2
  return null
}

/** Markets matching `query`, best matches first (list order within a rank). */
export function searchMarkets(query: string): Market[] {
  return MARKETS.map((market, index) => ({ market, index, rank: matchRank(market, query) }))
    .filter((entry): entry is { market: Market; index: number; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.market)
}
