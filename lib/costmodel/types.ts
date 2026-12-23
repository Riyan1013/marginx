/** Types for POST /api/v1/cost-model/evaluate (backend/finance/fullcosts/schemas.py). */

import type { ScenarioStatus } from "@/types/studio"

export type SellingMethod = "IN_US_DAP" | "IN_US_DDP" | "GB_GB_SELLER_VAT" | "GB_GB_MARKETPLACE_VAT"

/** Money and percentages are decimal strings, already rounded for display. */
type Decimal = string

export interface CostLine {
  key: string
  label: string
  amount: Decimal
  rule: string
  base: string
}

export interface BuyerCost extends Omit<CostLine, "amount"> {
  /** null: not calculated. */
  amount: Decimal | null
  explanation: string
}

export interface Step {
  key: string
  kind: "start" | "change" | "end"
  label: string
  detail: string
  amount: Decimal
  /** Running total after this step. */
  after: Decimal
}

export interface Message {
  code: string
  message: string
}

export interface FullCostsResponse {
  calculationVersion: string
  sellingMethod: SellingMethod
  sellingCurrency: string
  homeCurrency: string
  exchangeRate: Decimal | null
  rateSource: string | null
  rateEnteredOn: string | null
  includesProviderMargin: boolean
  result: {
    profit: Decimal
    status: ScenarioStatus
    statusNote: string | null
    marginPercent: Decimal
    marginWithTaxPercent: Decimal
    breakEvenPrice: { possible: boolean; price: Decimal | null }
    homeProfit: Decimal | null
    price: Decimal
    priceWithoutTax: Decimal
    taxInPrice: Decimal
    payout: Decimal
    profitIfKept: Decimal
    returnedResult: Decimal
    roundedForDisplay: boolean
  }
  lines: CostLine[]
  notYourCost: BuyerCost[]
  quickEstimate: { calculationVersion: string; profit: Decimal; marginPercent: Decimal; breakEvenPrice: Decimal | null }
  steps: Step[]
  difference: Decimal
  reasons: Message[]
  warnings: Message[]
  /** Important ones first; the rest sit behind "See all assumptions". */
  assumptions: { text: string; important: boolean }[]
  notice: string
}

/** What is sent: only the fields the chosen selling method shows. */
export type FullCostsRequest = { sellingMethod: SellingMethod } & Record<string, string | number | boolean>
