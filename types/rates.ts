/** GET /api/v1/rates/latest (backend/finance/rates/routes.py). */
export interface LatestRate {
  base: string
  quote: string
  /** Units of `quote` per 1 `base`, as a plain decimal string. */
  rate: string
  source: string
  /** The date the rate is for, YYYY-MM-DD. */
  rateDate: string
  /** When the backend got it (ISO 8601, UTC). */
  fetchedAt: string
  /** last_good: the provider could not be asked, so this is an earlier rate. */
  status: "latest" | "last_good"
}
