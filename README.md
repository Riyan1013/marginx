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
- Currency conversion using a manually entered exchange rate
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

The first working part of MarginX. Enter one cross-border product, set a manual exchange rate, and compare **Best, Base and Worst** scenarios side by side.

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
- No AI is involved in these results.

API: `POST /api/v1/studio/analysis` (see http://127.0.0.1:8000/docs). Invalid input returns `422` with a `loc` per field, which the UI shows next to that field.

### Run the Studio locally

Start the backend (from `backend/`):

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --reload
```

Start the frontend (from the repository root) in a second terminal:

```bash
pnpm dev
```

Open http://localhost:3000. The page loads a fictional demo product (a handmade leather wallet sold from India to the USA). **Load demo** restores it, and **Reset** starts a blank analysis.

Next.js proxies `/api/v1/*` to the backend, so no CORS setup is needed. If the backend runs elsewhere, set `MARGINX_API_URL` (default `http://127.0.0.1:8000`) before starting Next.js.

Demo figures (net profit per unit): Best $10.29 (27.1%), Base $6.78 (18.8%), Worst $1.33 (4.0%). Base break-even price $28.03; Base break-even rate 60.89 INR per USD (27.5% cushion).

---

## Technology Stack

| Component           | Technology                                                 |
| ------------------- | ---------------------------------------------------------- |
| Frontend            | Next.js and React                                          |
| Frontend Language   | TypeScript                                                 |
| Styling             | Tailwind CSS                                               |
| Package Manager     | pnpm                                                       |
| Backend             | Python + FastAPI                                           |
| Backend Language    | Python 3.13                                                |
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
- Python 3.13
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

Example:

```dotenv
AI_API_KEY=
```

The Scenario Studio needs no secrets. `MARGINX_API_URL` (optional, default `http://127.0.0.1:8000`) tells Next.js where to proxy `/api/v1/*` requests.

The actual variable name will depend on the selected AI provider and SDK.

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

**Stage:** First user journey working: the Cross-Border Scenario Studio.

- The Python FastAPI backend is established. The Decimal-based Money module and the Errors and Cost Lines modules in `finance/calc/` are implemented and tested.
- The Scenario Studio is implemented end to end: backend service and API (`finance/studio/`, 94 tests) and a responsive Next.js dashboard with loading, validation, empty and engine-unreachable states.
- Backend test suite: 1947 tests passing. The protected-file guard (`tools/check_m1_guards.py`) passes.

Not yet built: the AI Business Assistant, saved analyses, live exchange rates and tax estimates.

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
