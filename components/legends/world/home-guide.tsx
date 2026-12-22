/**
 * The "what is this for" guide on the Market Legends home. Every rule stated
 * here mirrors backend/finance/legends/rules_v1.json; if those rules change,
 * change this text with them.
 */

import type { ReactNode } from "react"
import type { LegendTier } from "@/lib/legends/types"
import { TIER_LABEL, TierDot } from "./world-ui"

const USES = [
  {
    title: "Spot strong and fragile products",
    text: "One glance at the tier tells you whether a product holds its margin or barely breaks even.",
  },
  {
    title: "See risk before it costs you",
    text: "Every card shows what happens if shipping gets dearer and your selling currency weakens.",
  },
  {
    title: "Compare your range",
    text: "Your collection puts products side by side, so you can see where to focus or reprice.",
  },
] as const

const ICON_PROPS = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const

const USE_ICONS = [
  // A cut gem: strong or fragile at a glance.
  <svg key="gem" {...ICON_PROPS}>
    <path d="M6 3h12l3 6-9 12L3 9z" />
    <path d="M3 9h18M9 3l3 6 3-6M12 21V9" />
  </svg>,
  // A shield: risk under pressure.
  <svg key="shield" {...ICON_PROPS}>
    <path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" />
    <path d="M12 8v5M12 16.5v.01" />
  </svg>,
  // Cards side by side: compare the range.
  <svg key="cards" {...ICON_PROPS}>
    <rect x="3" y="5" width="8" height="14" rx="1.5" />
    <rect x="13" y="5" width="8" height="14" rx="1.5" />
  </svg>,
]

const STEPS = [
  {
    title: "Bring your figures",
    text: "Pick an analysis you saved in Scenario Studio, or type in the cost, shipping, selling price, fees and exchange rate.",
  },
  {
    title: "The engine stress-tests it",
    text: "MarginX works out the margin per unit, then again with shipping 50% dearer and the selling currency 5% weaker.",
  },
  {
    title: "Collect your card",
    text: "You get a score out of 100, a tier from Common to Legendary, a clear explanation and AI artwork of your product.",
  },
] as const

const SCORE_PARTS = [
  { label: "Margin after stress", points: 43.75, rule: "Full points at 15% or more, none at 0% or below." },
  { label: "Unit margin", points: 37.5, rule: "Full points at 25% or more, none at 0% or below." },
  { label: "Freight share of price", points: 18.75, rule: "Full points at 10% or less, none at 35% or more." },
] as const

const TIERS: { tier: LegendTier; range: string; note?: string }[] = [
  { tier: "legendary", range: "85 and above", note: "and at least 8% margin after stress" },
  { tier: "epic", range: "70 to under 85" },
  { tier: "rare", range: "55 to under 70" },
  { tier: "uncommon", range: "35 to under 55" },
  { tier: "common", range: "under 35" },
  { tier: "unstable", range: "any score", note: "loses money even before the stress test" },
]

function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="lgw-eyebrow">{eyebrow}</p>
      <h2 className="lgw-h2 lg-serif">{title}</h2>
      {children && <p className="lgw-lead max-w-[62ch]">{children}</p>}
    </div>
  )
}

export function HomeGuide({ action }: { action: ReactNode }) {
  return (
    <div className="flex flex-col gap-14 pb-4">
      <div className="lgw-divider" />

      {/* What it is and what it's for */}
      <section aria-labelledby="lgw-what" className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
        <div id="lgw-what">
          <SectionHead eyebrow="What is Market Legends?" title="Your pricing, as a card you can read in a second">
            Market Legends turns one product&apos;s pricing into a collectible card. It answers a single question: does this
            product still make money when costs rise and the exchange rate moves against you? The stronger the answer, the
            rarer the card.
          </SectionHead>
        </div>
        <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
          {USES.map((use, i) => (
            <li key={use.title} className="lgw-panel flex gap-4 p-4">
              <span className="lgw-guide-icon" aria-hidden="true">
                {USE_ICONS[i]}
              </span>
              <div className="flex flex-col gap-1">
                <p className="text-[14px] font-semibold text-[#f3e2b4]">{use.title}</p>
                <p className="text-[13px] leading-5 text-[#b9b2a0]">{use.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section aria-labelledby="lgw-how" className="flex flex-col gap-6">
        <div id="lgw-how">
          <SectionHead eyebrow="How it works" title="Three steps from figures to card" />
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="lgw-panel relative flex flex-col gap-3 p-5">
              <span className="lgw-step lg-serif" aria-hidden="true">
                {i + 1}
              </span>
              <p className="text-[15px] font-semibold text-[#f3e2b4]">
                <span className="sr-only">Step {i + 1}: </span>
                {step.title}
              </p>
              <p className="text-[13px] leading-5 text-[#b9b2a0]">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Score and tiers */}
      <section aria-labelledby="lgw-grade" className="flex flex-col gap-6">
        <div id="lgw-grade">
          <SectionHead eyebrow="How cards are graded" title="A score out of 100, then a tier">
            The score adds up three parts. Margin after stress counts most, because it shows how the product copes when
            things go wrong.
          </SectionHead>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="lgw-panel flex flex-col gap-5 p-5">
            <p className="lgw-panel-title">The score</p>
            {SCORE_PARTS.map((part) => (
              <div key={part.label} className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3 text-[14px]">
                  <span className="font-semibold text-[#ece6d6]">{part.label}</span>
                  <span className="font-mono text-[13px] tabular-nums text-[#f3e2b4]">up to {part.points}</span>
                </div>
                <div className="lgw-bar">
                  <i style={{ width: `${part.points}%` }} />
                </div>
                <p className="lgw-small">{part.rule}</p>
              </div>
            ))}
          </div>
          <div className="lgw-panel flex flex-col gap-4 p-5">
            <p className="lgw-panel-title">The tiers</p>
            <ul className="flex flex-col">
              {TIERS.map(({ tier, range, note }) => (
                <li key={tier} className="lgw-tier-row">
                  <span className="inline-flex items-center gap-2 font-semibold text-[#ece6d6]">
                    <TierDot tier={tier} />
                    {TIER_LABEL[tier]}
                  </span>
                  <span className="text-[13px] text-[#cfc7b3]">
                    {range}
                    {note && <span className="text-[#8f8878]"> · {note}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <p className="lgw-small">
              Two limits keep cards honest: a product that loses money under stress can&apos;t rise above Uncommon, and
              figures you haven&apos;t confirmed as real can&apos;t rise above Rare.
            </p>
          </div>
        </div>
      </section>

      {/* Good to know */}
      <section aria-labelledby="lgw-know" className="lgw-panel flex flex-col gap-5 p-5 sm:p-6">
        <p id="lgw-know" className="lgw-panel-title">
          Good to know
        </p>
        <ul className="grid gap-4 text-[13px] leading-6 text-[#cfc7b3] sm:grid-cols-2">
          <li>
            <strong className="text-[#f3e2b4]">Real engine figures.</strong> Every number on a card comes from the MarginX
            engine. Margins are per unit, before overheads and income tax. Based on projected figures; not financial
            advice.
          </li>
          <li>
            <strong className="text-[#f3e2b4]">Looks never change the grade.</strong> Category, description and
            destination market only change the artwork and colours, never the score or tier.
          </li>
          <li>
            <strong className="text-[#f3e2b4]">Private artwork requests.</strong> Only the category and a short description
            go to the AI image service. Prices, costs and margins are never sent.
          </li>
          <li>
            <strong className="text-[#f3e2b4]">Saved in this browser.</strong> Your cards and their artwork stay on this
            device. Clearing your browser data removes them.
          </li>
        </ul>
      </section>

      <div className="flex flex-col items-center gap-3 text-center">
        <p className="lgw-lead">Ready to see how your products hold up?</p>
        {action}
      </div>
    </div>
  )
}
