# MarginX — System Architecture

## 1. Architecture Overview

MarginX will use a modular web application architecture.

The system will separate:

- User interface
- Application logic
- Financial calculation engine
- External APIs
- AI services
- Database
- Optional blockchain verification

The most important architectural principle is:

> **The financial engine is the source of truth for all numerical calculations.**

AI may explain or analyze the results, but it must not replace the deterministic financial engine.

---

# 2. Initial Technology Stack

## Frontend

- Next.js
- TypeScript
- React
- Tailwind CSS

## Backend

Next.js server-side functionality will initially handle:

- API endpoints
- Exchange-rate requests
- Server-side logic
- AI requests when implemented

## Financial Engine

The financial engine will be implemented as independent TypeScript modules.

It should not depend on React or UI components.

## Database

A database will be introduced in a later phase for:

- User accounts
- Saved analyses
- Analysis history
- User preferences

The initial MVP does not require a database.

## AI

AI is a required component of the initial MVP.

The AI layer will integrate with the financial engine through the application layer. It will receive structured financial results and provide explanations, cost-factor analysis, scenario comparisons, and answers to questions about an analysis.

The AI may suggest changes to financial inputs, but all suggested changes must be validated and recalculated by the deterministic financial engine.

AI requests shall be handled through a server-side API route. Provider credentials shall be stored in environment variables and must never be exposed to the browser.

The initial MVP shall use one AI provider. The financial calculator must remain functional when the AI provider is unavailable.

The AI layer shall remain separate from the financial calculation modules.

## Deployment

The initial web application will be deployed using Vercel.

---

# 3. High-Level System

```text
                         ┌──────────────────────┐
                         │       User           │
                         └──────────┬───────────┘
                                    │
                                    ▼
                         ┌──────────────────────┐
                         │     MarginX UI       │
                         │   Next.js + React    │
                         └──────────┬───────────┘
                                    │
                                    ▼
                         ┌──────────────────────┐
                         │   Application Layer  │
                         │ Validation / API     │
                         └──────────┬───────────┘
                                    │
                    ┌───────────────┴───────────────┐
                    │                               │
                    ▼                               ▼
          ┌───────────────────┐          ┌───────────────────┐
          │ Financial Engine  │          │ Exchange Rate API │
          │                   │          │                   │
          │ Profit            │          │ Live FX Data      │
          │ Margin            │          │                   │
          │ Break-even        │          └───────────────────┘
          │ Scenarios         │
          └─────────┬─────────┘
                    │
                    ▼
          ┌───────────────────┐
          │     Results       │
          │                   │
          │ Profit            │
          │ Margin            │
          │ Costs             │
          │ Scenarios         │
          └─────────┬─────────┘
                    │
                    ▼
          ┌───────────────────┐
          │   AI Assistant    │
          │                   │
          │ Explain           │
          │ Analyze           │
          │ Compare           │
          └───────────────────┘
```

---

# 4. Application Layers

## 4.1 Presentation Layer

Responsible for everything the user interacts with.

Examples:

- Landing page
- Analysis form
- Results dashboard
- Scenario comparison
- Charts
- AI assistant interface

The presentation layer should not contain core financial formulas.

---

## 4.2 Application Layer

Responsible for coordinating application operations.

Responsibilities include:

- Receiving user input
- Validating input
- Calling the financial engine
- Requesting exchange-rate data
- Preparing results for the UI
- Calling the AI service when required

---

## 4.3 Financial Engine

This is the core of MarginX.

Responsibilities:

- Currency conversion
- Revenue calculation
- Cost calculation
- Profit calculation
- Margin calculation
- Break-even calculation
- Scenario calculation
- Sensitivity analysis

The financial engine must remain deterministic.

Example:

```text
Input
  ↓
Financial Engine
  ↓
Calculated Result
```

The same input should always produce the same output.

---

## 4.4 External Data Layer

This layer communicates with external services.

Initial example:

```text
MarginX
   │
   ▼
Exchange Rate API
   │
   ▼
Current Exchange Rate
```

The external API should not be called directly from UI components when a server-side API route can safely handle the request.

---

## 4.5 AI Layer

The AI layer is a required component of the initial MarginX MVP.

It receives structured financial results from the application layer and provides explanations, cost-factor analysis, scenario comparisons, and answers to questions about an analysis.

The AI may suggest changes to financial inputs, but every suggested change must be validated and recalculated by the deterministic financial engine.

The AI shall not independently generate authoritative financial calculations.

AI requests shall be handled through a server-side API route. Provider credentials must remain server-side and be stored in environment variables.

The AI layer shall remain separate from the financial calculation modules. If the AI provider is unavailable, the core financial calculator must continue to function.

# 5. Recommended Project Structure

The application will eventually follow a structure similar to:

```text
MarginX/
│
├── app/
│   ├── page.tsx
│   ├── analyze/
│   │   └── page.tsx
│   ├── results/
│   │   └── page.tsx
│   └── api/
│       ├── exchange-rate/
│       │   └── route.ts
│       └── ai/
│           └── route.ts
│
├── components/
│   ├── analysis-form/
│   ├── results/
│   ├── scenarios/
│   ├── charts/
│   └── ai-assistant/
│
├── lib/
│   ├── finance/
│   │   ├── currency.ts
│   │   ├── costs.ts
│   │   ├── profit.ts
│   │   ├── margin.ts
│   │   ├── breakeven.ts
│   │   └── scenarios.ts
│   │
│   ├── exchange-rate/
│   │   └── client.ts
│   │
│   └── ai/
│       └── client.ts
│
├── types/
│   ├── analysis.ts
│   ├── currency.ts
│   └── scenario.ts
│
├── tests/
│   └── finance/
│
├── docs/
│   ├── 01-PROJECT-SPECIFICATION.md
│   ├── 02-REQUIREMENTS.md
│   ├── 03-ARCHITECTURE.md
│   └── 04-FINANCIAL-ENGINE.md
│
├── .env.local
├── package.json
├── tsconfig.json
└── README.md
```

This is the **target architecture**.

We do not need to create every folder immediately.

---

# 6. Data Flow

The main analysis flow will be:

```text
User enters data
       ↓
Input validation
       ↓
Exchange rate obtained
       ↓
Currency conversion
       ↓
Financial engine
       ↓
Cost calculation
       ↓
Profit calculation
       ↓
Margin calculation
       ↓
Break-even calculation
       ↓
Scenario calculations
       ↓
Results
       ↓
UI visualization
```

---

# 7. AI Data Flow

The AI assistant is part of the initial MarginX MVP.

AI requests shall use the structured results produced by the financial engine. The AI must not independently calculate or override authoritative financial results.

## 7.1 Explaining an Analysis

The primary AI flow shall be:

```text
User asks a question
        ↓
Next.js server-side API route
        ↓
Validate request and analysis data
        ↓
Retrieve structured financial results
        ↓
Send relevant context to AI provider
        ↓
Receive AI explanation
        ↓
Return explanation to the UI
        ↓
Display response to the user
```

Example:

User:

"Why is my profit margin so low?"

MarginX provides structured information such as:

```text
Revenue: $20
Total Cost: $18
Profit: $2
Margin: 10%

Shipping: $5
Platform Fee: $2
Payment Fee: $0.60
Other Costs: $1
```

The AI can explain which costs have the largest impact on profitability using the provided results.

## 7.2 AI-Assisted What-If Scenarios

When the AI suggests a change to a financial variable, the system shall:

1. Identify the proposed change.
2. Validate the proposed input.
3. Pass the updated inputs to the deterministic financial engine.
4. Recalculate the financial results.
5. Present the newly calculated results alongside the AI explanation.

The AI shall not present its own estimated calculation as the authoritative result.

## 7.3 Failure Handling

If the AI provider is unavailable or returns an error, MarginX shall display an understandable message indicating that AI assistance is temporarily unavailable.

The financial calculator and its deterministic calculations must remain functional.

# 8. Database Architecture — Future

The database will be introduced after the core MVP.

Potential entities:

```text
User
 │
 └── Analyses
       │
       ├── Input Data
       ├── Financial Results
       ├── Scenarios
       └── Timestamps
```

Possible future tables:

```text
users
analyses
analysis_scenarios
```

The exact database schema will be defined when authentication and persistence are implemented.

---

# 9. Blockchain Architecture — Future

Blockchain verification is optional and will not be part of the MVP.

If implemented:

```text
Financial Analysis
       ↓
Canonical Data
       ↓
Cryptographic Hash
       ↓
Blockchain
       ↓
Verification Record
```

The actual financial information should remain off-chain.

Only the verification hash and required metadata should be recorded on-chain.

This allows users to verify that a finalized analysis has not been modified without exposing private financial information.

---

# 10. Security Architecture

MarginX shall follow these security principles.

## 10.1 API Keys and Credentials

- External API keys and AI provider credentials must never be exposed to the browser.
- Credentials shall be stored in environment variables.
- Local environment files such as `.env.local` must not be committed to Git.
- A safe example environment file may be provided without real credentials.

## 10.2 Server-Side Requests

- AI provider requests shall be handled through server-side API routes.
- External API requests shall be handled server-side where appropriate.
- The server shall validate requests before communicating with external services.
- The browser shall receive only the information required to display the result.

## 10.3 Input Validation

- All user-controlled inputs must be validated before financial calculations or external requests.
- Monetary values, percentages, exchange rates, currencies, and scenario changes must be checked for valid ranges.
- Invalid inputs must not be used in calculations.

## 10.4 AI Safety and Numerical Integrity

- The financial engine shall remain the authoritative source of numerical results.
- AI responses must be grounded in the structured analysis data provided by MarginX.
- AI-proposed financial changes must be validated and recalculated by the financial engine.
- AI-generated explanations must not override calculated results.
- AI service failures must not prevent the core calculator from functioning.

## 10.5 Request and Error Handling

- API routes shall return understandable errors without exposing secrets or internal stack traces.
- AI requests shall handle provider errors and unavailable services gracefully.
- Appropriate request limits and input-size restrictions should be applied to reduce abuse and unnecessary costs.

## 10.6 Future Authentication

When accounts are introduced, users must only be able to access their own saved analyses. Authorization shall be enforced server-side.

# 11. Separation of Responsibilities

Each major component should have one primary responsibility.

```text
UI
↓
Collects and displays information

Application Layer
↓
Coordinates operations

Financial Engine
↓
Performs financial calculations

Exchange Service
↓
Provides exchange rates

Database
↓
Stores persistent data

AI Layer
↓
Explains and analyzes

Blockchain Layer
↓
Provides optional verification
```

This separation will allow MarginX to grow without rewriting the entire application.

---

# 12. Architectural Principles

MarginX will follow these principles:

1. **Financial calculations must be deterministic.**
2. **AI must not be the source of numerical truth.**
3. **UI components should not contain financial formulas.**
4. **External APIs should be isolated behind service modules.**
5. **Sensitive credentials must remain server-side.**
6. **Features should be added incrementally.**
7. **The MVP should remain small enough to complete quickly.**
8. **Future functionality should not unnecessarily complicate the MVP.**
9. **Core business logic should be independently testable.**
10. **The architecture should support future AI and blockchain integrations without requiring a complete rewrite.**
