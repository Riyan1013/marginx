/**
 * MarginX — deterministic per-unit economics engine (v1).
 *
 * Pure, dependency-free financial math for a single unit of a product:
 * no I/O, no side effects, no rounding of intermediate values. Rounding is
 * the responsibility of the presentation layer (see `roundForDisplay`).
 *
 * FORMULAS
 * --------
 * Fixed (non-percentage) cost per unit:
 *   C = productCost + shippingCost + otherFixedCosts
 *
 * With:
 *   x = sellingPrice
 *   p = platformFeePercent / 100   (platform fee fraction)
 *   q = paymentFeePercent / 100    (payment processing fee fraction)
 *
 * Outputs:
 *   totalCostsBeforePercentageFees = C
 *   platformFeeAmount              = p * x
 *   paymentProcessingFeeAmount     = q * x
 *   totalCosts                     = C + p*x + q*x
 *   netProfitPerUnit               = x - totalCosts = x*(1 - p - q) - C
 *   profitMarginPercent            = (netProfitPerUnit / x) * 100
 *
 * Break-even price: the price x* at which net profit is exactly zero.
 * Because both fees scale with the price, x* cannot be obtained by simply
 * adding fees to costs; solve the profit equation algebraically:
 *
 *   x*(1 - p - q) - C = 0   =>   x* = C / (1 - p - q)
 *
 * A finite, nonnegative x* exists only when p + q < 1, i.e. when the
 * combined percentage fees are strictly below 100%. When
 * platformFeePercent + paymentFeePercent >= 100, the engine reports the
 * break-even price as impossible (see `BreakEvenSellingPrice`).
 *
 * PRECISION
 * ---------
 * All arithmetic uses IEEE-754 double precision (JavaScript `number`).
 * Inputs must be finite; the engine guarantees finite outputs and throws
 * a RangeError if finite inputs would overflow. Results may differ from
 * exact decimal arithmetic in the last bits (e.g. 2.9% of 100) — expected
 * under the "no intermediate rounding" rule. Round only when displaying.
 */

/** Per-unit inputs. Monetary amounts share one currency; fee percentages are expressed in percent of the selling price (10 = 10%). */
export interface UnitEconomicsInput {
  /** Cost to produce or acquire one unit. Must be finite and >= 0. */
  readonly productCost: number
  /** Shipping cost for one unit. Must be finite and >= 0. */
  readonly shippingCost: number
  /** Other per-unit fixed costs (packaging, handling, insurance, ...). Must be finite and >= 0. */
  readonly otherFixedCosts: number
  /** Selling price of one unit. Must be finite and > 0 (margin is undefined at 0). */
  readonly sellingPrice: number
  /** Platform/marketplace fee in percent of the selling price. Must be finite and >= 0. */
  readonly platformFeePercent: number
  /** Payment processing fee in percent of the selling price. Must be finite and >= 0. */
  readonly paymentFeePercent: number
}

/**
 * Break-even selling price.
 *
 * - `{ possible: true, price }`: a finite, nonnegative break-even price
 *   exists and equals `price`.
 * - `{ possible: false, reason }`: combined percentage fees are >= 100%,
 *   so no finite, nonnegative price breaks even.
 */
export type BreakEvenSellingPrice =
  | { readonly possible: true; readonly price: number }
  | { readonly possible: false; readonly reason: string }

/** Per-unit outputs. All numbers are unrounded; round for display only. */
export interface UnitEconomicsResult {
  /** productCost + shippingCost + otherFixedCosts. */
  readonly totalCostsBeforePercentageFees: number
  /** (platformFeePercent / 100) * sellingPrice. */
  readonly platformFeeAmount: number
  /** (paymentFeePercent / 100) * sellingPrice. */
  readonly paymentProcessingFeeAmount: number
  /** totalCostsBeforePercentageFees + platformFeeAmount + paymentProcessingFeeAmount. */
  readonly totalCosts: number
  /** sellingPrice - totalCosts. Negative means a per-unit loss. */
  readonly netProfitPerUnit: number
  /** (netProfitPerUnit / sellingPrice) * 100. Negative means a loss margin. Always <= 100. */
  readonly profitMarginPercent: number
  /** Break-even analysis. See `BreakEvenSellingPrice`. */
  readonly breakEvenSellingPrice: BreakEvenSellingPrice
}

/**
 * Compute per-unit economics.
 *
 * @example
 * const result = calculateUnitEconomics({
 *   productCost: 40,
 *   shippingCost: 5,
 *   otherFixedCosts: 3,
 *   sellingPrice: 100,
 *   platformFeePercent: 10,
 *   paymentFeePercent: 2.9,
 * });
 *
 * // Decimal-exact values (floating-point output may differ in the last bits):
 * //   result.totalCostsBeforePercentageFees = 48
 * //   result.platformFeeAmount              = 10
 * //   result.paymentProcessingFeeAmount     = 2.9
 * //   result.totalCosts                     = 60.9
 * //   result.netProfitPerUnit               = 39.1
 * //   result.profitMarginPercent            = 39.1
 * //   result.breakEvenSellingPrice          = { possible: true, price: 48 / 0.871 } // ≈ 55.10907
 *
 * @throws {TypeError} when the input object is missing, or any field is
 *   non-finite, negative (costs/fees), or non-positive (sellingPrice).
 * @throws {RangeError} when finite inputs overflow into non-finite outputs.
 */
export function calculateUnitEconomics(
  input: UnitEconomicsInput,
): UnitEconomicsResult {
  assertValidInput(input)

  const {
    productCost,
    shippingCost,
    otherFixedCosts,
    sellingPrice,
    platformFeePercent,
    paymentFeePercent,
  } = input

  // Fixed costs before percentage-based fees (C in the module docs).
  const totalCostsBeforePercentageFees =
    productCost + shippingCost + otherFixedCosts

  // Percentage-based fees are charged on the selling price (p*x and q*x).
  const platformFeeAmount = (platformFeePercent / 100) * sellingPrice
  const paymentProcessingFeeAmount = (paymentFeePercent / 100) * sellingPrice

  // Summed in reporting order so `totalCosts` is bit-for-bit equal to the
  // sum of the three components above.
  const totalCosts =
    totalCostsBeforePercentageFees +
    platformFeeAmount +
    paymentProcessingFeeAmount

  const netProfitPerUnit = sellingPrice - totalCosts
  const profitMarginPercent = (netProfitPerUnit / sellingPrice) * 100

  const breakEvenSellingPrice = computeBreakEvenSellingPrice(
    totalCostsBeforePercentageFees,
    platformFeePercent,
    paymentFeePercent,
  )

  const result: UnitEconomicsResult = {
    totalCostsBeforePercentageFees,
    platformFeeAmount,
    paymentProcessingFeeAmount,
    totalCosts,
    netProfitPerUnit,
    profitMarginPercent,
    breakEvenSellingPrice,
  }

  assertFiniteOutputs(result)
  return result
}

/**
 * Break-even price x* solves x*(1 - p - q) - C = 0, i.e. x* = C / (1 - p - q).
 * A finite, nonnegative solution requires p + q < 1 (fees < 100% combined).
 *
 * Degenerate note: with C = 0 and fees >= 100% the equation technically has
 * trivial solutions (profit is identically zero when fees are exactly 100%,
 * and only price 0 breaks even above 100%). Per the financial rules we still
 * report "impossible" — such configurations carry no commercial meaning.
 *
 * Preconditions: all arguments validated upstream by `assertValidInput`.
 */
function computeBreakEvenSellingPrice(
  fixedCosts: number,
  platformFeePercent: number,
  paymentFeePercent: number,
): BreakEvenSellingPrice {
  const combinedFeePercent = platformFeePercent + paymentFeePercent

  if (combinedFeePercent >= 100) {
    return {
      possible: false,
      reason:
        `Combined percentage fees are ${combinedFeePercent}% (>= 100%). ` +
        `Net profit is sellingPrice * (1 - feeRate) - fixedCosts, so with feeRate >= 1 ` +
        `no positive selling price can cover the fixed costs; a finite, nonnegative ` +
        `break-even price is impossible.`,
    }
  }

  const feeRate = combinedFeePercent / 100
  return { possible: true, price: fixedCosts / (1 - feeRate) }
}

/**
 * Validate input per the financial rules: reject non-finite numbers,
 * negative costs, negative fee percentages, and non-positive selling prices.
 * All problems are collected into a single error message.
 */
function assertValidInput(input: UnitEconomicsInput): void {
  // Runtime defense: the static type is a compile-time guarantee only.
  // Future API layers may pass unvalidated JSON.
  if (!input) {
    throw new TypeError(
      `UnitEconomicsInput must be an object (received ${String(input)}).`,
    )
  }

  const errors: string[] = []

  const nonNegativeFields: ReadonlyArray<readonly [string, number]> = [
    ['productCost', input.productCost],
    ['shippingCost', input.shippingCost],
    ['otherFixedCosts', input.otherFixedCosts],
    ['platformFeePercent', input.platformFeePercent],
    ['paymentFeePercent', input.paymentFeePercent],
  ]

  for (const [field, value] of nonNegativeFields) {
    if (!Number.isFinite(value)) {
      errors.push(
        `${field} must be a finite number (received ${String(value)})`,
      )
    } else if (value < 0) {
      errors.push(`${field} must be >= 0 (received ${value})`)
    }
  }

  const { sellingPrice } = input
  if (!Number.isFinite(sellingPrice)) {
    errors.push(
      `sellingPrice must be a finite number (received ${String(sellingPrice)})`,
    )
  } else if (sellingPrice <= 0) {
    errors.push(`sellingPrice must be > 0 (received ${sellingPrice})`)
  }

  if (errors.length > 0) {
    throw new TypeError(`Invalid UnitEconomicsInput: ${errors.join('; ')}.`)
  }
}

/**
 * The engine never returns NaN or +/-Infinity: finite inputs that overflow
 * (absurdly large magnitudes, or a fee rate within float distance of 100%)
 * fail loudly here instead of propagating non-finite numbers downstream.
 */
function assertFiniteOutputs(result: UnitEconomicsResult): void {
  const numericOutputs: Array<readonly [string, number]> = [
    ['totalCostsBeforePercentageFees', result.totalCostsBeforePercentageFees],
    ['platformFeeAmount', result.platformFeeAmount],
    ['paymentProcessingFeeAmount', result.paymentProcessingFeeAmount],
    ['totalCosts', result.totalCosts],
    ['netProfitPerUnit', result.netProfitPerUnit],
    ['profitMarginPercent', result.profitMarginPercent],
  ]

  if (result.breakEvenSellingPrice.possible) {
    numericOutputs.push([
      'breakEvenSellingPrice.price',
      result.breakEvenSellingPrice.price,
    ])
  }

  const nonFinite = numericOutputs.filter(
    ([, value]) => !Number.isFinite(value),
  )

  if (nonFinite.length > 0) {
    const fields = nonFinite.map(([field]) => field).join(', ')
    throw new RangeError(
      `Finite inputs produced non-finite outputs (floating-point overflow): ${fields}.`,
    )
  }
}

/**
 * Round an engine output for presentation only (rule: never round
 * intermediate values, only display values). Non-finite inputs pass
 * through unchanged (the engine itself never produces them).
 */
export function roundForDisplay(value: number, fractionDigits = 2): number {
  if (
    !Number.isInteger(fractionDigits) ||
    fractionDigits < 0 ||
    fractionDigits > 100
  ) {
    throw new TypeError(
      `fractionDigits must be an integer between 0 and 100 (received ${fractionDigits}).`,
    )
  }
  return Number(value.toFixed(fractionDigits))
}
