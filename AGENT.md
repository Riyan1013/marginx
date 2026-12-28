# MarginX: project notes

## What this is
MarginX is a margin and pricing calculator. A Next.js frontend (`app/`, `lib/finance/calculator.ts`) sits on a Python FastAPI backend (`backend/`). The backend has a legacy engine (`backend/finance/engine.py`, `schemas.py`, `routes.py`) and a new, independent calculation package, `backend/finance/calc/`, built milestone by milestone (M1-0, M1-1, ...) under the approved "Phase 0 Closure and M1 Start Pack" (decisions O-1 to O-22, CA-1 to CA-13).

Next.js here has breaking changes: read `node_modules/next/dist/docs/` before writing frontend code (see `AGENTS.md`).

## How to run
All backend commands run from `backend/` with the venv: `.\.venv\Scripts\python.exe`.
- Tests: `.\.venv\Scripts\python.exe -m pytest -q` (do not use bare `pytest`).
- Guards: `.\.venv\Scripts\python.exe tools/check_m1_guards.py` (must print `OK: ...`).
- Python 3.14.10 (`.python-version`; Render `PYTHON_VERSION`), Pydantic 2.14.1 are pinned by version tripwire tests (I-5).

## Status
- **M1-0 (guards): done.** Sealed manifest `backend/tools/protected_manifest.json` records six legacy file hashes, two guard file hashes and the import boundary.
- **M1-1 (`money`): implemented.**
- **M1-2 (`errors`) and `costlines`:** packages present in `finance/calc/` with tests (owner's work; not yet committed). Confirm their milestone status with the owner before building on them.
- **Scenario Studio: implemented** (branch `feature/scenario-studio`, not yet committed). Backend `finance/studio/` plus `POST /api/v1/studio/analysis`, and the Next.js dashboard (`components/studio/`, `lib/studio/`, `types/studio.ts`).
- **Plan B (not yet committed):** app shell + dashboard, Studio moved to `/studio`, saved analyses (`localStorage`, inputs only), `POST /api/v1/studio/sensitivity` + tornado/FX-curve charts, AI Analyst (`finance/analyst/`, `GET /api/v1/analyst/status`, `POST /api/v1/analyst/explain`).
- Full suite: **2102 passed, 1 warning** (httpx/starlette deprecation): 79 legacy, 1774 `tests/calc/`, 132 `tests/studio/`, 117 `tests/analyst/`. Guard script OK. `pnpm lint` and `pnpm build` clean.
- **Bulk check:** `/bulk` (`components/bulk/`, `lib/bulk/`) and `POST /api/v1/cost-model/bulk` (`backend/finance/fullcosts/bulk/`). It only calls the Full costs evaluator; its rate group is "bulk" in `finance/safety/limits.py`.
- AI Analyst verified only with mocks (no `GEMINI_API_KEY` / `GROQ_API_KEY` yet). Not started: server-side persistence (Supabase/PostgreSQL planned). Reference exchange rates: `backend/finance/rates/` (Frankfurter; tests must mock it).

## File map
```
backend/finance/engine.py, schemas.py, routes.py   legacy (PROTECTED, do not edit)
backend/finance/calc/                              new core; no imports from legacy
  __init__.py                                      docstring only
  money/                                           standard library only (E1)
    errors.py     MoneyError family; only INVALID_DECIMAL, SCALE_EXCEEDED, AMOUNT_OUT_OF_RANGE carry codes
    context.py    precision 60, ROUND_HALF_UP, traps; fresh context; mul/div/add/total
    rounding.py   RoundingMode, ModeSource, 4-level resolver, round_amount, round_up_to_increment, ratio/inverse rounding
    grammar.py    DecimalKind (MONEY, RULE_RATE, FX_RATE), parse_decimal, to_plain_string
    currency.py   Currency model, CurrencyProvider protocol, CurrencyTable (NO records)
  errors/, costlines/                              error registry/envelope; cost-line models and vocabulary
backend/finance/studio/                            Scenario Studio bridge; OUTSIDE calc/, so it may import engine.py
  service.py    pure: merge Best/Worst overrides, convert FX, call calculate_unit_economics, break-even FX, summary
  schemas.py    camelCase Pydantic request/response, extra="forbid", bounds
  routes.py     APIRouter /api/v1/studio, POST /analysis; engine errors -> 422
  sensitivity.py  analyse_sensitivity: +/-step per input and an FX curve, all via service.analyse_inputs (engine)
backend/finance/analyst/                           AI Analyst; never computes, only cites engine facts
  facts.py      engine results -> {id: Fact(label, display, value)}; ids have no digits; display rounding half-up
  grounding.py  {{fact.id}} placeholders; reject any digit outside them or unknown ids; render to segments
  service.py    rerun engine, ask providers in order, grounding check, one corrective retry per provider, fallback
  providers/    base.py (Provider protocol, Turn, ProviderReply, errors), _http.py (POST + error mapping),
                gemini.py (primary), groq.py (fallback), mock.py (scripted, for tests); default_providers()
  routes.py     /api/v1/analyst: GET /status, POST /explain (503 unconfigured, 502 AI failed, 422 invalid)
backend/main.py                                    includes the studio and analyst routers
backend/tests/calc/                                test_calc_*.py (unique basenames: tests/ has no __init__.py)
backend/tests/studio/                              test_studio_service.py, test_studio_api.py, test_studio_sensitivity.py
backend/tests/analyst/                             test_analyst.py (mock providers), test_analyst_providers.py (httpx.MockTransport)
backend/tools/check_m1_guards.py, protected_manifest.json   sealed guard and manifest
next.config.ts                                     rewrite /api/v1/* -> MARGINX_API_URL (default http://127.0.0.1:8000)
app/layout.tsx -> components/shell/app-shell.tsx (sidebar, engine status provider)
app/page.tsx -> components/dashboard/dashboard.tsx; app/studio/page.tsx -> components/studio/studio-entry.tsx -> studio-dashboard.tsx
app/analyses/page.tsx -> components/analyses/; lib/analyses/store.ts (localStorage), lib/analyst/api.ts
components/studio/sensitivity-panel.tsx (tornado + FX curve), analyst-panel.tsx (renders fact segments only)
lib/studio/    api.ts (fetch + 422 mapping), form.ts (string form, parsing, loc -> field), format.ts, demo.ts
```

## Decisions to keep
- `money` imports the standard library only. Pydantic is used in tests only. Enforced by `test_calc_layering.py` and the guard script.
- Rounding precedence, strongest first: rule, jurisdiction, currency, default (`ModeSource` values exactly `rule`, `jurisdiction`, `currency`, `default`). Supported modes: `ROUND_HALF_UP` (ties away from zero) and `ROUND_HALF_EVEN`.
- Decimal strings only: `[0-9]+(\.[0-9]+)?`. Order of errors: invalid grammar, scale exceeded, out of range. Limits: MONEY 6 fractional digits and at most 10^12; RULE_RATE 16 fractional digits and at most 10; FX_RATE 16 fractional digits and at most 21 total digits (leading zeros not counted).
- A zero never renders with a minus sign; the scale is kept (`-0.004` at 2 places gives `0.00`).
- Currency records are data, not code. `money` defines the model and lookup interface only; INR and USD records come from the reference-data fixture provider in M1-5. A test forbids hardcoded currency records in `money`.
- Never edit the six legacy files, `check_m1_guards.py`, `test_calc_guards.py` or the manifest by hand. Changes to them go through the guard tool's own reset/migrate flow, with a reason.
- No commits or tags unless the owner asks.
- **Scenario Studio:**
  - The backend is the only source of numbers. The UI does layout maths only (bar widths, ruler positions) and never derives a financial figure.
  - FX convention: `exchangeRate` = source units per 1 target unit (`1 USD = 84 INR`). Product cost and other fixed costs are source currency (divided by the rate); shipping and price are target currency; fees are percent of price.
  - Break-even rate `r* = S / (x(1-f) - T)`; cushion `(r - r*) / r * 100`. FX kind is `rate`, `unreachable` or `not_applicable`. Status tolerance `1e-9 * price`.
  - Best/Worst are partial overrides; a field equal to Base is not counted as changed.
  - Float64 via the legacy engine; max error vs a Decimal reference about 6.5e-14. No server-side rounding; display rounding only.
  - Golden demo (fictional leather wallet, INR to USD): net 10.2925 / 6.7789 / 1.3330; BE FX 54.8687 / 60.8865 / 74.6900. Pinned in `test_studio_service.py`.
  - React lint (react-hooks v7): no synchronous setState in effect bodies, no ref reads during render.
- **AI Analyst:**
  - The AI never writes a number. Facts come from rerunning the engine on the server; the answer may cite them only as `{{fact.id}}`, and any other number fails the check: any Unicode numeric character, or a number word (cardinals, ordinals from "fourth", fractions, multipliers, "percent", Roman numerals). Allowed idioms: "first/second/third" as driver ranks, break-even "zero", "one unit/of/another", "no one", "one-off/one-time". Regression tests: `tests/analyst/test_analyst_number_words.py`. The UI renders segments and adds nothing.
  - Providers: **Google Gemini primary, Groq fallback** (owner decision; not Anthropic). Plain REST via `httpx`, no vendor SDKs. Env: `GEMINI_API_KEY`, `GROQ_API_KEY`, `MARGINX_GEMINI_MODEL` (default `gemini-3.5-flash-lite`; `gemini-3.8-flash` took ~2 min live, past the 60 s timeout), `MARGINX_GROQ_MODEL` (default `openai/gpt-oss-120b`, strict JSON schema).
  - Fallback triggers: not configured, key rejected (401/403), other HTTP errors, timeout/network, blocked answer, or still ungrounded after the one corrective retry. 503 only when every configured provider is unavailable.
  - Live-checked 2026-12-18: Gemini accepts `responseJsonSchema` and `thinkingConfig.thinkingLevel: LOW` (`MINIMAL` is a 400 on gemini-3.8-flash).
  - Tests inject providers through the `get_providers` dependency (or `providers=` on `explain`); adapters are tested with `httpx.MockTransport`. Never call a real API in tests.
- **Persistence:** Supabase (PostgreSQL) is the intended database, not yet integrated. Browser storage is temporary; keep all storage access inside `lib/analyses/store.ts`.

## Open to-dos
- **M2 requirement (U9):** FX override values (the `rate` of an `fx_pair` override) must be validated with `DecimalKind.FX_RATE`. Ordinary rule and override rates use `DecimalKind.RULE_RATE` (CA-6, value at most 10). Do not validate an FX override with `RULE_RATE` and do not widen `RULE_RATE`. M2 should decide whether CA-6 needs a written amendment note. Pinned by a test that `"85"` fails as `RULE_RATE` and passes as `FX_RATE`.
- **M1-3 / M2:** Pydantic findings (recorded in `test_calc_money_versions.py`): a raw Pydantic `Decimal` field accepts JSON numbers, `"1e3"`, `"+5"` and `" 5"`, so every money, rate and FX field needs `parse_decimal` in front. Pydantic serializes `0.0000001` as `"1E-7"`, so a plain serializer built on `to_plain_string` is needed. `DecimalError` is not a `ValueError`, so the boundary must translate it to `PydanticCustomError`.
- Shared Pydantic Decimal types: placement decided at M1-3 or M2 (Q8).
- M1-5: supply INR and USD `Currency` records through the fixture provider.
- `test_calc_layering.py`: the E1 table rows other than `money` were rebuilt from scrambled PDF text. Re-check each row against Closure Pack section E1 (pages 22-23) when that package is created.
- Q1 (rounding precedence) was taken from the owner's wording; original Phase 0 section G2 is not in the project.
