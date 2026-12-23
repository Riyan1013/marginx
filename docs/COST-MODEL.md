# MarginX — Cost Model Specification

Status: **approved for stage 1 (hidden evaluator)**, with the corrections of revision 2.
Calculation version described here: **`cost-model-2.0`**.

---

## 0. Sources and authority

**The Closure Pack is not in the repository.** The "MarginX — Phase 0 Closure and M1 Start Pack" was
searched for in the tracked files and in the full git history of every branch, and it is in neither.
The only reference is in `AGENT.md`, which says the pack's sections should be re-checked "when that
package is created". A copy of the PDF exists only as a local, git-ignored upload
(`.quorx/uploads/…Phase 0 Closure and M1 Start Pack.pdf`).

**This document replaces the pack for the scope below.** It is the in-repository authority for the
India → USA and UK → UK cost model. It keeps these pack decisions and names each one where it is used:

- Decimal arithmetic with context precision 60 and `ROUND_HALF_UP` for display.
- `dutyPayer` is `seller` or `buyer` (scenario request B3).
- `conversion_cost` has a `rate` parameter and a `flow` of `sale_proceeds` or `supplier_payment`
  (B4, O-13).
- The parity method against the legacy engine (CA-2), simplified by amendment CM-1 below.

It **amends** the pack's rounding policy for this model, by amendment CM-1 in section 11.

Code that already implements part of the pack and is reused here:
- `backend/finance/calc/costlines/` (Cost-Line Schema 1.0);
- `backend/finance/calc/money/` (the Decimal context and rounding helpers).

The protected legacy engine (`backend/finance/engine.py` and the other files in
`backend/tools/protected_manifest.json`) is **not** changed by this model. It stays the parity oracle
(section 15.2).

**Tax.** Every tax statement in this document is an assumption for modelling, marked
**[Needs professional check]**. None of them is tax advice. They must be confirmed by a qualified
adviser before results are shown to users as correct.

---

## 1. Scope

| ID | Trade lane | Variants |
|---|---|---|
| A | Goods made in India, sold to customers in the USA, priced in USD | **DAP**: the buyer pays import duty. **DDP**: the seller pays import duty |
| B | Stock already in the UK, sold to UK customers, priced in GBP | UK VAT accounted for by **the seller**, or by **the marketplace**. Home currency GBP by default, or another currency with its own rate and FX fee (example 10) |

**Out of scope for `cost-model-2.0`:**
- other lanes;
- reference-data lookups of duty, tax or exchange rates (every rate is typed by the user);
- import VAT lines (section 7.4);
- US state sales tax amounts;
- US merchandise processing and harbour fees;
- low-value import exemptions;
- Indian export incentives and GST refunds;
- UK VAT registration thresholds;
- income tax;
- duty that depends on the selling price (section 7.1, T-A4);
- a separate rate for the payout and for costs;
- storage fees;
- chargebacks.

Each of these is either not counted or must be entered as an "other" cost.

---

## 2. Terms and notation

| Symbol | Meaning |
|---|---|
| `x` | Price the customer pays per unit, **as typed**. Under scope A it excludes tax. Under scope B it includes VAT |
| `t` | Tax rate included in `x` (scope B: 0.20). Zero when the price excludes tax |
| `x_net` | Price without tax: `x / (1 + t)` |
| Other currency | The one currency besides the selling currency: the cost currency in scope A (INR), or the home currency in scope B when it is not GBP |
| `rate` | Typed exchange rate between the selling currency and the other currency, quoted as today: `source_per_target` (units of the other currency per one unit of the selling currency, e.g. 84 INR per USD) or `target_per_source` |
| `f` | Sum of percentage marketplace and payment fees, as fractions |
| `k` | Fee base factor: 1 when fees are charged on the price with tax (default), `1/(1+t)` when charged on the price without tax |
| `φ` | FX fee on the converted payout, as a fraction. Zero when the payout is not converted, or when the rate includes the provider's margin |
| `F` | Fixed costs per unit in the selling currency (section 10.1) |
| `ρ` | Return rate, as a fraction of orders |
| Selling currency | The currency of `x`; every result is stated in it |
| Home currency | The seller's settlement currency. Scope A: INR. Scope B: GBP, or the currency chosen under More costs |
| Profit if kept | Per-unit profit when the customer keeps the item |
| Expected profit | Profit after expected returns; this is the headline profit |

All rates in rules are fractions, as the pack requires: 12% is stored as `0.12`.

---

## 3. Cost lines

### 3.1 Reuse of Cost-Line Schema 1.0

Every cost maps to Cost-Line Schema 1.0 (`backend/finance/calc/costlines/`):
- the existing categories and their owners (`CATEGORY_OWNER`);
- the payer values (`seller`, `buyer`, `third_party`);
- the allocation bases (`per_unit`, `per_order`, `per_shipment`, with `units_in_basis`);
- the rule types:
  - `percentage_of_base` for fees, duty, VAT and percentage advertising;
  - `flat_amount` for typed costs;
  - `conversion_cost` for the FX fee, with `flow = sale_proceeds`;
  - `valuation_basis` for the customs value;
  - `composite_sequence` for the order of section 5.

A cost whose payer is `buyer` is listed for transparency but never reduces seller profit. This matches
pack golden G: "dutyPayer buyer → duty line with payer buyer".

### 3.2 Additions (approved as decision O-5, revision 2)

| # | Addition | Why |
|---|---|---|
| A-1 | Category **`advertising`**: owner `scenario_inputs`, line type expense | Advertising per unit, or as a percentage of the price |
| A-2 | Category **`returns`**: owner `scenario_inputs`, line type expense | The expected-returns line of section 8 |
| A-3 | `priceTaxTreatment` value **`tax_inclusive`**, plus a request field **`priceTaxRate`** | The pack allows only `tax_exclusive`; UK prices include VAT |
| A-4 | Request field **`taxAccountedBy`**: `seller` \| `marketplace` | Scope B variants |
| A-5 | Fx field **`includes_provider_margin`** (boolean, default false) | Decides whether an FX fee line may exist (section 6.3) |
| A-6 | `base_ref` values **`price_with_tax`**, **`price_without_tax`**, **`payout`**, **`customs_value`** | Names the calculation bases of section 4 |
| A-7 | Request fields **`returnRate`**, **`refundShare`**, **`feeRefundShare`**, **`returnShipping`**, **`recoveredValue`** | Section 8 |
| A-8 | Run-result fields **`calculationVersion`**, **`rateSource`**, **`rateEnteredOn`**, **`profitIfKept`**, **`expectedProfit`**, **`marginWithTax`**, **`breakEvenPrice`** (rounded up), **`breakEvenPriceExact`**, **`roundedForDisplay`** | Sections 9 to 12 |
| A-9 | Warning codes **`FX_FEE_DOUBLE_COUNTED`** (an error), **`RETURNS_IMPROVE_PROFIT`** and **`RATE_ENTERED_OVER_5_DAYS_AGO`** | Sections 6.2, 6.3 and 8 |

Stage 1 keeps the additions A-1 and A-2 in the evaluator package (`costmodel`) as an extension of the
schema-1.0 category table, so the approved `costlines` code and its tests stay unchanged. They move
into `costlines` (schema 1.1) when full cost-line records are emitted at M2.

---

## 4. Cost catalogue

Each cost has a rule, a calculation base, a currency, a condition, and a payer.

| Cost (category) | Rule | Base | Currency | Condition | Who pays |
|---|---|---|---|---|---|
| Product cost (`product_cost`) | `flat_amount`, per unit | — | Selling or other currency | Always | Seller |
| Packaging (`packaging`) | `flat_amount`, per unit or per order | — | Selling or other | Optional | Seller |
| Other costs (`other`) | `flat_amount` | — | Selling or other | Optional. The form hint says not to enter VAT here (section 7.4) | Seller |
| Freight (`freight`) | `flat_amount`, per unit or per shipment | — | Selling or other (INR in example 1) | Optional | Seller |
| Insurance (`insurance`) | `flat_amount`, or `percentage_of_base` on the typed customs value | `customs_value` | Selling | Optional. The percentage form needs a typed customs value | Seller |
| Customs brokerage (`brokerage`) | `flat_amount`, per shipment | — | Selling | Optional (usually DDP) | Seller |
| Import duty (`customs_duty`) | `percentage_of_base`, rate typed | `customs_value`, **typed**, a fixed amount | Selling | Scope A | `dutyPayer`: buyer under **DAP** (listed, not counted), seller under **DDP** **[Needs professional check]** |
| Sales tax or VAT in the price (`sales_tax`) | `percentage_of_base`: `x − x/(1+t)` | `price_with_tax` | Selling | B: `t` = 0.20. A: US sales tax is outside the price | Buyer; accounted for by the party in `taxAccountedBy` **[Needs professional check]** |
| Marketplace fee (`marketplace_fee`) | `percentage_of_base`, plus an optional `flat_amount` per order | `price_with_tax` (default) or `price_without_tax` | Selling | Always | Seller |
| Payment fee (`payment_fee`) | `percentage_of_base`, plus an optional flat amount per order | Same as the marketplace fee | Selling | When not included in the marketplace fee | Seller |
| Fulfilment (`fulfilment`) | `flat_amount`, per unit | — | Selling | Optional | Seller |
| FX fee (`fx_cost`) | `conversion_cost`, `flow = sale_proceeds`, `rate = φ` | `payout` | Selling | Home currency differs from the selling currency **and** `includes_provider_margin` is false | Seller |
| Advertising (`advertising`, A-1) | `flat_amount` per unit, or `percentage_of_base` | `price_without_tax` | Selling | Optional | Seller |
| Expected returns (`returns`, A-2) | `ρ × (profit if kept − result of a returned order)` | Section 8 | Selling | `ρ > 0` | Seller |

Per-order and per-shipment amounts are divided by `units_in_basis`, the units per order or shipment,
to give a per-unit line.

**Duty and insurance in 2.0 do not depend on the selling price.** The customs value is always typed,
so duty and insurance on it are fixed amounts. This keeps sections 8 and 10 exact (section 7.1,
T-A4).

---

## 5. Calculation order

The evaluator runs these steps in this order (`composite_sequence`), entirely on **unrounded Decimal
values** (amendment CM-1). Nothing is rounded until display.

1. **Convert costs to the selling currency.**
   - `source_per_target`: `amount / rate`.
   - `target_per_source`: `amount × rate`.
   - The conversion is the same as today's Studio (`service.py` `_to_target`).
2. **Remove tax included in the price.**
   - `x_net = x / (1 + t)`.
   - The `sales_tax` line is `x − x_net`.
   - Under scope A, `t = 0`.
3. **Duty.** `customs_duty = duty rate × customs value`. It counts towards seller profit only when
   `dutyPayer = seller` (DDP).
4. **Marketplace and payment fees.**
   - Percentage fees are `f × base`, where the base is `x` (default) or `x_net`.
   - Flat per-order fees are separate lines, each divided by the units per order.
   - In this document `fees` means both together.
5. **Payout**, which is what the marketplace pays the seller per unit:
   - `taxAccountedBy = seller` (or no tax): `payout = x − fees`. The seller then remits the tax
     itself.
   - `taxAccountedBy = marketplace`: `payout = x − sales_tax − fees`.
   - Duty, freight, product cost and other costs are paid by the seller outside the payout.
6. **FX fee on the converted payout.**
   - When the home currency differs from the selling currency, the payout is converted, and the
     provider charges `φ` of the converted amount.
   - Restated in the selling currency at the same rate, the line is `φ × max(0, payout)`. A payout
     below zero is not converted, so it carries no FX fee.
   - No line is created if `includes_provider_margin` is true (section 6.3).
7. **Profit if kept:**
   `profit_if_kept = x_net − fees − fx_fee − (converted costs + seller duty + other seller costs)`.
   The tax line is never a seller cost: removing it in step 2 is its whole effect.
8. **Expected returns, last:**
   `expected_profit = (1 − ρ) × profit_if_kept + ρ × returned_result = profit_if_kept − returns_line`.

With no new costs, these steps give today's engine results (example 5).

---

## 6. Exchange rates

### 6.1 Quote and conversion
- The rate keeps today's two quotes and today's conversion.
- One typed rate converts both the costs in the other currency and the payout (when it is converted).
- A separate payout rate is **not in 2.0** (decision O-3).

### 6.2 Rate source and date
Every result and every saved analysis carries:
- `rateSource`: `typed` in 2.0 whenever a rate is used, and empty when the run uses no rate
  (scope B with a GBP home currency);
- `rateEnteredOn`: the date the user entered or confirmed the rate. The result labels it
  **"Rate entered on {date}"**, never as a market observation date;
- `includes_provider_margin`.

**Old typed rates.** If the run date is **more than 5 days** after `rateEnteredOn`, the result shows
warning `RATE_ENTERED_OVER_5_DAYS_AGO`: "This rate was entered more than 5 days ago. Check it is still
current." Five days is used so that a weekend does not trigger it.

A rate cannot be entered after the run date; such a run is refused.

This amends the pack's 48-hour freshness rule, which is for market observations, for typed rates
(amendment CM-2).

### 6.3 FX fee, and no double counting
- The FX fee exists only when the payout must be converted into a different home currency.
- If the typed rate is the provider's all-in rate (`includes_provider_margin = true`), the FX fee line
  is **not created**. Entering an FX fee as well is rejected with **`FX_FEE_DOUBLE_COUNTED`**.
- With a mid-market rate and a 2% fee, or with the all-in rate (mid × 0.98) and no fee, the
  **home-currency profit is identical**. Only the selling-currency restatement differs, because a
  different rate is used to restate it (example 8). The result therefore also shows the profit in the
  home currency whenever the payout is converted.

---

## 7. Taxes

All tax treatments below are modelling assumptions. **[Needs professional check]** applies to every
item in this section.

### 7.1 Scope A: India to USA
- T-A1: US prices are typed without sales tax (`tax_exclusive`). Any state sales tax is collected and
  remitted by the marketplace as a marketplace facilitator. It is never in `x` and never a seller
  cost. **[Needs professional check]**
- T-A2: **DAP.** The buyer pays import duty and any import charges on delivery. The duty line is
  listed with payer `buyer` and does not reduce seller profit. **[Needs professional check]**
- T-A3: **DDP.** The seller pays duty of `duty rate × customs value`, where both are typed. The duty
  is paid in USD and is not part of the payout, so no FX fee applies to it.
  **[Needs professional check]**
- T-A4: **The customs value is typed only (decision O-2).** "Customs value = price without tax" is
  removed from 2.0.
  - **Why:** with that option, duty depends on the price, and duty is also spent on a returned order.
    The break-even of section 10.1 must then subtract `duty rate × customs share / (1+t)` from `aR`
    as well as from `a`. Revision 1 subtracted it from `a` only, so break-even was wrong whenever the
    option was combined with returns.
  - **Record for when the option returns:** add the term to both `a` and `aR`. Insurance charged as a
    percentage of such a customs value needs the same two terms.
  - **In 2.0, insurance as a percentage of the customs value has no such problem.** The customs value
    is typed, so the insurance is a fixed amount. It counts in `F` and, as an outbound cost already
    spent, in `CR`.
  - Which valuation US customs accepts is a professional question. **[Needs professional check]**
- T-A5: There is no import VAT in the USA. Low-value exemptions, merchandise processing fees and
  harbour fees are not modelled; enter them as "other" if needed. **[Needs professional check]**
- T-A6: Indian GST on exports, export refunds and incentives are not modelled. The product cost is
  typed as the seller's net cost. **[Needs professional check]**

### 7.2 Scope B: UK stock to UK customer
- T-B1: The UK price includes VAT at the typed rate (default 20%). The VAT removed is
  `x − x/(1 + t)`. **[Needs professional check]**
- T-B2: **The seller accounts for VAT.** The marketplace pays out the price minus fees, and the seller
  remits the VAT. **[Needs professional check]**
- T-B3: **The marketplace accounts for VAT.** This applies, for example, to an overseas seller with UK
  stock. The marketplace keeps the VAT, and the payout is the price minus VAT minus fees. Seller
  profit is the same as under T-B2, and only the payout differs (example 9).
  **[Needs professional check]**
- T-B4: Marketplace fees are charged on the VAT-inclusive price by default. A fee base without VAT is
  available. **[Needs professional check]**
- T-B5: VAT charged on marketplace fees is assumed reclaimable by a VAT-registered seller, so fees
  are counted without their VAT. An unregistered seller must enter fees including VAT.
  **[Needs professional check]**
- T-B6: Import VAT paid when the stock entered the UK is outside this per-unit model. The product cost
  is typed without reclaimable import VAT. **[Needs professional check]**
- T-B7: VAT on a refunded sale is assumed to be refunded or adjusted in full, so a fully refunded
  order carries no VAT. **[Needs professional check]**
- T-B8: When the home currency is not GBP, converting the payout does not change the VAT treatment.
  **[Needs professional check]**

### 7.3 Margin and tax
- Margin is calculated on the price **without tax**: unrounded expected profit ÷ `x_net`
  (amendment CM-1).
- The margin on the price **with tax**, `expected profit / x`, is shown separately with that label.
- Under scope A the two are equal.

### 7.4 VAT is never counted twice
- Tax included in the price is removed once, in step 2. It is never also a cost line that reduces
  profit.
- **2.0 creates no import VAT (`import_tax`) lines**, and has no `TAX_DOUBLE_COUNTED` check.
- The "Other costs" field carries the hint: **"Do not enter VAT here. VAT included in the price is
  removed automatically."**

---

## 8. Returns

```
expected_profit = (1 − ρ) × profit_if_kept + ρ × returned_result
returns_line    = ρ × (profit_if_kept − returned_result)      (category returns, A-2)
```

The **result of a returned order**, per unit, is:

```
returned_payout = (1 − refundShare) × x                      (seller accounts for tax, or no tax)
                  (1 − refundShare) × x_net                  (marketplace accounts for tax)
                − (1 − feeRefundShare) × percentage fees
                − flat per-order fees per unit                (never refunded)

returned_result = (1 − refundShare) × x_net
                − (1 − feeRefundShare) × percentage fees
                − flat per-order fees per unit
                − φ × max(0, returned_payout)
                − outbound costs already spent
                − percentage advertising (rate × x_net; already spent on the sale)
                − product_cost
                + recoveredValue
                − returnShipping
```

**Outbound costs already spent** are every per-unit seller cost except the product cost and the flat
per-order fees:
- freight, insurance, brokerage, packaging and other costs;
- fulfilment;
- duty paid by the seller;
- per-unit advertising.

Return inputs and their defaults:
- `refundShare` (default 1, full refund) is the share of the price refunded. Tax is refunded in the
  same proportion (T-B7).
- `feeRefundShare` (default 1, all percentage fees returned) is the share of percentage fees the
  marketplace returns. A marketplace that keeps a refund administration fee is entered as a lower
  share.
- `returnShipping` (default 0) is the seller's cost of the return, in the selling currency.
- `recoveredValue` (default 0, stock not resold) is what the returned stock is worth again, in the
  selling currency. When the return rate is above 0, it must not exceed the converted product cost.
  When the return rate is 0, it is ignored.

Rules:
- Duty is not assumed refundable. **[Needs professional check]**
- If `returns_line` comes out negative, the run **keeps the value and shows `RETURNS_IMPROVE_PROFIT`**
  (decision O-4).
- Expected returns are always applied last, after profit if kept.
- `returned_result` is linear in `x` while `returned_payout ≥ 0`. With a full refund and full fee
  refund the returned payout is zero or negative, so no FX fee applies.
- Where the returned payout changes sign at some price, the break-even solver handles the two linear
  pieces separately (section 10.1).

---

## 9. Results on every run

All results are computed unrounded (CM-1). The display column shows how each is rounded.

| Result | Definition | Display |
|---|---|---|
| Profit if kept | Step 7 | Half-up to the minor unit |
| **Expected profit** (headline) | Step 8 | Half-up to the minor unit |
| **Margin** | Expected profit ÷ `x_net` × 100 | Half-up to 2 decimals |
| Margin on price with tax | Expected profit ÷ `x` × 100 | Half-up to 2 decimals, labelled separately |
| Payout per unit | Step 5 | Half-up |
| Profit in home currency | When the payout is converted: expected profit restated at the typed rate (`× rate` for `source_per_target`, `÷ rate` for `target_per_source`) | Half-up to the home minor unit |
| **Break-even price** | `x*` rounded **up** to the next cent (section 10.1) | As computed |
| Break-even price, exact | `x*` | Kept in the result data, 10 decimals |
| Break-even exchange rate | Section 10.2 | 4 decimals |
| Lines | Each line in section 4 | Half-up to the minor unit |
| Status | Profitable, break-even or loss, from the **unrounded** expected profit (CM-1), never from the displayed figure. A profit within `1e-40` of zero is break-even: see the note below the table | When a loss displays as 0.00, the label is **"Loss of less than 0.01"**; a profit that displays as 0.00 is **"Profit of less than 0.01"** |
| `roundedForDisplay` | True when the displayed lines do not add up exactly to the displayed profit | The result shows **"Figures rounded for display"** |
| `calculationVersion`, `rateSource`, `rateEnteredOn`, `includes_provider_margin` | Sections 6.2 and 12 | As stored |

**Status tolerance, for calculation residue only.**
- Arithmetic runs at 60 significant digits. A profit that is truly zero can come out a few units
  in the 60th digit. For example, three costs of 1 INR at 3 INR per USD against a 1 USD price give
  `1E-60` instead of 0.
- Such residue is treated as zero: a profit with absolute value of at most `1e-40` is break-even.
- Even a profit of 10^12 leaves residue below `1e-47`. The smallest typed amount is `0.000001`
  (section 11), so any real result is far larger than `1e-40`.
- The tolerance is deliberately not a cent, and not today's `1e-9 × price`. Those would call real
  losses, such as −0.004 or −0.000001, break-even.

---

## 10. Break-even

### 10.1 Break-even price
Every cost in 2.0 is fixed or proportional to `x`, `x_net` or the payout, so expected profit is
piecewise linear: `E(x) = A·x − B`.

**Profit if kept** is `a·x − F`, where:
- `p = 1 − f·k` when the seller accounts for tax (or there is no tax), or `1/(1+t) − f·k` when the
  marketplace does;
- `a = 1/(1+t) − f·k − φ·p − (percentage advertising)/(1+t)`;
- `F` = converted fixed costs + seller duty + insurance + per-unit advertising + flat per-order fees
  per unit × `(1 − φ)`. A flat fee reduces the payout, so it also reduces the FX fee.

**The returned result** is `aR·x − CR`, where:
- `q = 1` when the seller accounts for tax (or there is no tax), `1/(1+t)` when the marketplace does;
- `pR = (1 − refundShare)·q − (1 − feeRefundShare)·f·k`;
- `aR = (1 − refundShare)/(1+t) − (1 − feeRefundShare)·f·k − φ·pR − (percentage advertising)/(1+t)`;
- `CR` = flat per-order fees per unit × `(1 − φ)` + outbound costs already spent + product −
  recovered + return shipping.

These hold while `returned_payout ≥ 0`. Where it is negative, the `φ` terms are dropped from `aR` and
`CR`, because the FX fee is zero. The same applies to `a` and `F` where the payout of a kept order is
negative (a price so low that flat fees exceed the payout).

**How the evaluator solves it.** `E(x)` is continuous and linear between the prices where either
payout changes sign. The evaluator finds those prices, evaluates `E` exactly at the ends of each
piece, and solves the linear piece where `E` first reaches zero. This gives the same `x*` as the
formulas above, without a second copy of the cost rules.

```
A = (1 − ρ)·a + ρ·aR          B = (1 − ρ)·F + ρ·CR          x* = B / A
```

The solver takes each linear piece in turn and keeps the solution that lies inside its piece.
- **No break-even** exists when `A ≤ 0` in every piece: no price covers the costs, and the run says
  so, as today when fees are 100% or more.
- If expected profit is zero or more at price 0 and does not fall as the price rises, the break-even
  price is `0.00` (no fixed costs, and fees leave a margin). If it is zero at price 0 but falls as
  the price rises (no fixed costs, fees above 100%), no price breaks even, as today.
- With no fixed costs and fees of **exactly** 100%, profit is zero at every price, so the break-even
  price is `0.00`. Today's engine calls this case impossible. This is the one known difference at
  the boundary, and the parity test allows it.
- `x*` is the price the customer pays: with tax under scope B, without tax under scope A.

**One break-even price is shown** (decision O-1): `x*` rounded **up** to the next cent, as
`breakEvenPrice`. The exact `x*` is kept in the result data as `breakEvenPriceExact`.

Profit is computed unrounded (CM-1) and `A > 0`, so profit at the rounded-up price is never negative.
The pack's verification loop (CA-3) is therefore not needed.

At precision 60, a division can leave noise far below a cent, so an `x*` that is exactly a whole
number of cents can come out a tiny amount above it. The evaluator drops anything below `1e-30`
before rounding up, so such a price is not shown one cent too high. A guard then checks profit at the
shown price and adds one cent if it is negative. With validated inputs the guard is not expected to
act.

### 10.2 Break-even exchange rate
Only costs in the other currency depend on the rate. Let:
- `S` = expected other-currency costs per unit. Product and freight in INR are spent in both the kept
  and the returned case, so `S` is the same in both.
- `D` = expected profit plus `S/rate` (for `source_per_target`), or plus `S × rate` (for
  `target_per_source`). `D` is every term that does not depend on the rate.

```
source_per_target:  r* = S / D          target_per_source:  r* = D / S
```

These are today's formulas (`service.py` `_break_even_fx`), extended with the new selling-currency
costs inside `D`. The same rules carry over:
- it is not applicable when `S = 0`, for example in scope B, including example 10;
- it is unreachable when `D ≤ 0`;
- the cushion is the adverse move as a percentage of the current rate, negative when the run already
  loses money.

The FX fee is a share of the payout, not of the rate, so it stays inside `D`. With an all-in rate,
`r*` is itself an all-in rate (example 8).

---

## 11. Precision and rounding (amendment CM-1 to the pack)

**CM-1 replaces, for this model, the pack's rules that lines are rounded and totals come from rounded
lines, its margin rule O-5, and the verification loop of CA-3.**

- All calculation uses unrounded `Decimal` values: lines, payout, FX fee, profit if kept, returned
  result, returns line, expected profit, margin, break-even price and break-even rate. The context is
  the pack's: precision 60, traps on.
- Rounding happens **only for display**:
  - money half-up to the currency's minor unit;
  - margins half-up to 2 decimals;
  - break-even price rounded up to the next cent;
  - break-even rate to 4 decimals.
- If the displayed lines do not add up exactly to the displayed profit, the result sets
  `roundedForDisplay` and shows **"Figures rounded for display"**.
- Exact break-even values (price and exchange rate) are stored to 10 decimals in the result data.
- Inputs follow the pack's decimal grammar limits (`backend/finance/calc/money`):
  - amounts: at most 6 decimal places, and at most 10^12;
  - rates and shares: at most 16 decimal places, and at most 10 (1,000%);
  - exchange rates: at most 16 decimal places and 21 digits.
  Anything outside them is refused as invalid input.
- CA-2 parity becomes direct: the unrounded results are compared with the legacy engine at relative
  tolerance 1e-12 (section 15.2). There is no separate shadow aggregate.

**CM-2** (section 6.2): a typed rate is labelled "entered on", and warns after 5 days instead of
48 hours.

---

## 12. Versions and saved analyses

- Every run result carries `calculationVersion`:
  - `legacy-1.0` for today's engine path;
  - `cost-model-2.0` for this model.
- Every saved analysis records the same version, together with `rateSource`, `rateEnteredOn` and
  `includes_provider_margin`. This becomes saved-analysis store format 2.
- **Old analyses never change silently.**
  - Store format 1 records load as `calculationVersion = legacy-1.0`, `rateSource = typed`, and
    `rateEnteredOn = not recorded`.
  - They keep using the legacy path for as long as they are opened.
  - Moving one to `cost-model-2.0` is an explicit user action, "Recalculate with cost model 2.0". It
    shows the old and new results side by side before anything is saved. Saving creates format-2
    data, and nothing is overwritten without that confirmation.
- Market Legends cards keep their stored inputs and results. A card's recheck uses the version the
  card recorded, which is `legacy-1.0` for every existing card.

---

## 13. Form

### 13.1 Default form (11 fields; the trade lane decides which ones appear)

| # | Field | Scope A | Scope B |
|---|---|---|---|
| 1 | Trade lane | India → USA | UK → UK |
| 2 | Delivery terms / VAT accounted by | DAP or DDP | Seller or marketplace |
| 3 | Selling price | USD, without tax | GBP, including VAT |
| 4 | VAT rate in the price | — | 20% (editable) |
| 5 | Product cost | INR | GBP |
| 6 | Freight or fulfilment per unit | Freight (currency selectable) | Fulfilment, GBP |
| 7 | Marketplace fee % | ✓ | ✓ |
| 8 | Payment fee % | ✓ | ✓ |
| 9 | Exchange rate, plus "rate includes provider margin" and "Rate entered on" | ✓ | Under More costs |
| 10 | FX fee % of payout | ✓ (hidden when 9 includes the margin) | Under More costs |
| 11 | Return rate % | ✓ | ✓ |
| + | Customs value and duty rate | DDP only (2 fields) | — |

Scope A with DDP shows 12 fields. Scope B shows 9.

Under scope B every cost is typed in GBP, also when the home currency is another currency. Only the
payout is converted, so the break-even exchange rate does not apply (section 10.2).

**When a return rate is entered**, the default return assumptions appear beside it: "Assumes a full
refund, fees returned, no return shipping cost, and stock not resold. Change under More costs."

### 13.2 More costs (collapsed)
- Other costs (with the VAT hint of section 7.4) and packaging.
- Insurance and brokerage.
- Per-order fee and units per order.
- Advertising, per unit or %.
- Return details: refund share, fee refund share, return shipping, recovered value.
- Fee base (price with or without tax).
- Scope B: home currency, exchange rate and FX fee % (example 10).
- "Fees include VAT", for unregistered sellers.

Today's seven Studio fields map one to one onto this form: shipping goes to freight in the selling
currency, and "other fixed costs" goes to "other costs". So a legacy analysis can be shown in the new
form without losing anything.

---

## 14. Worked examples

- All amounts are per unit.
- Results are computed unrounded and displayed rounded (CM-1).
- Unrounded values are shown to 4 to 6 decimals where they matter.
- The break-even price shown is `x*` rounded up to the next cent.

### Example 1: India → USA, DAP

Inputs:
- price 100.00 USD (without tax);
- product 1,680 INR, freight 672 INR;
- rate 84 INR per USD (`source_per_target`, mid-market);
- marketplace fees 12% of the price;
- FX fee 2% of the payout;
- duty paid by the buyer.

| Step | Line | Rule | Amount (USD) |
|---|---|---|---|
| 1 | Product cost | 1680 / 84 | 20.00 |
| 1 | Freight | 672 / 84 | 8.00 |
| 2 | Tax in price | t = 0 | 0.00 → price without tax 100.00 |
| 3 | Duty | payer buyer (DAP): listed, not counted | 0.00 to seller |
| 4 | Fees | 0.12 × 100 | 12.00 |
| 5 | Payout | 100 − 12 | 88.00 |
| 6 | FX fee | 0.02 × 88 | 1.76 |
| 7 | **Profit if kept** | 100 − 12 − 1.76 − 20 − 8 | **58.24** |
| 8 | Returns | ρ = 0 | 0.00 |
| | **Expected profit** | | **58.24** |
| | Margin | 58.24 / 100 | 58.24% |
| | Home currency | 58.24 × 84 | 4,892.16 INR |

- Break-even price: `a = 1 − 0.12 − 0.02 × 0.88 = 0.8624` and `F = 28`, so
  `x* = 28 / 0.8624 = 32.467532…`. **Break-even price: 32.47 USD.**
- Break-even exchange rate: `S = 2,352 INR` and `D = 58.24 + 28 = 86.24`, so
  `r* = 2352 / 86.24 = 27.2727` INR per USD. The cushion is 67.53%.

### Example 2: same, DDP

Changes from example 1: duty is paid by the seller, the typed customs value is 80.00 USD, and the
example duty rate is 10%.

| Step | Line | Rule | Amount (USD) |
|---|---|---|---|
| 1 | Product + freight | as example 1 | 28.00 |
| 3 | Duty | 0.10 × 80.00 (customs value typed: a fixed amount) | 8.00 |
| 4–6 | Fees, payout, FX fee | as example 1 | 12.00 / 88.00 / 1.76 |
| 7 | **Profit if kept** | 100 − 12 − 1.76 − 28 − 8 | **50.24** |
| | **Expected profit** | ρ = 0 | **50.24** (margin 50.24%) |

- Break-even price: `x* = (28 + 8) / 0.8624 = 41.743970…`. Exact value 41.7440.
  **Break-even price: 41.75 USD** (rounded up).
- Break-even exchange rate: `D = 50.24 + 28 = 78.24`, so `r* = 2352 / 78.24 = 30.0613`. The cushion
  is 64.21%.

### Example 3: UK → UK, VAT accounted for by the seller

Inputs:
- price 120.00 GBP including 20% VAT;
- product 40.00, fulfilment 8.00;
- fees 10% of the price with VAT;
- home currency GBP, so no FX.

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 1 | Product, fulfilment | already GBP | 40.00, 8.00 |
| 2 | VAT in price | 120 − 120/1.2 | 20.00 → price without VAT 100.00 |
| 4 | Fees | 0.10 × 120 | 12.00 |
| 5 | Payout | 120 − 12 (seller remits the VAT) | 108.00 |
| 6 | FX fee | no conversion | 0.00 |
| 7 | **Profit if kept** | 100 − 12 − 40 − 8 | **40.00** |
| | **Expected profit** | ρ = 0 | **40.00** |
| | **Margin (without VAT)** | 40 / 100 | **40.00%** |
| | Margin on price with VAT | 40 / 120 | 33.33% |

Break-even price: `a = 1/1.2 − 0.10 = 0.733333`, so `x* = 48 / 0.733333 = 65.454545…` (including
VAT). Exact value 65.4545. **Break-even price: 65.46 GBP** (rounded up).

### Example 4: example 3 with 5% returns

Inputs: return rate 5%; full refund; percentage fee returned; return shipping 8.00; recovered stock
value 20.00.

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 7 | Profit if kept | example 3 | 40.00 |
| R | Price kept on a returned order | (1 − 1) × 100 | 0.00 (VAT refunded too) |
| R | Fees kept by the marketplace | (1 − 1) × 12 | 0.00 |
| R | Outbound fulfilment already spent | | −8.00 |
| R | Product cost | | −40.00 |
| R | Recovered stock value | | +20.00 |
| R | Return shipping | | −8.00 |
| R | **Result of a returned order** | | **−36.00** |
| 8 | Returns line | 0.05 × (40.00 − (−36.00)) | 3.80 |
| | **Expected profit** | 0.95 × 40.00 + 0.05 × (−36.00) = 40.00 − 3.80 | **36.20** |
| | Margin (without VAT) | 36.20 / 100 | 36.20% |
| | Margin on price with VAT | 36.20 / 120 | 30.17% |

Break-even price:
- `A = 0.95 × 0.733333 + 0.05 × 0 = 0.696667`;
- `B = 0.95 × 48 + 0.05 × 36 = 47.40`;
- `x* = 68.038278…`;
- **Break-even price: 68.04 GBP.**

### Example 5: no new costs, matching today's engine

The Studio demo, entered as cost-model inputs with every new cost at zero.

Inputs:
- price 36.00 USD;
- product 1,400 INR, other 100 INR, shipping 6.00 USD;
- rate 84;
- platform fee 12%, payment fee 2.9%;
- no tax, duty, FX fee or returns.

| Step | Line | Rule | Unrounded | Display (USD) |
|---|---|---|---|---|
| 1 | Product | 1400 / 84 | 16.666667 | 16.67 |
| 1 | Other | 100 / 84 | 1.190476 | 1.19 |
| 1 | Shipping | USD | 6 | 6.00 |
| 4 | Platform fee | 0.12 × 36 | 4.32 | 4.32 |
| 4 | Payment fee | 0.029 × 36 | 1.044 | 1.04 |
| 7 | **Profit if kept = expected** | 36 − 29.221143 | 6.778857 | **6.78** |

The displayed lines add up to 29.22, and 36.00 − 29.22 = 6.78, so no rounding note is needed.

| Result | Today's engine | Cost model 2.0 |
|---|---|---|
| Profit | 6.778857 (shown 6.78) | 6.778857 (shown 6.78) |
| Margin | 18.8302% (shown 18.83%) | 18.8302% (shown 18.83%) |
| Break-even price | 28.034245 (Studio shows 28.03) | exact 28.034245; **shown 28.04**, rounded up (decision O-1) |
| Break-even rate | 60.8865, cushion 27.52% | 60.8865, cushion 27.52% |

The unrounded values equal the engine at relative tolerance 1e-12. The only visible difference is the
break-even rounding direction, which is the approved O-1.

### Example 6: a loss

Example 1 at a price of 30.00 USD.

| Step | Line | Rule | Unrounded | Display (USD) |
|---|---|---|---|---|
| 1 | Product + freight | | 28 | 28.00 |
| 4 | Fees | 0.12 × 30 | 3.6 | 3.60 |
| 5 | Payout | 30 − 3.60 | 26.4 | 26.40 |
| 6 | FX fee | 0.02 × 26.40 | 0.528 | 0.53 |
| 7 | **Profit if kept = expected** | 30 − 3.6 − 0.528 − 28 | −2.128 | **−2.13** (status LOSS) |
| | **Margin** | −2.128 / 30 | −7.0933% | **−7.09%** |

- The displayed lines add up: 30.00 − 3.60 − 0.53 − 28.00 = −2.13.
- The margin is now −7.09%. Revision 1 gave −7.10%, which was the rounded profit ÷ price.
- **Break-even price: 32.47**, unchanged and above the current price.
- Break-even exchange rate: `D = 25.872`, so `r* = 2352 / 25.872 = 90.9091`. The rupee would have to
  weaken to 90.91 per USD. The cushion is −8.23%, negative because the run already loses money.

### Example 7: multi-unit order fee

Example 3, plus a marketplace fee of 1.50 GBP per order, with 3 units per order (`allocation:
per_order`, `units_in_basis = 3`).

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 4 | Order fee per unit | 1.50 / 3 | 0.50 |
| 7 | **Profit if kept = expected** | 40.00 − 0.50 | **39.50** per unit (118.50 per order) |
| | Margin (without VAT) | 39.50 / 100 | 39.50% (32.92% on the price with VAT) |

- For comparison, a single-unit order bears the full 1.50 and makes 38.50.
- Break-even price: `x* = 48.50 / 0.733333 = 66.136364…`, so **66.14 GBP**.

### Example 8: the rate includes the provider's margin

Example 1, but the user types the provider's all-in rate, 84 × (1 − 0.02) = **82.32**, and ticks
"rate includes provider margin". No FX fee line exists, and entering one is rejected
(`FX_FEE_DOUBLE_COUNTED`).

| Step | Line | Rule | Unrounded | Display (USD) |
|---|---|---|---|---|
| 1 | Product | 1680 / 82.32 | 20.408163 | 20.41 |
| 1 | Freight | 672 / 82.32 | 8.163265 | 8.16 |
| 4–5 | Fees, payout | as example 1 | 12 / 88 | 12.00 / 88.00 |
| 6 | FX fee | not created | — | — |
| 7 | **Profit if kept = expected** | 88 − 28.571429 | 59.428571 | **59.43** (margin 59.43%) |
| | Home currency | 59.428571 × 82.32 | 4,892.16 | **4,892.16 INR**, the same as example 1 |

- The USD figure (59.43 against 58.24) differs only because it is restated at 82.32 instead of 84.
  The seller's real profit, in INR, is identical.
- Break-even price: `x* = 28.571429 / 0.88 = 32.467532…`, so **32.47**, the same as example 1.
- Break-even rate: `r* = 2352 / 88 = 26.7273` all-in, which equals 27.2727 × 0.98. The cushion is
  67.53%, the same as example 1.

### Example 9: UK, VAT accounted for by the marketplace

Example 3 with `taxAccountedBy = marketplace`.

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 2 | VAT in price | 120 − 100, kept by the marketplace | 20.00 |
| 4 | Fees | 0.10 × 120 | 12.00 |
| 5 | **Payout** | 120 − 20 − 12 | **88.00** (example 3: 108.00, then the seller remits 20.00) |
| 7 | **Profit if kept = expected** | 100 − 12 − 40 − 8 | **40.00**, margin 40.00% |

- **Break-even price: 65.46** (exact 65.4545), the same as example 3.
- VAT is removed once in both variants; only who remits it changes. **[Needs professional check]**

### Example 10: example 9 with the payout converted to INR

Example 9, but the seller's home currency is INR. Under More costs: rate 110 INR per GBP
(`source_per_target`; this rate is illustrative) and FX fee 2% of the converted payout.

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 1 | Product, fulfilment | already GBP: nothing to convert | 40.00, 8.00 |
| 2 | VAT in price | kept by the marketplace | 20.00 |
| 4 | Fees | 0.10 × 120 | 12.00 |
| 5 | Payout | 120 − 20 − 12 | 88.00 |
| 6 | **FX fee** | 0.02 × 88.00 (= 2% of 9,680 INR, restated) | **1.76** |
| 7 | **Profit if kept = expected** | 100 − 12 − 1.76 − 40 − 8 | **38.24** |
| | Margin (without VAT) | 38.24 / 100 | 38.24% (31.87% on the price with VAT) |
| | Home currency | 38.24 × 110 | 4,206.40 INR |

- Break-even price: `p = 1/1.2 − 0.10 = 0.733333` and `a = 0.733333 × (1 − 0.02) = 0.718667`, so
  `x* = 48 / 0.718667 = 66.790353…`. **Break-even price: 66.80 GBP.**
- Break-even exchange rate: not applicable. No cost is in INR, so the rate does not change the GBP
  profit (`S = 0`).

### Summary

| # | Example | Expected profit | Margin (without tax) | Break-even price (rounded up) | Exact `x*` | Break-even rate |
|---|---|---|---|---|---|---|
| 1 | IN→US DAP | 58.24 USD | 58.24% | 32.47 | 32.4675 | 27.2727 |
| 2 | IN→US DDP | 50.24 USD | 50.24% | 41.75 | 41.7440 | 30.0613 |
| 3 | UK, seller VAT | 40.00 GBP | 40.00% | 65.46 | 65.4545 | n/a |
| 4 | UK, 5% returns | 36.20 GBP | 36.20% | 68.04 | 68.0383 | n/a |
| 5 | No new costs (demo) | 6.78 USD | 18.83% | 28.04 | 28.0342 | 60.8865 |
| 6 | Loss | −2.13 USD | −7.09% | 32.47 | 32.4675 | 90.9091 |
| 7 | Order fee, 3 units | 39.50 GBP | 39.50% | 66.14 | 66.1364 | n/a |
| 8 | All-in rate 82.32 | 59.43 USD (4,892.16 INR) | 59.43% | 32.47 | 32.4675 | 26.7273 |
| 9 | UK, marketplace VAT | 40.00 GBP | 40.00% | 65.46 | 65.4545 | n/a |
| 10 | Example 9, INR home currency | 38.24 GBP (4,206.40 INR) | 38.24% | 66.80 | 66.7904 | n/a |

---

## 15. Evaluator plan

### 15.1 Files (stage 1: hidden)
All new code goes in the pack's independent calculation package. No protected file changes. There is
no API route, no UI, and no change to Studio, Legends or saved analyses.

- `backend/finance/calc/costmodel/`:
  - `inputs.py`: the request model and validation, including `FX_FEE_DOUBLE_COUNTED`;
  - `vocab.py`: the A-1 and A-2 category extension, versions, warning codes and the feature-switch
    constant;
  - `evaluate.py`: the lines of section 4, the order of section 5, and returns (section 8);
  - `breakeven.py`: sections 10.1 and 10.2;
  - `result.py`: section 9 and the version fields of section 12.
- `backend/tests/calc/test_calc_layering.py`: one new row, `costmodel` → `money`, `errors`,
  `costlines`. It sits at the engines level and needs no reference data, because every rate is typed.
- **The feature switch is a code constant, `COST_MODEL_ENABLED = False`**, not an environment
  variable. Stage 1 has nothing that reads it except a test that it is off.

**Preview (stage 3, built, switched off).** `backend/finance/fullcosts/` adds one route,
`POST /api/v1/cost-model/evaluate`, registered only while `COST_MODEL_ENABLED` is true. It takes inputs
only, shares the Studio rate limit, and returns the result, cost lines, reasons, versions and today's
quick estimate for the same basic inputs. The screen is `components/costmodel/` and `lib/costmodel/`,
with its own switch in `lib/costmodel/config.ts`. Both switches must be on. Saving, sensitivity, the AI
Analyst and Market Legends do not use it. The form of 13.2 differs in one point: "Fees include VAT" is
a sentence telling sellers who are not VAT-registered what to type, not a setting.

### 15.2 Tests
- `test_costmodel_examples.py`: the ten examples above.
  - Displayed values, line by line, are compared with exact `Decimal` equality.
  - Unrounded values that terminate are compared exactly.
  - Unrounded values that do not terminate are compared to 50 decimal places. At precision 60, the
    last digits depend on the order of operations.
- `test_costmodel_parity.py`: the CA-2 method under CM-1.
  - At least 1,000 generated inputs with no new costs.
  - Profit, total costs, margin and break-even price are compared with
    `finance.engine.calculate_unit_economics`, and the break-even rate with the Studio `_break_even_fx`.
  - Relative tolerance 1e-12, with an absolute floor of 1e-12 × the larger of the price and the
    total costs, because a profit near zero is the difference of two much larger floats.
  - The break-even rate tolerance grows by `(price + freight) / D`, because `r* = S/D` loses
    precision in float64 as `D` shrinks.
  - Where the two disagree on whether a break-even exists, the input must sit exactly on the
    boundary (fees of exactly 100%, or `D` exactly zero).
  - "Possible" against "impossible" break-even is compared exactly.
  - This is the only module that imports the legacy engine (pack import-boundary rule).
- `test_costmodel_breakeven.py`:
  - at least 1,000 generated inputs using the new costs, where the unrounded expected profit at the
    exact `x*` is zero;
  - the rounded-up price is never loss-making;
  - the evaluator matches an independent closed form of section 10.1 (`A` and `B` for every FX-fee
    piece), written in the test from the spec;
  - cases with no break-even;
  - zero costs.
- `test_costmodel_inputs.py`:
  - invalid input;
  - `FX_FEE_DOUBLE_COUNTED`;
  - costs the buyer pays are never counted;
  - VAT is removed exactly once under both `taxAccountedBy` values;
  - the 5-day rate warning;
  - `RETURNS_IMPROVE_PROFIT`;
  - the feature switch is off.
- `backend/tools/check_m1_guards.py` must still print OK.

### 15.3 Switching Studio over safely (later stages)
1. **Dark** (stage 1, this build). The evaluator and tests ship with no UI change. The legacy path
   keeps serving every user.
2. **Shadow.** In development and tests, every Studio request with no new costs also runs through the
   cost model and is compared under CA-2. Any difference fails CI.
3. **Opt-in preview.** New analyses can choose "Cost model 2.0 (preview)" when
   `COST_MODEL_ENABLED` is true. Results show the version and the "Rate entered on" date.
4. **Default for new analyses** only after the golden and parity suites have passed and the tax items
   have had a professional check.
5. **Saved analyses and cards** stay on `legacy-1.0` until the user explicitly recalculates them
   (section 12).
6. **Rollback.** Setting the constant to false and deploying returns every user to the legacy path.
   Saved format-2 analyses keep their version and open read-only with a notice while the switch is
   off.

---

## 16. Decisions

| ID | Question | Decision (revision 2) |
|---|---|---|
| O-1 | Which break-even price is shown? | One: `x*` rounded up to the next cent. The exact value stays in the result data. Verification loop removed (CM-1) |
| O-2 | US customs value | Typed only. The price-based option is removed from 2.0 (T-A4) |
| O-3 | A separate payout rate | Not in 2.0 |
| O-4 | A negative returns line | Keep the value and show `RETURNS_IMPROVE_PROFIT` |
| O-5 | Schema additions | Approved with the revision-2 changes (section 3.2) |
| CM-1 | Rounding | Calculate unrounded, round only for display (section 11) |
| CM-2 | Typed-rate date | "Entered on"; warn after 5 days (section 6.2) |

---

## 17. Verification and changes

| Check | By | Result |
|---|---|---|
| Revision 1 examples computed from the rules with `Decimal` | Author's script (scratch only) | As tabled in revision 1 |
| Revision 1 independent recalculation from the written rules, plus example 5 against the real legacy engine | Read-only reviewer that did not write this document | All nine agreed; seven wording ambiguities fixed |
| Revision 1 independent recalculation by the product owner | Product owner | All nine profits and exact break-evens matched |
| Revision 2 examples (all ten) | The stage-1 evaluator's golden tests (`test_costmodel_examples.py`) | All ten match |
| Stage-1 evaluator against the spec | Read-only reviewer given only this document and the diff, with its own Decimal oracle | No calculation errors in sections 4, 5, 8 and 10; edge cases and test gaps fixed (input limits, status from unrounded profit, rate dates, scope B home-currency costs, a separate flat payment fee per order) |
| Professional tax review | Not done | **Required** before any tax result is shown as correct |

**Revision 2 changes:**
- removed the price-based customs value, and recorded the returns-term issue (T-A4);
- adopted CM-1 unrounded calculation, which changes the example 6 margin to −7.09%;
- one break-even price, rounded up;
- no import VAT lines and no `TAX_DOUBLE_COUNTED`; a VAT hint added to "Other costs";
- scope B home currency and example 10;
- return assumptions shown beside the return rate;
- "rate entered on" with a 5-day warning (CM-2);
- a code-constant feature switch;
- decisions O-1 to O-5 recorded;
- "outbound costs already spent" now lists insurance, brokerage, packaging and other costs.
