"use client"

/**
 * Card artwork: requested once per card, converted to WebP in the browser,
 * stored with the card and reused. Up to MAX_REGENERATIONS "Regenerate art"
 * tries per card; the previous picture stays until a new one succeeds.
 *
 * Artwork is only ever requested from Market Legends (forging or the art
 * buttons), never from Studio calculations.
 */

import { useSyncExternalStore } from "react"
import { type ArtErrorCode, type ArtOutcome, requestArtwork } from "./api"
import type { CategoryKey } from "./categories"
import { MAX_REGENERATIONS, getStore, newId, updateCard } from "./store"

// ---------------------------------------------------------------- WebP

const MAX_SIDE = 768

/** Resize to at most 768 px and re-encode as WebP. Falls back to the original if the browser can't. */
export async function toWebp(image: Blob, quality = 0.86): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(image)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext("2d")
    if (!context) return image
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality))
    return webp && webp.type === "image/webp" ? webp : image
  } catch {
    return image
  }
}

// ---------------------------------------------------------------- job state per card

export type ArtJob =
  | { state: "idle" }
  | { state: "working"; regenerating: boolean }
  | { state: "failed"; code: ArtErrorCode; retryAfter: number | null }

const IDLE: ArtJob = { state: "idle" }
const jobs = new Map<string, ArtJob>()
const listeners = new Set<() => void>()

function setJob(cardId: string, job: ArtJob) {
  if (job.state === "idle") jobs.delete(cardId)
  else jobs.set(cardId, job)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useArtJob(cardId: string): ArtJob {
  return useSyncExternalStore(
    subscribe,
    () => jobs.get(cardId) ?? IDLE,
    () => IDLE,
  )
}

export function clearArtJob(cardId: string) {
  setJob(cardId, IDLE)
}

// ---------------------------------------------------------------- flows

/**
 * Store a finished picture on a card. `cardSaved` resolves false when the
 * card was never saved (forging failed), and the picture is then dropped.
 */
async function attach(cardId: string, outcome: ArtOutcome, regenerating: boolean): Promise<void> {
  if (outcome.kind === "aborted") {
    setJob(cardId, IDLE)
    return
  }
  if (outcome.kind === "error") {
    setJob(cardId, { state: "failed", code: outcome.code, retryAfter: outcome.retryAfter })
    return
  }
  try {
    const image = await toWebp(outcome.image)
    const card = await getStore().get(cardId)
    if (!card) {
      setJob(cardId, IDLE) // deleted while the picture was on its way
      return
    }
    const versionId = newId()
    await getStore().putImage(versionId, cardId, image)
    await updateCard(cardId, (current) => ({
      ...current,
      art: {
        ...current.art,
        versions: [...current.art.versions, { id: versionId, createdAt: new Date().toISOString() }],
        selectedId: versionId,
        // Asking for new art means wanting art: show it. The first picture keeps an earlier "use emblem" choice.
        useEmblem: regenerating ? false : current.art.useEmblem,
        regenerations: current.art.regenerations + (regenerating ? 1 : 0),
      },
    }))
    setJob(cardId, IDLE)
  } catch {
    setJob(cardId, { state: "failed", code: "failed", retryAfter: null })
  }
}

/**
 * Start the first artwork while the card is being forged. The request goes
 * out at once; the picture is attached only after `cardSaved` resolves true.
 */
export function startForgeArt(
  cardId: string,
  input: { category: CategoryKey; description: string },
  cardSaved: Promise<boolean>,
): void {
  setJob(cardId, { state: "working", regenerating: false })
  const controller = new AbortController()
  const request = requestArtwork(input, controller.signal)
  cardSaved.then(async (saved) => {
    if (!saved) {
      controller.abort()
      setJob(cardId, IDLE)
      return
    }
    await attach(cardId, await request, false)
  })
}

/**
 * Ask for art for an existing card: a retry when it has no picture yet
 * (doesn't use a try), otherwise one of its "Regenerate art" tries.
 */
export async function requestCardArt(cardId: string): Promise<void> {
  const card = await getStore().get(cardId)
  if (!card) return
  const current = jobs.get(cardId)
  if (current?.state === "working") return
  const regenerating = card.art.versions.length > 0
  if (regenerating && card.art.regenerations >= MAX_REGENERATIONS) return
  setJob(cardId, { state: "working", regenerating })
  const outcome = await requestArtwork({ category: card.category, description: card.description })
  await attach(cardId, outcome, regenerating)
}

export async function chooseArt(cardId: string, versionId: string): Promise<void> {
  await updateCard(cardId, (card) =>
    card.art.versions.some((v) => v.id === versionId)
      ? { ...card, art: { ...card.art, selectedId: versionId, useEmblem: false } }
      : card,
  )
}

export async function chooseEmblem(cardId: string, useEmblem: boolean): Promise<void> {
  await updateCard(cardId, (card) => ({ ...card, art: { ...card.art, useEmblem } }))
}
