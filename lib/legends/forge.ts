"use client"

/**
 * Forging a card: the engine result and the first artwork start together.
 * The card is saved and revealed as soon as the result arrives; the artwork
 * is attached whenever it is ready (the card shows its emblem until then).
 */

import { type ForgeOutcome, forgeCard } from "./api"
import { startForgeArt } from "./art"
import type { CategoryKey } from "./categories"
import { type DestinationKey, destinationOf } from "./destinations"
import { type LegendRecord, newId, saveCard, updateCard } from "./store"
import type { ForgeRequest, ForgeResponse, LegendCardData } from "./types"

export interface ForgeDraft {
  request: Omit<ForgeRequest, "destination">
  category: CategoryKey
  description: string
  market: DestinationKey
  analysisId: string | null
}

export type ForgeResult = { kind: "ok"; id: string } | Exclude<ForgeOutcome, { kind: "ok" }> | { kind: "storage" }

export async function forgeNew(draft: ForgeDraft): Promise<ForgeResult> {
  const id = newId()
  const request: ForgeRequest = { ...draft.request, destination: destinationOf(draft.market).label }
  let settle: (saved: boolean) => void = () => {}
  const cardSaved = new Promise<boolean>((resolve) => (settle = resolve))
  startForgeArt(id, { category: draft.category, description: draft.description }, cardSaved)

  const outcome = await forgeCard(request)
  if (outcome.kind !== "ok") {
    settle(false)
    return outcome
  }
  const now = new Date().toISOString()
  const record: LegendRecord = {
    id,
    createdAt: now,
    updatedAt: now,
    category: draft.category,
    description: draft.description,
    market: draft.market,
    analysisId: draft.analysisId,
    request,
    result: outcome.data,
    art: { versions: [], selectedId: null, useEmblem: false, regenerations: 0 },
  }
  try {
    await saveCard(record)
  } catch {
    settle(false)
    return { kind: "storage" }
  }
  settle(true)
  markForReveal(id)
  return { kind: "ok", id }
}

/** What the card face shows, from a stored record. */
export function cardData(record: LegendRecord): LegendCardData {
  return { ...record.result.card, estimated: record.result.estimated }
}

// ---------------------------------------------------------------- reveal hand-off

const pendingReveal = new Set<string>()

function markForReveal(id: string) {
  pendingReveal.add(id)
}

/** True once, right after forging (a page refresh never replays the reveal). */
export function shouldReveal(id: string): boolean {
  return pendingReveal.has(id)
}

export function revealDone(id: string) {
  pendingReveal.delete(id)
}

// ---------------------------------------------------------------- background recalculation

export interface Difference {
  label: string
  before: string
  after: string
}

const pct = (value: number) => `${value.toFixed(1)}%`

/** What changed on the card face (or its estimate status) between two results. */
export function differences(stored: ForgeResponse, fresh: ForgeResponse): Difference[] {
  const a = stored.card
  const b = fresh.card
  const out: Difference[] = []
  if (a.tier !== b.tier) out.push({ label: "Tier", before: a.tierLabel, after: b.tierLabel })
  if (a.score.toFixed(1) !== b.score.toFixed(1)) out.push({ label: "Score", before: a.score.toFixed(1), after: b.score.toFixed(1) })
  const rows: [string, number, number][] = [
    ["Unit margin", a.unitMarginPercent, b.unitMarginPercent],
    ["After stress", a.stressedMarginPercent, b.stressedMarginPercent],
    ["Freight share", a.freightSharePercent, b.freightSharePercent],
  ]
  for (const [label, before, after] of rows) {
    if (pct(before) !== pct(after)) out.push({ label, before: pct(before), after: pct(after) })
  }
  if (stored.rulesVersion !== fresh.rulesVersion) out.push({ label: "Rules", before: stored.rulesVersion, after: fresh.rulesVersion })
  return out
}

export async function applyFreshResult(id: string, fresh: ForgeResponse): Promise<void> {
  await updateCard(id, (record) => ({ ...record, result: fresh }))
}
