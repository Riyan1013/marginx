/**
 * Scenario Studio API contract: POST /api/v1/studio/analysis.
 * Mirrors backend/finance/studio/schemas.py (camelCase JSON).
 * All numbers are unrounded floats from the backend engine; round for display only.
 */

export type ScenarioKey = "best" | "base" | "worst"

export const SCENARIO_KEYS: readonly ScenarioKey[] = ["best", "base", "worst"]

export type ScenarioStatus = "PROFITABLE" | "BREAK_EVEN" | "LOSS"

/** The seven per-unit variables of a scenario. */
export interface ScenarioInputs {
  /** Source currency, per unit. */
  productCost: number
  /** Source currency, per unit (packaging, handling, ...). */
  otherFixedCosts: number
  /** Target currency, per unit. */
  shippingCost: number
  /** Target currency, per unit. */
  sellingPrice: number
  /** Percent of the selling price. */
  platformFeePercent: number
  /** Percent of the selling price. */
  paymentFeePercent: number
  /** Units of SOURCE currency per 1 unit of TARGET currency ("1 USD = 84 INR" is 84). */
  exchangeRate: number
}

export type NumericField = keyof ScenarioInputs

/** Partial override of Base: a missing field inherits from Base. */
export type ScenarioOverrides = Partial<ScenarioInputs>

export interface StudioAnalysisRequest {
  productName?: string
  sourceCurrency: string
  targetCurrency: string
  base: ScenarioInputs
  best?: ScenarioOverrides
  worst?: ScenarioOverrides
}

export type CostLineKey =
  | "productCost"
  | "otherFixedCosts"
  | "shipping"
  | "platformFee"
  | "paymentFee"

export interface CostLine {
  key: CostLineKey
  label: string
  /** Target currency. */
  amount: number
  /** Share of total costs, 0-100. */
  sharePercent: number
}

export type BreakEvenPrice =
  | { possible: true; price: number }
  | { possible: false; reason: string }

export type BreakEvenFx =
  | { kind: "rate"; rate: number; cushionPercent: number }
  | { kind: "unreachable" }
  | { kind: "not_applicable" }

export interface ScenarioResult {
  key: ScenarioKey
  inputs: ScenarioInputs
  changedFields: NumericField[]
  converted: { productCost: number; otherFixedCosts: number }
  revenue: number
  costBreakdown: CostLine[]
  totalCosts: number
  netProfit: number
  profitMarginPercent: number
  status: ScenarioStatus
  breakEven: { sellingPrice: BreakEvenPrice; exchangeRate: BreakEvenFx }
}

export interface StudioAnalysisResponse {
  productName?: string
  sourceCurrency: string
  targetCurrency: string
  scenarios: Record<ScenarioKey, ScenarioResult>
  summary: {
    profitableCount: number
    worstCaseStatus: ScenarioStatus
    marginRangePercent: { min: number; max: number }
  }
}

/** One item of a 422 body: {"detail": [{type, loc, msg}]}. */
export interface ApiErrorItem {
  type: string
  loc: (string | number)[]
  msg: string
}
