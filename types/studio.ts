/**
 * Scenario Studio API contract: POST /api/v1/studio/analysis.
 * Mirrors backend/finance/studio/schemas.py (camelCase JSON).
 * All numbers are unrounded floats from the backend engine; round for display only.
 */

export type ScenarioKey = "best" | "base" | "worst"

export const SCENARIO_KEYS: readonly ScenarioKey[] = ["best", "base", "worst"]

export type ScenarioStatus = "PROFITABLE" | "BREAK_EVEN" | "LOSS"

/**
 * How every exchangeRate in a request (and every rate in its response) is written:
 * - source_per_target: units of SOURCE per 1 TARGET ("1 USD = 84 INR" for INR costs sold in USD)
 * - target_per_source: units of TARGET per 1 SOURCE ("1 USD = 84 INR" for USD costs sold in INR)
 */
export type ExchangeRateQuote = "source_per_target" | "target_per_source"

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
  /** In the analysis' exchangeRateQuote ("1 USD = 84 INR" is 84 either way). */
  exchangeRate: number
}

export type NumericField = keyof ScenarioInputs

/** Partial override of Base: a missing field inherits from Base. */
export type ScenarioOverrides = Partial<ScenarioInputs>

export interface StudioAnalysisRequest {
  productName?: string
  sourceCurrency: string
  targetCurrency: string
  /** Defaults to source_per_target on the server. */
  exchangeRateQuote?: ExchangeRateQuote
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
  exchangeRateQuote: ExchangeRateQuote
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

// ---------------------------------------------------------------- sensitivity
// POST /api/v1/studio/sensitivity. Every figure is an engine run with one input changed.

export interface StudioSensitivityRequest {
  analysis: StudioAnalysisRequest
  scenario?: ScenarioKey
  stepPercent?: number
}

export interface SensitivityDriver {
  field: NumericField
  label: string
  lowValue: number
  highValue: number
  lowNetProfit: number
  highNetProfit: number
  /** |highNetProfit - lowNetProfit|, target currency. */
  swing: number
  /** The +step value was capped at 100% (fees only). */
  capped: boolean
}

export interface FxCurvePoint {
  /** In the response's exchangeRateQuote. */
  rate: number
  netProfit: number
  marginPercent: number
  status: ScenarioStatus
}

export interface StudioSensitivityResponse {
  scenario: ScenarioKey
  sourceCurrency: string
  targetCurrency: string
  exchangeRateQuote: ExchangeRateQuote
  stepPercent: number
  baseline: {
    netProfit: number
    profitMarginPercent: number
    status: ScenarioStatus
    inputs: ScenarioInputs
    breakEvenExchangeRate: BreakEvenFx
  }
  /** Largest swing first. */
  drivers: SensitivityDriver[]
  /** Ascending rate; includes the current and break-even rates exactly. */
  fxCurve: FxCurvePoint[]
}

// ---------------------------------------------------------------- currencies
// GET /api/v1/studio/currencies: the ISO 4217 codes the engine accepts.

export interface SupportedCurrency {
  code: string
  name: string
  minorUnits: number
}

export interface CurrenciesResponse {
  currencies: SupportedCurrency[]
  exchangeRateQuotes: ExchangeRateQuote[]
}
