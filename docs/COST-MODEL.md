# MarginX — Cost Model Specification

Status: **draft for review**. Calculation version described here: **`cost-model-2.0`**.
This document is a specification only. No calculator code implements it yet.

---

## 0. Sources and authority

**The Closure Pack is not in the repository.** The "MarginX — Phase 0 Closure and M1 Start Pack" was
searched for in the tracked files and in the full git history of every branch, and it is in neither.
The only reference is in `AGENT.md`, which says the pack's sections should be re-checked "when that
package is created". A copy of the PDF exists only as a local, git-ignored upload
(`.quorx/uploads/…Phase 0 Closure and M1 Start Pack.pdf`).

**This document replaces the pack for the scope below.** It is the in-repository authority for the
India → USA and UK → UK cost model. It keeps every pack decision it relies on and names each one where
it is used, so that nothing silently diverges:

- Decimal arithmetic, `ROUND_HALF_UP`, unrounded intermediates, rounded lines, and totals from
  rounded lines.
- Break-even solved on the unrounded model, then rounded up and verified (CA-3).
- Margin is rounded profit divided by rounded revenue (O-5).
- `dutyPayer` is `seller` or `buyer` (scenario request B3).
- `conversion_cost` has a `rate` parameter and a `flow` of `sale_proceeds` or `supplier_payment`
  (B4, O-13).
- The parity method against the legacy engine is CA-2.

Where this document needs something the pack does not allow, it is listed as an addition in
section 3.2 and needs approval.

Code that already implements part of the pack and is reused here: `backend/finance/calc/costlines/`
(Cost-Line Schema 1.0, `SCHEMA_VERSION = "1.0"`).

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
| B | Stock already in the UK, sold to UK customers, priced in GBP | UK VAT accounted for by **the seller**, or by **the marketplace** |

**Out of scope for `cost-model-2.0`:**
- other lanes;
- reference-data lookups of duty or tax rates (all rates are typed by the user);
- US state sales tax amounts;
- US merchandise processing and harbour fees;
- low-value import exemptions;
- Indian export incentives and GST refunds;
- UK VAT registration thresholds;
- income tax;
- multi-currency payouts beyond one conversion;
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
| `rate` | Typed exchange rate, quoted as today (`source_per_target`: units of cost currency per one unit of selling currency, e.g. 84 INR per USD; or `target_per_source`) |
| `f` | Sum of percentage marketplace and payment fees, as fractions |
| `k` | Fee base factor: 1 when fees are charged on the price with tax (default), `1/(1+t)` when charged on the price without tax |
| `φ` | FX fee on the converted payout, as a fraction. Zero when the payout is not converted, or when the rate includes the provider's margin |
| `F` | Fixed costs per unit in the selling currency: converted costs, fixed duty, and flat per-order fees divided by units per order (flat fees enter `F` as `(1 − φ) × fee / units`, because they also reduce the payout the FX fee is charged on; section 10.1) |
| `ρ` | Return rate, as a fraction of orders |
| Selling currency | The currency of `x`; every result is stated in it |
| Home currency | The seller's settlement currency (INR in scope A, GBP in scope B) |
| Profit if kept | Per-unit profit when the customer keeps the item |
| Expected profit | Profit after expected returns; this is the headline profit |

All rates in rules are fractions, as the pack requires: 12% is stored as `0.12`.

---

## 3. Cost lines

### 3.1 Reuse of Cost-Line Schema 1.0

Every cost is a `CostLine` exactly as defined in `backend/finance/calc/costlines/models.py`. That
includes `line_type`, `category`, `owner_engine`, `payer`, `price_dependency`, `allocation`,
`original` and `converted` amounts, `rounding`, `fx`, `calculation`, `rule_ref`, `origin`, `status`
and `provenance`.

The following are reused unchanged:
- the existing categories and their owners (`CATEGORY_OWNER`);
- the payer values (`seller`, `buyer`, `third_party`);
- the allocation bases (`per_unit`, `per_order`, `per_shipment`);
- the rule types:
  - `percentage_of_base` for fees, duty, VAT and percentage advertising;
  - `flat_amount` for typed costs;
  - `conversion_cost` for the FX fee, with `flow = sale_proceeds`;
  - `valuation_basis` for the customs value;
  - `composite_sequence` for the order of section 5.

A cost whose payer is `buyer` is listed for transparency but never reduces seller profit. This matches
pack golden G: "dutyPayer buyer → duty line with payer buyer".

### 3.2 Additions needed (schema 1.0 → 1.1, additive only)

| # | Addition | Where | Why |
|---|---|---|---|
| A-1 | Category **`advertising`**: owner `scenario_inputs`, line type expense | `CATEGORY_OWNER`, `CATEGORY_LINE_TYPE` | Advertising per unit, or as a percentage of the price |
| A-2 | Category **`returns`**: owner `scenario_inputs`, line type expense | same | The expected-returns line of section 8 |
| A-3 | `priceTaxTreatment` value **`tax_inclusive`**, plus a new request field **`priceTaxRate`** | Scenario request (B3) | The pack allows only `tax_exclusive`; UK prices include VAT |
| A-4 | Request field **`taxAccountedBy`**: `seller` \| `marketplace` | Scenario request | Scope B variants |
| A-5 | Fx field **`includes_provider_margin`** (boolean, default false) | `Fx` model | Decides whether an FX fee line may exist (section 6.3) |
| A-6 | `base_ref` values **`price_with_tax`**, **`price_without_tax`**, **`payout`**, **`customs_value`** | Rule catalogue | Names the calculation bases used in section 4 |
| A-7 | Request fields **`returnRate`**, **`refundShare`**, **`feeRefundShare`**, **`returnShipping`**, **`recoveredValue`** | Scenario request | Section 8 |
| A-8 | Run-result fields **`calculationVersion`**, **`rateSource`**, **`rateDate`**, **`profitIfKept`**, **`expectedProfit`**, **`marginWithTax`**, **`lowestPriceNoLoss`** | Run result (L) | Sections 9, 10 and 12 |
| A-9 | Warning codes **`FX_FEE_DOUBLE_COUNTED`**, **`TAX_DOUBLE_COUNTED`**, **`RETURNS_IMPROVE_PROFIT`** | Error registry (J2) | Sections 6.3, 7.4 and 8 |

**Nothing else changes.** `units_in_basis` on `Allocation` already covers multi-unit order fees.

---

## 4. Cost catalogue

Each cost has a rule, a calculation base, a currency, a condition, and a payer.

| Cost (category) | Rule | Base | Currency | Condition | Who pays |
|---|---|---|---|---|---|
| Product cost (`product_cost`) | `flat_amount`, per unit | — | As typed (INR in A, GBP in B) | Always | Seller |
| Packaging (`packaging`) | `flat_amount`, per unit or per order | — | As typed | Optional | Seller |
| Other costs (`other`) | `flat_amount` | — | As typed | Optional | Seller |
| Freight to the customer or warehouse (`freight`) | `flat_amount`, per unit or per shipment | — | As typed (INR in example 1) | Scope A | Seller |
| Insurance (`insurance`) | `flat_amount` or `percentage_of_base` on the customs value | `customs_value` | Selling | Optional | Seller |
| Customs brokerage (`brokerage`) | `flat_amount`, per shipment | — | Selling | DDP | Seller |
| Import duty (`customs_duty`) | `percentage_of_base`, rate typed | `customs_value` (typed, fixed by default) | Selling | Scope A | `dutyPayer`: buyer under **DAP** (listed, not counted), seller under **DDP** **[Needs professional check]** |
| Import VAT (`import_tax`) | `percentage_of_base` | Customs value plus duty | Selling | Only lanes that import into a VAT country. **Not created in A** (the USA has no import VAT) or **B** (stock is already in the UK) | Seller, with a credit when reclaimable (section 7.4) **[Needs professional check]** |
| Sales tax or VAT in the price (`sales_tax`) | `percentage_of_base`: `x − x/(1+t)` | `price_with_tax` | Selling | B: `t` = 0.20. A: US sales tax is outside the price | Buyer; accounted for by the party in `taxAccountedBy` **[Needs professional check]** |
| Marketplace fee (`marketplace_fee`) | `percentage_of_base`, plus an optional `flat_amount` per order | `price_with_tax` (default) or `price_without_tax` | Selling | Always | Seller |
| Payment fee (`payment_fee`) | `percentage_of_base`, plus an optional flat amount per order | Same as the marketplace fee | Selling | When not included in the marketplace fee | Seller |
| Fulfilment (`fulfilment`) | `flat_amount`, per unit | — | Selling | Scope B (and A if used) | Seller |
| FX fee (`fx_cost`) | `conversion_cost`, `flow = sale_proceeds`, `rate = φ` | `payout` | Selling | Payout currency differs from the home currency **and** `includes_provider_margin` is false | Seller |
| Advertising (`advertising`, A-1) | `flat_amount` per unit, or `percentage_of_base` | `price_without_tax` | Selling | Optional | Seller |
| Expected returns (`returns`, A-2) | `ρ × (profit if kept − result of a returned order)` | Section 8 | Selling | `ρ > 0` | Seller |

Per-order and per-shipment amounts are divided by `units_in_basis`, the units per order or shipment,
to give a per-unit line.

---

## 5. Calculation order

The evaluator runs these steps in this order (`composite_sequence`). Each step reads only the
**unrounded** values of earlier steps (pack policy). In particular:
- the FX fee is `φ` times the unrounded payout;
- the returns line uses the unrounded profit if kept and the unrounded returned result.

Every line is then rounded to the selling currency's minor unit with `ROUND_HALF_UP`, and totals and
profit come from the rounded lines.

1. **Convert costs to the selling currency.**
   - `source_per_target`: `amount / rate`.
   - `target_per_source`: `amount × rate`.
   - The conversion is the same as today's Studio (`service.py` `_to_target`).
2. **Remove tax included in the price.**
   - `x_net = x / (1 + t)`.
   - The `sales_tax` line is `x − x_net`, rounded.
   - The rounded price without tax is `x` minus the rounded tax line, so the two lines always add up
     to `x`.
   - Under scope A, `t = 0`.
3. **Duty.** `customs_duty = duty rate × customs value`. It counts towards seller profit only when
   `dutyPayer = seller` (DDP).
4. **Marketplace and payment fees.** Percentage fees are `f × base`, where the base is `x` (default)
   or `x_net`. Flat per-order fees are separate lines, each divided by the units per order. In this
   document `fees` means both together: the percentage fees and the flat per-order fees.
5. **Payout**, which is what the marketplace pays the seller per unit:
   - `taxAccountedBy = seller` (or no tax): `payout = x − fees`. The seller then remits the tax
     itself.
   - `taxAccountedBy = marketplace`: `payout = x − sales_tax − fees`.
   - Duty, freight, product cost and other costs are paid by the seller outside the payout.
6. **FX fee on the converted payout.**
   - The payout is converted into the home currency, and the provider charges `φ` of the converted
     amount.
   - Restated in the selling currency at the same rate, the line is `φ × payout`.
   - No line is created if `includes_provider_margin` is true (section 6.3).
7. **Profit if kept:**
   `profit_if_kept = x_net − fees − fx_fee − (converted costs + seller duty + other selling-currency
   costs)`.
   The tax line is never a seller cost: removing it in step 2 is its whole effect.
8. **Expected returns, last:**
   `expected_profit = (1 − ρ) × profit_if_kept + ρ × returned_result = profit_if_kept − returns_line`.

Steps 1 to 7 with no new costs reproduce today's engine exactly (example 5).

---

## 6. Exchange rates

### 6.1 Quote and conversion
The rate keeps today's two quotes and today's conversion. One typed rate converts both the
source-currency costs and the payout. A separate payout rate is open decision O-3.

### 6.2 Rate source and rate date
Every result and every saved analysis carries these fields:
- `rateSource`: `typed`, or a provider identifier;
- `rateDate`: the date the rate was observed (ISO date). For a typed rate, this is the date the user
  confirms, and today by default;
- `includes_provider_margin`.

The pack's freshness policy applies unchanged: an observation older than 48 hours is `stale`, and the
result shows `FX_STALE`.

### 6.3 FX fee, and no double counting
- The FX fee exists only when the payout must be converted.
- If the typed rate is the provider's all-in rate (`includes_provider_margin = true`), the FX fee line
  is **not created**. Entering an FX fee as well is rejected with `FX_FEE_DOUBLE_COUNTED`.
- With a mid-market rate and a 2% fee, or the all-in rate (mid × 0.98) and no fee, the
  **home-currency profit is identical**. Only the selling-currency restatement differs, because a
  different rate is used to restate it (example 8). The result therefore also shows the profit in the
  home currency whenever the rate includes the provider margin.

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
- T-A4: The customs value is typed, and the duty is then a fixed cost. An optional mode, "customs
  value = price without tax", makes duty proportional to the price (section 10.1). Which valuation US
  customs accepts is a professional question. **[Needs professional check]**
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

### 7.3 Margin and tax
- Margin is calculated on the price **without tax**: `expected profit / x_net` (O-5: rounded profit
  divided by rounded revenue, where revenue is `x_net`).
- The margin on the price **with tax**, `expected profit / x`, is shown separately with that label.
- Under scope A the two are equal.

### 7.4 Import VAT and sales VAT are never counted twice
Validation rules:

1. Tax included in the price is removed once, in step 2. It is never also a cost line that reduces
   profit.
2. An `import_tax` line paid by the seller, in a run where the seller accounts for the sales VAT and
   is VAT-registered, must have a `credit` line of the same amount offsetting it. The credit is the
   reclaim, under pack rule O-2.
3. If the product cost is marked as including import VAT **and** an `import_tax` line exists, the run
   is rejected with `TAX_DOUBLE_COUNTED`.
4. The same rejection applies to a `sales_tax` line with payer `seller` while the price is
   `tax_exclusive`, when the user has also entered that tax as an "other" cost.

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
                − outbound costs already spent (freight, fulfilment, seller duty, per-unit advertising)
                − percentage advertising (rate × x_net; already spent on the sale)
                − product_cost
                + recoveredValue
                − returnShipping
```

- `refundShare` (default 1) is the share of the price refunded. Tax is refunded in the same
  proportion (T-B7).
- `feeRefundShare` (default 1) is the share of percentage fees the marketplace returns. A
  marketplace that keeps a refund administration fee is entered as a lower share.
- `recoveredValue` (default 0, in the selling currency) is what the returned stock is worth again. It
  must not exceed the converted product cost.
- Duty is not assumed refundable. **[Needs professional check]**
- If `returns_line` comes out negative, the run keeps the value and shows `RETURNS_IMPROVE_PROFIT`.
  Whether such a line should be a credit is open decision O-4.
- Expected returns are always applied last, after profit if kept.
- `returned_result` is linear in `x` while `returned_payout ≥ 0`. With a full refund and full fee
  refund the returned payout is zero or negative, so no FX fee applies.
- Where the returned payout changes sign within the price range searched, the break-even solver is
  piecewise, as the pack already allows (piecewise break-even, CA-3 and CA-9).

---

## 9. Results on every run

| Result | Definition |
|---|---|
| Profit if kept | Step 7, from rounded lines |
| **Expected profit** (headline) | Step 8, from rounded lines |
| **Margin** | Rounded expected profit ÷ rounded `x_net`, to two decimals (O-5) |
| Margin on price with tax | Rounded expected profit ÷ `x`, labelled separately |
| Payout per unit | Step 5 |
| Profit in home currency | Shown when the payout is converted: the **unrounded** expected profit restated at the typed rate (`× rate` for `source_per_target`, `÷ rate` for `target_per_source`), then rounded to the home currency's minor unit. Example 8: 59.428571 × 82.32 = 4,892.16 INR, not 59.43 × 82.32 |
| Break-even price, rounded-up break-even (CA-3), break-even exchange rate | Section 10 |
| `calculationVersion`, `rateSource`, `rateDate`, `includes_provider_margin` | Section 12 |

---

## 10. Break-even

### 10.1 Break-even price
Every new cost is linear in `x` (fixed, or proportional to `x`, `x_net` or the payout), so expected
profit is `E(x) = A·x − B`.

Profit if kept is `a·x − F`, where `F` counts each flat per-order fee as `(1 − φ) × fee / units`
(it reduces the payout, so it also reduces the FX fee), and:
- payout fraction `p = 1 − f·k` when the seller accounts for tax, or `1/(1+t) − f·k` when the
  marketplace does;
- `a = 1/(1+t) − f·k − φ·p`;
- if the customs value follows the price (T-A4 option), subtract `duty rate/(1+t)` from `a`;
- percentage advertising subtracts its rate `/(1+t)` from `a`.

The returned result is `aR·x − CR`, where:
- `pR = (1 − refundShare)·q − (1 − feeRefundShare)·f·k`, where `q = 1` when the seller accounts for
  tax and `1/(1+t)` when the marketplace does;
- `aR = (1 − refundShare)/(1+t) − (1 − feeRefundShare)·f·k − φ·pR − (percentage advertising)/(1+t)`;
- `CR = flat per-order fees per unit × (1 − φ) + outbound + product − recovered + return shipping`.

These hold while `returned_payout ≥ 0`. Otherwise drop the `φ` terms from `aR` and `CR` (the FX fee is
zero), and the solver is piecewise (section 8).

```
A = (1 − ρ)·a + ρ·aR          B = (1 − ρ)·F + ρ·CR          x* = B / A      (exists when A > 0)
```

If `A ≤ 0`, no price breaks even, and the run says so (as today, when fees are 100% or more).
`x*` is the price the customer pays: with tax under scope B, without tax under scope A.

The result shows two numbers:
- **Break-even price**: `x*`, computed on the unrounded model and shown to two decimals. This is
  today's Studio behaviour: example 5 shows 28.03, as the Studio does now.
- **Rounded-up break-even (CA-3)**, the pack's headline: `x*` rounded **up** to the next price
  increment, then checked through the rounded pipeline (adding one increment when needed, at most 10
  times, else `BREAK_EVEN_UNVERIFIED`).
  - This is a price that is verified not to lose money.
  - It is **not** always the lowest such price: rounding the lines can make the cent below also
    give 0.00 (examples 2 and 5).

These differ only when `x*` is not a whole number of cents. Open decision O-1 asks which of the two is
the headline.

### 10.2 Break-even exchange rate
Only costs in the source currency depend on the rate. Let:
- `S` = expected source-currency costs per unit (product and freight in INR are spent in both the
  kept and the returned case);
- `D` = the **unrounded** expected profit plus `S/rate`. Equivalently, `D` is every term that does
  not depend on the rate, computed on the unrounded model. Using the rounded profit would move `r*`
  away from today's engine (example 5 would give 60.8837 instead of 60.8865).

```
source_per_target:  r* = S / D          target_per_source:  r* = D / S
```

These are today's formulas (`service.py` `_break_even_fx`), extended with the new selling-currency
costs inside `D`. The same rules carry over:
- it is not applicable when `S = 0`;
- it is unreachable when `D ≤ 0`;
- the cushion is the adverse move as a percentage of the current rate, negative when the run already
  loses money.

The FX fee depends on the payout, not on the rate, so it stays inside `D`. With an all-in rate, `r*`
is itself an all-in rate (example 8).

---

## 11. Precision and rounding

The pack policy applies unchanged:
- `Decimal`, context precision 60, `ROUND_HALF_UP`, traps on;
- unrounded intermediates;
- each line rounded to the selling currency's minor unit;
- totals and profit from rounded lines;
- exact break-even values stored to 10 decimals, inverted rates to 16.

Worked examples show the line amounts to two decimals, and four decimals where an unrounded value
matters.

---

## 12. Versions and saved analyses

- Every run result carries `calculationVersion`:
  - `legacy-1.0` for today's engine path;
  - `cost-model-2.0` for this model.
- Every saved analysis records the same version, together with `rateSource`, `rateDate` and
  `includes_provider_margin`. This becomes saved-analysis store format 2.
- **Old analyses never change silently.**
  - Store format 1 records load as `calculationVersion = legacy-1.0`, `rateSource = typed`, and
    `rateDate = not recorded`.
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
| 9 | Exchange rate, plus "rate includes provider margin" | ✓ | — |
| 10 | FX fee % of payout | ✓ (hidden when 9 includes the margin) | — |
| 11 | Return rate % | ✓ | ✓ |
| + | Customs value and duty rate | DDP only (2 fields) | — |

Scope A with DDP shows 12 fields. Scope B shows 9.

### 13.2 More costs (collapsed)
- Other costs and packaging.
- Insurance and brokerage.
- Per-order fee and units per order.
- Advertising, per unit or %.
- Return details: refund share, fee refund share, return shipping, recovered value.
- Fee base (price with or without tax).
- Customs value mode.
- Rate source and rate date.
- "Fees include VAT", for unregistered sellers.

Today's seven Studio fields map one to one onto this form: shipping goes to freight in the selling
currency, and "other fixed costs" goes to "other costs". So a legacy analysis can be shown in the new
form without losing anything.

---

## 14. Worked examples

All amounts are per unit. Lines are rounded half-up to the minor unit.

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
| | Home currency | 88 × 84 = 7,392 INR; −2% = 7,244.16 INR; − 2,352 INR | 4,892.16 INR |

Break-even price: `a = 1 − 0.12 − 0.02 × 0.88 = 0.8624` and `F = 28`, so
`x* = 28 / 0.8624 = 32.4675`.
- **Break-even price: 32.47 USD.**
- Rounded-up break-even (CA-3): 32.47.

Break-even exchange rate: `S = 2,352 INR` and `D = 58.24 + 28 = 86.24`, so
`r* = 2352 / 86.24 = 27.2727` INR per USD. The cushion is 67.53%.

### Example 2: same, DDP

Changes from example 1: duty is paid by the seller, the typed customs value is 80.00 USD, and the
example duty rate is 10%.

| Step | Line | Rule | Amount (USD) |
|---|---|---|---|
| 1 | Product + freight | as example 1 | 28.00 |
| 3 | Duty | 0.10 × 80.00 (fixed: customs value typed) | 8.00 |
| 4–6 | Fees, payout, FX fee | as example 1 | 12.00 / 88.00 / 1.76 |
| 7 | **Profit if kept** | 100 − 12 − 1.76 − 28 − 8 | **50.24** |
| | **Expected profit** | ρ = 0 | **50.24** (margin 50.24%) |

Break-even price: `x* = (28 + 8) / 0.8624 = 41.7440`.
- **Break-even price: 41.74 USD.**
- Rounded-up break-even (CA-3): **41.75**.
  - At 41.74 the rounded lines already give a profit of exactly 0.00: fees 5.0088 → 5.01, FX fee
    0.7346 → 0.73.
  - CA-3 starts from the exact value and rounds up, so its headline is still 41.75.

Break-even exchange rate: `D = 50.24 + 28 = 78.24`, so `r* = 2352 / 78.24 = 30.0613`. The cushion is
64.21%.

### Example 3: UK → UK, VAT accounted for by the seller

Inputs:
- price 120.00 GBP including 20% VAT;
- product 40.00, fulfilment 8.00;
- fees 10% of the price with VAT;
- no FX.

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

Break-even price: `a = 1/1.2 − 0.10 = 0.733333`, so `x* = 48 / 0.733333 = 65.4545` (including VAT).
- **Break-even price: 65.45 GBP.**
- Rounded-up break-even (CA-3): **65.46**.
- At 65.45 the rounded lines give −0.01: VAT 10.9083 → 10.91, price without VAT 54.54, fees
  6.545 → 6.55, so 54.54 − 6.55 − 48 = −0.01.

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
- `x* = 68.0383`.
- **Break-even price: 68.04 GBP.** Rounded-up break-even (CA-3): 68.04.

### Example 5: no new costs, matching today's engine

The Studio demo, entered as cost-model inputs with every new cost at zero.

Inputs:
- price 36.00 USD;
- product 1,400 INR, other 100 INR, shipping 6.00 USD;
- rate 84;
- platform fee 12%, payment fee 2.9%;
- no tax, duty, FX fee or returns.

| Step | Line | Rule | Unrounded | Line (USD) |
|---|---|---|---|---|
| 1 | Product | 1400 / 84 | 16.666667 | 16.67 |
| 1 | Other | 100 / 84 | 1.190476 | 1.19 |
| 1 | Shipping | USD | 6 | 6.00 |
| 4 | Platform fee | 0.12 × 36 | 4.32 | 4.32 |
| 4 | Payment fee | 0.029 × 36 | 1.044 | 1.04 |
| 7 | **Profit if kept = expected** | 36 − 29.22 | 6.778857 | **6.78** |

Comparison with today's engine:

| Result | Today's engine (unrounded, as shown) | Cost model |
|---|---|---|
| Profit | 6.778857 (shown 6.78) | 6.78 from rounded lines; the unrounded shadow is 6.778857 |
| Margin | 18.8302% (shown 18.83%) | 6.78 / 36 = 18.83% |
| Break-even price | 28.0342 (shown 28.03) | `x* = 23.857143 / 0.851 = 28.0342` → **28.03**; rounded-up break-even (CA-3) 28.04 (28.03 already gives 0.00 through the rounded lines) |
| Break-even rate | 60.8865, cushion 27.52% | `S = 1500`, `D = 36 × 0.851 − 6 = 24.636` → 60.8865, 27.52% |

The unrounded shadow aggregate equals the engine at relative tolerance 1e-12, which is the pack's
CA-2 parity test.

### Example 6: a loss

Example 1 at a price of 30.00 USD.

| Step | Line | Rule | Amount (USD) |
|---|---|---|---|
| 1 | Product + freight | | 28.00 |
| 4 | Fees | 0.12 × 30 | 3.60 |
| 5 | Payout | 30 − 3.60 | 26.40 |
| 6 | FX fee | 0.02 × 26.40 = 0.528 | 0.53 |
| 7 | **Profit if kept = expected** | 30 − 3.60 − 0.53 − 28 | **−2.13** (status LOSS) |
| | Margin | −2.13 / 30 | −7.10% |

The break-even price is unchanged at **32.47**, above the current price.

Break-even exchange rate: `D = 25.872`, so `r* = 2352 / 25.872 = 90.9091`. The rupee would have to
weaken to 90.91 per USD. The cushion is −8.23%, negative because the run already loses money.

### Example 7: multi-unit order fee

Example 3, plus a marketplace fee of 1.50 GBP per order, with 3 units per order (`allocation:
per_order`, `units_in_basis = 3`).

| Step | Line | Rule | Amount (GBP) |
|---|---|---|---|
| 4 | Order fee per unit | 1.50 / 3 | 0.50 |
| 7 | **Profit if kept = expected** | 40.00 − 0.50 | **39.50** per unit (118.50 per order) |
| | Margin (without VAT) | 39.50 / 100 | 39.50% (32.92% on the price with VAT) |

For comparison, a single-unit order bears the full 1.50 and makes 38.50.

Break-even price: `x* = 48.50 / 0.733333 = 66.1364`, so **66.14 GBP**.

### Example 8: the rate includes the provider's margin

Example 1, but the user types the provider's all-in rate, 84 × (1 − 0.02) = **82.32**, and ticks
"rate includes provider margin". No FX fee line exists, and entering one is rejected
(`FX_FEE_DOUBLE_COUNTED`).

| Step | Line | Rule | Amount (USD) |
|---|---|---|---|
| 1 | Product | 1680 / 82.32 = 20.408163 | 20.41 |
| 1 | Freight | 672 / 82.32 = 8.163265 | 8.16 |
| 4–5 | Fees, payout | as example 1 | 12.00 / 88.00 |
| 6 | FX fee | not created | — |
| 7 | **Profit if kept = expected** | 88 − 20.41 − 8.16 | **59.43** |
| | Home currency | 88 × 82.32 = 7,244.16 INR; − 2,352 INR | **4,892.16 INR**, the same as example 1 |

- The USD figure (59.43 against 58.24) differs only because it is restated at 82.32 instead of 84.
  The seller's real profit, in INR, is identical.
- Break-even price: `x* = 28.571429 / 0.88 = 32.4675`, so **32.47**, the same as example 1.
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

Break-even price: 65.45 (rounded-up break-even, CA-3: 65.46), the same as example 3.

VAT is removed once in both variants; only who remits it changes. **[Needs professional check]**

### Summary

| # | Example | Expected profit | Margin (without tax) | Break-even price | Rounded-up break-even (CA-3) | Break-even rate |
|---|---|---|---|---|---|---|
| 1 | IN→US DAP | 58.24 USD | 58.24% | 32.47 | 32.47 | 27.2727 |
| 2 | IN→US DDP | 50.24 USD | 50.24% | 41.74 | 41.75 | 30.0613 |
| 3 | UK, seller VAT | 40.00 GBP | 40.00% | 65.45 | 65.46 | n/a |
| 4 | UK, 5% returns | 36.20 GBP | 36.20% | 68.04 | 68.04 | n/a |
| 5 | No new costs (demo) | 6.78 USD | 18.83% | 28.03 | 28.04 | 60.8865 |
| 6 | Loss | −2.13 USD | −7.10% | 32.47 | 32.47 | 90.9091 |
| 7 | Order fee, 3 units | 39.50 GBP | 39.50% | 66.14 | 66.14 | n/a |
| 8 | All-in rate 82.32 | 59.43 USD (4,892.16 INR) | 59.43% | 32.47 | 32.47 | 26.7273 |
| 9 | UK, marketplace VAT | 40.00 GBP | 40.00% | 65.45 | 65.46 | n/a |

---

## 15. Evaluator plan

### 15.1 Files
All new code goes in the pack's independent calculation package. No protected file changes.

- `backend/finance/calc/costlines/vocab.py`: additions A-1 and A-2, schema 1.1.
- `backend/finance/calc/costmodel/`:
  - `inputs.py`: request fields A-3 to A-7, validation, and the double-counting checks of 6.3 and
    7.4;
  - `lines.py`: builds the cost lines of section 4;
  - `sequence.py`: the order of section 5;
  - `returns.py`: section 8;
  - `breakeven.py`: sections 10.1 and 10.2, with the CA-3 verification loop;
  - `result.py`: section 9 and the version fields of 12.
- Corridor configuration for `IN-US` (DAP and DDP) and a new `GB-GB`, with `dutyPayer` and
  `taxAccountedBy`.
- Frontend, later: a version-aware saved-analysis store (format 2) and the form of section 13. The
  legacy Studio path stays untouched.

### 15.2 Tests
- `backend/tests/calc/costmodel/test_examples.py`: the nine examples above as golden files, compared
  with exact `Decimal` equality (pack D1), including the unrounded values and both break-even
  numbers.
- `test_parity_legacy_engine.py`: the CA-2 method.
  - For any input with no new costs, build the shadow aggregate from the unrounded lines.
  - Compare it with `finance.engine.calculate_unit_economics` and the Studio break-even rate at
    relative tolerance 1e-12. "Possible" against "impossible" is compared exactly.
  - Assert that the displayed profit lies within (counted lines + 1) × half a minor unit.
  - Generated inputs plus the demo and saved-analysis fixtures.
  - This is the only test module allowed to import the legacy engine (pack import-boundary rule).
- `test_no_double_counting.py`: `FX_FEE_DOUBLE_COUNTED` and `TAX_DOUBLE_COUNTED`; VAT removed exactly
  once under both `taxAccountedBy` values.
- `test_breakeven.py`: linear cases, `A ≤ 0`, round-up verification, and break-even rate parity with
  `service.py` when no new costs are present.
- `test_versions.py`: format-1 analyses load as `legacy-1.0` and produce byte-identical results to
  today's engine.
- `backend/tools/check_m1_guards.py` must still print OK, so protected files and the import boundary
  are unchanged.

### 15.3 Switching Studio over safely
1. **Dark.** The evaluator and tests ship with no UI change. The legacy path keeps serving every user.
2. **Shadow.** In development and tests, every Studio request with no new costs also runs through the
   cost model and is compared with CA-2. Any difference fails CI.
3. **Opt-in preview.** New analyses can choose "Cost model 2.0 (preview)" behind a feature flag,
   default off. Results show the version, rate source and rate date.
4. **Default for new analyses** only after the golden and parity suites have passed and the tax items
   have had a professional check.
5. **Saved analyses and cards** stay on `legacy-1.0` until the user explicitly recalculates them
   (section 12).
6. **Rollback.** Turning the flag off returns every user to the legacy path. Saved format-2 analyses
   keep their version and are re-run by the cost model only when it is enabled. Otherwise they open
   read-only with a notice.

Adding the flag needs an environment variable, which needs approval before it is added.

---

## 16. Open decisions

| ID | Question | Proposal |
|---|---|---|
| O-1 | Headline break-even: the exact value to two decimals (today's Studio, and the figures 32.47 / 41.74 / 65.45 in this brief) or the pack's CA-3 "rounded up and verified" (32.47 / 41.75 / 65.46)? | Show both. Call the first "Break-even price" and the second "Rounded-up break-even (CA-3)", and record the choice as a CA amendment. Neither label claims to be the lowest price with no loss: after line rounding, the cent below can also give 0.00 (examples 2 and 5) |
| O-2 | US customs value: typed only, or "price without tax" as an option? | Typed only in 2.0; the option behind More costs, marked for professional check |
| O-3 | A separate rate for converting the payout and for paying costs | Not in 2.0 |
| O-4 | A negative returns line: should it be a credit or allowed as negative? | Keep it with the warning in 2.0; decide with the J1 invariants (CL rules) |
| O-5 | Approve schema 1.1 additions A-1 to A-9 | Required before the evaluator starts |

---

## 17. Verification

| Check | By | Result |
|---|---|---|
| Examples computed from the rules with `Decimal` (half-up lines) | Author's script, scratch only, not committed | All nine as tabled |
| Independent recalculation from the written rules only, plus example 5 against the real legacy engine (`calculate_unit_economics`, `_break_even_fx`) | Read-only reviewer that did not write this document | All nine examples and the summary agree. Seven wording ambiguities were found and fixed in this version: unrounded `D`, the rounded-up break-even label, the home-currency formula, flat fees under an FX fee, unrounded bases for the FX fee and returns line, VAT and net-price rounding, and the returned-order payout, flat fees and advertising. No example number changed |
| Professional tax review | Not done | **Required** before any tax result is shown as correct |
