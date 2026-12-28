# MarginX

### Cross-Border Financial Intelligence Platform

MarginX is a financial intelligence platform designed to help users evaluate the profitability of selling products or services across international markets.

It combines deterministic financial calculations, scenario analysis, and AI-assisted explanations to help users understand costs, estimate profitability, and explore potential business opportunities.

> **Core principle:** The financial engine is the source of truth for numerical calculations. AI explains and analyzes the results but does not replace the financial engine.

---

## Project Vision

The long-term vision for MarginX is to evolve from a cross-border profitability calculator into a broader financial intelligence platform.

The platform aims to help users understand how exchange rates, shipping costs, platform fees, payment processing fees, and other expenses affect international business decisions.

The initial version will focus on reliable financial calculations and an AI assistant that makes the results easier to understand.

---

## MVP Features

### Financial Analysis

- Product and service information
- Source and target market selection
- Source and target currency selection
- Product or service cost
- Selling price
- Shipping and delivery costs
- Platform fees
- Payment processing fees
- Additional operating costs
- Simplified tax-related cost estimates
- Currency conversion using an exchange rate you type, or the latest reference rate with its source and date
- Revenue and total cost calculations
- Net profit and profit margin
- Break-even price
- Detailed cost breakdown
- Profitability summary

### Scenario Analysis

Users will be able to compare three initial scenarios:

- Best Case
- Base Case
- Worst Case

Scenario variables may include selling price, exchange rate, shipping costs, platform fees, payment fees, and additional expenses.

All scenarios will be calculated using the deterministic financial engine.

### AI Business Assistant

AI is part of the initial MVP.

The assistant will help users:

- Understand financial analysis results
- Identify major cost factors affecting profitability
- Compare financial scenarios
- Ask questions about an analysis
- Explore potential what-if changes
- Understand how changes to financial assumptions may affect profitability

AI-proposed financial changes will be validated and recalculated by the financial engine before updated numerical results are presented.

The financial calculator will continue to work when the AI service is unavailable.

---

## Cross-Border Scenario Studio (implemented)

The first working part of MarginX. Enter one cross-border product, type an exchange rate or take the latest reference rate, and compare **Best, Base and Worst** scenarios side by side.

What it shows, per scenario:

- Revenue, total cost, net profit per unit, profit margin and a status (Profitable, Break-even, Loss)
- A cost breakdown: product cost, other fixed costs, shipping, platform fee, payment fee
- Break-even selling price (or "impossible" when combined fees reach 100% of the price)
- Break-even exchange rate and the FX cushion: how far the source currency can strengthen before the product loses money
- A plain-language verdict across all three scenarios

How it works:

- Best and Worst are **partial overrides** of Base. A blank cell inherits the Base value, and only the fields you change are recalculated differently.
- Every number comes from the backend. `backend/finance/studio/` converts source-currency costs and calls the existing engine (`finance.engine.calculate_unit_economics`) once per scenario. The UI only formats and lays out the API response.
- **Exchange-rate convention:** the rate is units of source currency per 1 unit of target currency (`1 USD = 84 INR`). Product cost and other fixed costs are in the source currency; shipping and selling price are in the target currency; fees are percentages of the selling price.
- Calculations are deterministic. The engine uses float64; against a Decimal reference the error is below 1e-13, far smaller than a cent. Figures are rounded for display only.
- No AI is involved in these results. The AI Analyst (below) only explains them.

API: `POST /api/v1/studio/analysis` (see http://127.0.0.1:8000/docs). Invalid input returns `422` with a `loc` per field, which the UI shows next to that field.

### Run the Studio locally

Start the backend (from `backend/`):

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --env-file .env
```

`--env-file .env` loads `backend/.env` (gitignored) for the AI Analyst keys, `GEMINI_API_KEY` and `GROQ_API_KEY`. It uses `python-dotenv`, which is in `requirements.txt`. Leave the flag out if you have no `.env` file; everything except the AI Analyst works without keys. On Render, set the same variables in the service's environment instead.

Start the frontend (from the repository root) in a second terminal:

```bash
pnpm dev
```

Open http://localhost:3000 for the dashboard, or http://localhost:3000/studio for the Studio. The Studio loads a fictional demo product (a handmade leather wallet sold from India to the USA). **Load demo** restores it, and **Reset** starts a blank analysis.

Next.js proxies `/api/v1/*` to the backend, so no CORS setup is needed. If the backend runs elsewhere, set `MARGINX_API_URL` (default `http://127.0.0.1:8000`) before starting Next.js.

Demo figures (net profit per unit): Best $10.29 (27.1%), Base $6.78 (18.8%), Worst $1.33 (4.0%). Base break-even price $28.03; Base break-even rate 60.89 INR per USD (27.5% cushion).

### App shell, saved analyses and sensitivity

- **Dashboard (`/`)**, **Scenario Studio (`/studio`)** and **Saved analyses (`/analyses`)** share a sidebar with a live engine indicator. The indicator shows "Waking up" while a sleeping backend cold-starts, and offers Retry when it is offline.
- **Saved analyses** live in this browser's `localStorage`. Only the inputs are stored; every listed or reopened analysis is recalculated by the engine. A saved analysis opens at `/studio?analysis=<id>`.
- **What moves your profit:** `POST /api/v1/studio/sensitivity` moves each input 10% down and up on its own (Base values elsewhere) and runs the engine for each, returning drivers ranked by profit swing plus an engine-computed profit-vs-exchange-rate curve. The Studio shows them as a tornado chart and an FX curve with the break-even and current rate marked, each with a data table.

### Bulk check

**Bulk check (`/bulk`)** runs a CSV of up to 500 products through Full costs. Choose one way of selling, set the shared fees and exchange rate, download the template, and upload the file. The page shows how the file was read (separator, number format, columns, first rows) before anything is calculated, then a summary, a table with the worst products first, the full breakdown of any product, and an export to Excel or CSV.

- `POST /api/v1/cost-model/bulk` takes up to 50 rows and gives each one to the same evaluator as a single Full costs request. There is no second calculation.
- **Risk test:** every product is calculated again with freight 50% higher and the US dollar 5% weaker against the rupee. UK sales have no separate freight cost, so fulfilment is raised instead, and there is no currency change because bulk check assumes a GBP payout. "Loses money" is a loss now, "At risk" has no loss now but no profit left in the test, and "Healthy" is a profit in both.
- The page sends 50 rows at a time, one request after another, and keeps every finished batch, so **Continue** goes on after a failure or a cancel. The server calculates 5 rows at a time and then rests briefly, so Studio stays usable for others on a small server. At most 20 batches run at once, 2 per visitor; the page waits a few seconds and tries again. A batch whose visitor has gone is dropped.
- **Exports:** the Excel file has a Summary (counts, what needs attention first, a chart of the 10 worst products), all Products with filters, and How it was calculated. The CSV has the same results as plain data. Both show the exchange rate and fees used for each product and which of them came from the file. They are made in the browser. The Excel writer (`lib/bulk/xlsx.ts`) uses no package and loads only when someone exports; `pnpm test` reads its files back with a separate strict reader (`lib/bulk/xlsx-check.mjs`).
- The file is read in the browser. Only row numbers and figures are sent, without SKUs or product names, and the server stores nothing.
- Files can use commas, semicolons or tabs, in UTF-8. One number format applies to the whole file, and the page asks when it is unclear. Rows that cannot be read are listed with their row number and reason.
- Two files to try are in `docs/samples/`: a clean one for India to USA (DDP), and one for the UK with typical problems.

### AI Analyst (explanations only)

`POST /api/v1/analyst/explain` asks an AI provider to explain one analysis in plain English. **Google Gemini** is the primary provider and **Groq** the fallback, behind one provider interface (`backend/finance/analyst/providers/`). The AI never produces a figure:

1. The server reruns the engine from the request and builds a catalogue of named facts (`base.net_profit`, `base.break_even_rate`, `drivers.first.name`, ...), formatted on the server.
2. The model must cite figures only as `{{fact.id}}` placeholders, in a fixed JSON shape (requested as structured JSON output from each provider).
3. A grounding check rejects any answer with a number outside a placeholder (digits, other numeric characters, or number words such as "three", "twice" or "percent") or an unknown fact id. The same provider gets one corrective retry. If it still fails, or the provider is down, rate-limited, rejects its key or blocks the answer, the fallback provider is tried. An answer that fails the check is never shown.
4. The server substitutes the engine's values. The UI highlights each figure and shows its source on hover.

The Analyst needs `GEMINI_API_KEY` and/or `GROQ_API_KEY` on the backend. Without either, `GET /api/v1/analyst/status` reports `available: false` and the panel says it is not configured; everything else works. Automated tests use mock providers and a mocked HTTP layer, so they need no keys and make no network calls.

Live-checked on 2026-12-18 with a real Gemini key: the request format is accepted, and a full explanation of the demo takes a few seconds and passes the grounding check.

Clicking **Explain this analysis** sends the analysis (prices, costs, fees, exchange rate and the optional question) to Google Gemini, or to Groq if Gemini cannot answer. The panel says so beside the button, and nothing is sent until the user clicks.

### Rate limits

`backend/finance/safety/` limits Studio, the AI Analyst and Legends artwork. Studio allows 600 requests a minute per visitor, well above nonstop typing (about 300 a minute). The AI Analyst allows 5 explanations per 10 minutes and 30 a day per visitor (an IPv6 /64), 20 per 10 minutes and 80 a day per IPv6 /48, and 40 an hour and 200 a day for everyone together. Legends artwork allows 4 pictures a minute and 10 a day per visitor, on top of the artwork service's own limits (4 a minute and 40 a day for everyone). Bulk check allows 60 requests a minute per visitor (500 products take 10) (600 per connecting address when no proxy secret is set), with at most 50 rows and 128 KB per request. A limit answers HTTP 429 with a friendly message. Studio keeps its last results and recalculates by itself when the wait is over. A card keeps its picture or emblem. Counters are kept in memory, so a restart resets them. The limits and the reasons for them are in `backend/finance/safety/limits.py`.

To tell visitors apart behind Vercel, `proxy.ts` forwards the visitor IP with a shared secret, `MARGINX_PROXY_SECRET`. Until the secret is set on both sides, the backend falls back to generous shared limits keyed on the connecting address, so nothing breaks. Without the secret it cannot tell visitors apart. `GET /api/v1/safety/check` reports the mode (`shared`, `visitor` or `direct`) and whether the headers arrived. It never reports an IP address or the secret.

---

## Technology Stack

| Component           | Technology                                                 |
| ------------------- | ---------------------------------------------------------- |
| Frontend            | Next.js and React                                          |
| Frontend Language   | TypeScript                                                 |
| Styling             | Tailwind CSS                                               |
| Package Manager     | pnpm                                                       |
| Backend             | Python + FastAPI                                           |
| Backend Language    | Python 3.14.10                                             |
| Financial Engine    | Python Decimal-based calculation core                      |
| Frontend Calculator | TypeScript indicative preview                              |
| Data Validation     | Pydantic                                                   |
| Database            | PostgreSQL / Supabase (future phase)                       |
| AI Integration      | One AI provider through a server-side API                  |
| Version Control     | Git and GitHub                                             |
| Deployment          | Vercel for frontend; backend deployment planned separately |

---

## Architecture Principles

MarginX follows these principles:

1. Financial calculations must be deterministic and independently testable.
2. The financial engine is the authoritative source of numerical results.
3. AI must use structured analysis results to explain and interpret calculations.
4. AI-proposed changes must be validated and recalculated by the financial engine.
5. UI components must remain separate from core financial formulas.
6. API keys and confidential credentials must remain server-side.
7. External service failures must be handled gracefully.
8. Features will be implemented incrementally.
9. The initial MVP will remain focused on core financial analysis and AI assistance.
10. Country-specific financial rules and reference data must be versioned and maintainable.
11. The backend will initially follow a modular monolith architecture rather than microservices.

---

## Project Structure

The project is organized into a Next.js frontend and a Python FastAPI backend.

```text
marginx/
│
├── app/
│   ├── page.tsx
│   ├── layout.tsx
│   └── globals.css
│
├── components/
│   └── studio/              # Scenario Studio UI (dashboard, cards, panels, states)
│
├── lib/
│   ├── finance/
│   │   └── calculator.ts
│   └── studio/              # API client, form parsing, formatting, demo preset
│
├── types/
│   └── studio.ts            # API request and response types
│
├── backend/
│   ├── main.py
│   ├── finance/
│   │   ├── __init__.py
│   │   ├── engine.py
│   │   ├── routes.py
│   │   ├── schemas.py
│   │   ├── calc/
│   │   │   ├── money/
│   │   │   ├── errors/
│   │   │   └── costlines/
│   │   └── studio/          # scenarios, FX conversion, break-even FX (uses engine.py)
│   ├── tests/
│   │   ├── calc/
│   │   └── studio/
│   └── tools/
│
├── docs/
│   ├── MARGINX_PROJECT_SPECIFICATION.md
│   ├── REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   └── FINANCIAL-ENGINE.md
│
├── public/
├── .env.example
├── .gitignore
├── AGENT.md
├── package.json
├── pnpm-lock.yaml
└── tsconfig.json
```

This represents the current project structure. Additional backend modules, reference-data packages, AI integration modules, and database components will be introduced incrementally.

The TypeScript calculator is retained for frontend preview purposes. Authoritative financial calculations belong to the Python backend.

---

## Getting Started

### Prerequisites

- Node.js
- pnpm
- Python 3.14.10, the one version used locally, in CI and on Render (`.python-version`). The money tests check it exactly.
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/Riyan1013/marginx.git
```

Enter the project directory:

```bash
cd marginx
```

Install frontend dependencies:

```bash
pnpm install
```

### Start the Frontend

```bash
pnpm dev
```

Open http://localhost:3000 in your browser.

### Start the Backend

Open a separate terminal:

```powershell
cd backend
```

Activate the Python virtual environment:

```powershell
.venv\Scripts\Activate.ps1
```

Start FastAPI:

```powershell
python -m uvicorn main:app --reload
```

The backend will run at:

http://127.0.0.1:8000

FastAPI documentation will be available at:

http://127.0.0.1:8000/docs

### Frontend Commands

```bash
pnpm dev
pnpm build
pnpm start
pnpm lint
```

---

## Environment Variables

External API credentials will be configured through server-side environment variables.

Frontend and backend secrets must remain separate.

A local `.env.local` file may be used for frontend-side configuration, while backend credentials will be stored in the backend environment configuration.

Backend (AI Analyst only):

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | unset | Enables Google Gemini, the primary provider. Set it in the backend environment (on Render, as an environment variable). |
| `GROQ_API_KEY` | unset | Enables Groq, the fallback provider. |
| `MARGINX_GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model. Flash-Lite answers in seconds; `gemini-3.8-flash` took about two minutes in a live test, past the 60-second timeout. |
| `MARGINX_GROQ_MODEL` | `openai/gpt-oss-120b` | Groq model. It must support strict structured outputs (`openai/gpt-oss-120b` or `openai/gpt-oss-20b`). |

Deployment and rate limits:

| Variable | Where | Purpose |
|---|---|---|
| `PYTHON_VERSION` | Render | `3.14.10`. The same version as `.python-version` (local and CI). Render needs the full version here. |
| `MARGINX_PROXY_SECRET` | Vercel (Production) and Render | The same long random value on both. Lets the backend trust the visitor IP forwarded by `proxy.ts`. When it is unset on the backend, the shared limits apply. On Render it may hold two comma-separated values while rotating. Set it on Vercel first and redeploy, then on Render. Preview deployments without it reach the backend as direct callers and share one strict allowance. |

The Scenario Studio itself needs no secrets. `MARGINX_API_URL` (optional, default `http://127.0.0.1:8000`) tells Next.js where to proxy `/api/v1/*` requests.

Never commit real API keys or secrets to GitHub.

---

## Documentation

- Project Specification — `docs/MARGINX_PROJECT_SPECIFICATION.md`
- Requirements Specification — `docs/REQUIREMENTS.md`
- System Architecture — `docs/ARCHITECTURE.md`
- Financial Engine Design — `docs/FINANCIAL-ENGINE.md`

---

## Development Roadmap

1. Finalize project documentation.
2. Organize and establish the backend architecture.
3. Implement and test the financial calculation engine.
4. Build backend API endpoints and validation.
5. Develop the financial analysis interface and dashboard.
6. Implement scenario analysis.
7. Integrate the AI Business Assistant into the MVP.
8. Add database persistence when needed.
9. Test calculations, AI behavior, error handling, and responsiveness.
10. Deploy when the application is ready.

AI is an MVP requirement. Its implementation will be integrated incrementally without compromising the deterministic financial calculation architecture.

---

## Future Possibilities

Potential future features include:

- Live exchange-rate integration
- Advanced sensitivity analysis
- International market comparisons
- Saved analyses and analysis history
- User accounts and personalized dashboards
- More advanced AI-assisted business analysis
- Multiple AI providers
- Optional blockchain-based verification, if a genuine use case emerges

These features are not all part of the initial MVP.

---

## Current Status

**Stage:** Cross-Border Scenario Studio with saved analyses, sensitivity charts and a grounded AI Analyst.

- The Python FastAPI backend is established. The Decimal-based Money module and the Errors and Cost Lines modules in `finance/calc/` are implemented and tested.
- The Scenario Studio is implemented end to end: backend service and API (`finance/studio/`, 94 tests) and a responsive Next.js dashboard with loading, validation, empty and engine-unreachable states.
- App shell (dashboard, Studio at `/studio`, saved analyses in `localStorage`), sensitivity endpoint with tornado and FX-curve charts (38 tests), and the AI Analyst with its grounding check and Gemini/Groq adapters (117 tests, no network: mock providers and a mocked HTTP layer).
- Backend test suite: 2102 tests passing. The protected-file guard (`tools/check_m1_guards.py`) passes.

Reference exchange rates come from [Frankfurter](https://frankfurter.dev), which blends rates published by central banks. Only the backend asks for them (`GET /api/v1/rates/latest`), sending two currency codes and nothing else. It keeps them in memory for an hour, plus the last good rate in case Frankfurter cannot be reached; a restart forgets both. A rate is only used when you press **Use latest rate**.

Not yet built: server-side accounts and storage, and tax estimates. **Supabase (PostgreSQL)** is the planned persistence layer; saved analyses stay in browser storage until then, behind one module (`lib/analyses/store.ts`) so the store can be replaced. The AI Analyst has been tested only with mocks; a live run needs a Gemini or Groq key.

Run the checks:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tools/check_m1_guards.py
```

```bash
pnpm lint
pnpm build
```

---

## Disclaimer

MarginX provides estimates based on user inputs, exchange rates, fees, taxes, and other assumptions.

It does not guarantee profitability or replace professional financial, tax, legal, or business advice.

MarginX does not process payments, hold user funds, or execute trades.
