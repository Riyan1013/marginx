/**
 * Demo preset: a fictional handmade leather wallet made in India (costs in INR)
 * and sold in the US (priced in USD). Expected engine results (verified):
 * Best $10.29 / 27.1%, Base $6.78 / 18.8%, Worst $1.33 / 4.0%.
 */

import { type StudioForm, blankValues } from "./form"

export const DEMO_FORM: StudioForm = {
  productName: "Handmade Leather Wallet",
  sourceMarket: "IN",
  targetMarket: "US",
  sourceCurrency: "INR",
  targetCurrency: "USD",
  exchangeRateQuote: "source_per_target", // 1 USD = 84 INR
  base: {
    productCost: "1,400.00",
    otherFixedCosts: "100.00",
    shippingCost: "6.00",
    sellingPrice: "36.00",
    platformFeePercent: "12",
    paymentFeePercent: "2.9",
    exchangeRate: "84",
  },
  best: { ...blankValues(), sellingPrice: "38.00", shippingCost: "5.00", exchangeRate: "88" },
  worst: { ...blankValues(), sellingPrice: "33.00", shippingCost: "8.00", exchangeRate: "80" },
  rateOrigin: { kind: "example" },
}

/** Same figures as the demo. Demos saved before the rate's origin was recorded still count. */
export function isDemoForm(form: StudioForm): boolean {
  const figures = (value: StudioForm) => JSON.stringify({ ...value, rateOrigin: undefined })
  return figures(form) === figures(DEMO_FORM)
}
