import type { ExchangeRateQuote, ScenarioInputs, ScenarioStatus } from "@/types/studio"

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
  /** The figures were not confirmed as real (shown on the card's foot). */
  estimated?: boolean
}

// ---------------------------------------------------------------- forge API (POST /api/v1/legends/forge)

export type InputSource = "entered" | "saved" | "demo"

/** Product INPUTS only: the server calculates every result. */
export interface ForgeRequest {
  productName: string
  destination: string
  sourceCurrency: string
  targetCurrency: string
  exchangeRateQuote: ExchangeRateQuote
  inputs: ScenarioInputs
  figuresConfirmed: boolean
  inputSource: InputSource
}

/** One engine run, in the selling currency per unit. */
export interface EngineRun {
  shippingCost: number
  exchangeRate: number
  revenue: number
  totalCosts: number
  netProfit: number
  profitMarginPercent: number
  status: ScenarioStatus
}

export interface ScorePart {
  key: "stressed_margin" | "base_margin" | "freight_share"
  label: string
  valuePercent: number
  points: number
  maxPoints: number
  message: string
}

export interface TierLimit {
  key: "base_loss" | "stress_loss" | "estimated" | "legendary_stress_floor"
  capTier: LegendTier
  capLabel: string
  /** True when this limit actually lowered the tier. */
  lowered: boolean
  message: string
}

export interface ForgeResponse {
  rulesVersion: string
  card: Omit<LegendCardData, "sample" | "estimated">
  scoreTier: LegendTier
  scoreTierLabel: string
  rawScore: number
  estimated: boolean
  figuresConfirmed: boolean
  inputSource: InputSource
  sourceCurrency: string
  targetCurrency: string
  exchangeRateQuote: ExchangeRateQuote
  inputs: ScenarioInputs
  base: EngineRun
  stress: {
    freightIncreasePercent: number
    currencyShockApplied: boolean
    sellingCurrencyWeakenPercent: number
    message: string
    result: EngineRun
  }
  scoreParts: ScorePart[]
  limits: TierLimit[]
  tierReasons: string[]
}
