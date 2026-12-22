"use client"

/**
 * Market Legends collection, kept in this browser.
 *
 * Everything goes through the small `LegendsStore` interface, so the IndexedDB
 * implementation here can later be swapped for a server store (Supabase)
 * without touching the pages. IndexedDB rather than localStorage: artwork
 * images are far too large for localStorage.
 *
 * A card stores the INPUTS it was forged from and the engine result it got.
 * Opening a card shows that stored result at once and recalculates it in the
 * background; the stored copy is only replaced when the user says so.
 */

import { useEffect, useState, useSyncExternalStore } from "react"
import { type CategoryKey, isCategory } from "./categories"
import { type DestinationKey, destinationOf } from "./destinations"
import type { ForgeRequest, ForgeResponse } from "./types"

export interface ArtVersion {
  /** Key of the image in the image store. */
  id: string
  createdAt: string
}

export interface LegendRecord {
  id: string
  createdAt: string
  updatedAt: string
  category: CategoryKey
  /** Short artwork description the user typed (may be empty). */
  description: string
  market: DestinationKey
  /** Saved analysis it was forged from, if any. */
  analysisId: string | null
  request: ForgeRequest
  result: ForgeResponse
  art: {
    /** Oldest first. */
    versions: ArtVersion[]
    /** The version on the card; null while there is none. */
    selectedId: string | null
    /** The user chose the built-in emblem over the artwork. */
    useEmblem: boolean
    /** "Regenerate art" tries that produced a new picture. */
    regenerations: number
  }
}

export const MAX_REGENERATIONS = 3

/** The replaceable storage interface. */
export interface LegendsStore {
  list(): Promise<LegendRecord[]>
  get(id: string): Promise<LegendRecord | null>
  put(record: LegendRecord): Promise<void>
  /** Deletes the card and every image it owns. */
  remove(id: string): Promise<void>
  putImage(id: string, cardId: string, image: Blob): Promise<void>
  getImage(id: string): Promise<Blob | null>
}

// ---------------------------------------------------------------- IndexedDB implementation

const DB_NAME = "marginx-legends"
const DB_VERSION = 1
const CARDS = "cards"
const IMAGES = "images"

interface ImageRow {
  id: string
  cardId: string
  image: Blob
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"))
  })
}

class IndexedDbStore implements LegendsStore {
  private db: Promise<IDBDatabase>

  constructor() {
    this.db = new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, DB_VERSION)
      open.onupgradeneeded = () => {
        const db = open.result
        if (!db.objectStoreNames.contains(CARDS)) db.createObjectStore(CARDS, { keyPath: "id" })
        if (!db.objectStoreNames.contains(IMAGES)) {
          db.createObjectStore(IMAGES, { keyPath: "id" }).createIndex("cardId", "cardId")
        }
      }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
      open.onblocked = () => reject(new Error("database blocked"))
    })
  }

  async list() {
    const db = await this.db
    const rows = await promisify(db.transaction(CARDS).objectStore(CARDS).getAll())
    return rows.map(readRecord).filter((r): r is LegendRecord => r !== null)
  }

  async get(id: string) {
    const db = await this.db
    return readRecord(await promisify(db.transaction(CARDS).objectStore(CARDS).get(id)))
  }

  async put(record: LegendRecord) {
    const db = await this.db
    const tx = db.transaction(CARDS, "readwrite")
    tx.objectStore(CARDS).put(record)
    await done(tx)
  }

  async remove(id: string) {
    const db = await this.db
    const tx = db.transaction([CARDS, IMAGES], "readwrite")
    tx.objectStore(CARDS).delete(id)
    const images = tx.objectStore(IMAGES)
    const keys = await promisify(images.index("cardId").getAllKeys(id))
    keys.forEach((key) => images.delete(key))
    await done(tx)
  }

  async putImage(id: string, cardId: string, image: Blob) {
    const db = await this.db
    const tx = db.transaction(IMAGES, "readwrite")
    tx.objectStore(IMAGES).put({ id, cardId, image } satisfies ImageRow)
    await done(tx)
  }

  async getImage(id: string) {
    const db = await this.db
    const row = (await promisify(db.transaction(IMAGES).objectStore(IMAGES).get(id))) as ImageRow | undefined
    return row?.image ?? null
  }
}

/** Used when IndexedDB is unavailable: cards last until the page is closed. */
class MemoryStore implements LegendsStore {
  private cards = new Map<string, LegendRecord>()
  private images = new Map<string, ImageRow>()
  async list() {
    return [...this.cards.values()]
  }
  async get(id: string) {
    return this.cards.get(id) ?? null
  }
  async put(record: LegendRecord) {
    this.cards.set(record.id, record)
  }
  async remove(id: string) {
    this.cards.delete(id)
    for (const [key, row] of this.images) if (row.cardId === id) this.images.delete(key)
  }
  async putImage(id: string, cardId: string, image: Blob) {
    this.images.set(id, { id, cardId, image })
  }
  async getImage(id: string) {
    return this.images.get(id)?.image ?? null
  }
}

/** Light shape check: a malformed row is skipped rather than trusted. */
function readRecord(value: unknown): LegendRecord | null {
  if (typeof value !== "object" || value === null) return null
  const r = value as Partial<LegendRecord>
  if (typeof r.id !== "string" || typeof r.createdAt !== "string" || !r.request || !r.result?.card || !r.art) return null
  if (!Array.isArray(r.art.versions)) return null
  return {
    ...(r as LegendRecord),
    category: isCategory(r.category) ? r.category : "general_trade",
    market: destinationOf(r.market).key,
    description: typeof r.description === "string" ? r.description : "",
  }
}

// ---------------------------------------------------------------- shared instance + React hooks

let store: LegendsStore | null = null
let persistent = true

export function getStore(): LegendsStore {
  if (!store) {
    try {
      if (typeof indexedDB === "undefined") throw new Error("no IndexedDB")
      store = new IndexedDbStore()
    } catch {
      persistent = false
      store = new MemoryStore()
    }
  }
  return store
}

/** False when cards can't be kept after the page closes (no IndexedDB). */
export function isPersistent(): boolean {
  return persistent
}

export type Collection =
  | { status: "loading"; cards: readonly LegendRecord[] }
  | { status: "ready"; cards: readonly LegendRecord[] }
  | { status: "error"; cards: readonly LegendRecord[] }

const EMPTY: readonly LegendRecord[] = Object.freeze([])
let snapshot: Collection = { status: "loading", cards: EMPTY }
const listeners = new Set<() => void>()
let loading: Promise<void> | null = null

function emit() {
  listeners.forEach((listener) => listener())
}

/** Re-read every card (newest first) and notify subscribers. */
export function refresh(): Promise<void> {
  loading = getStore()
    .list()
    .then((cards) => {
      cards.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      snapshot = { status: "ready", cards }
    })
    .catch(async () => {
      // IndexedDB refused to open (e.g. a locked-down private window): keep going in memory.
      if (persistent) {
        persistent = false
        store = new MemoryStore()
        return refresh()
      }
      snapshot = { status: "error", cards: EMPTY }
    })
    .finally(emit)
  return loading
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!loading) void refresh()
  return () => listeners.delete(listener)
}

const SERVER: Collection = { status: "loading", cards: EMPTY }

export function useCollection(): Collection {
  return useSyncExternalStore(subscribe, () => snapshot, () => SERVER)
}

export function useCard(id: string): { status: "loading" | "ready" | "missing" | "error"; card: LegendRecord | null } {
  const collection = useCollection()
  if (collection.status === "loading") return { status: "loading", card: null }
  if (collection.status === "error") return { status: "error", card: null }
  const card = collection.cards.find((c) => c.id === id) ?? null
  return { status: card ? "ready" : "missing", card }
}

export async function saveCard(record: LegendRecord): Promise<void> {
  await getStore().put(record)
  await refresh()
}

export async function deleteCard(id: string): Promise<void> {
  await getStore().remove(id)
  await refresh()
}

/** Apply a change to the latest stored copy (so concurrent updates don't overwrite each other). */
export async function updateCard(id: string, change: (record: LegendRecord) => LegendRecord): Promise<LegendRecord | null> {
  const current = await getStore().get(id)
  if (!current) return null
  const next = { ...change(current), updatedAt: new Date().toISOString() }
  await getStore().put(next)
  await refresh()
  return next
}

/** Object URL for a stored image, revoked when no longer shown. Null while loading or missing. */
export function useImageUrl(imageId: string | null): string | null {
  const [entry, setEntry] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!imageId) return
    let url: string | null = null
    let live = true
    getStore()
      .getImage(imageId)
      .then((image) => {
        if (!live || !image) return
        url = URL.createObjectURL(image)
        setEntry({ id: imageId, url })
      })
      .catch(() => {})
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [imageId])
  return imageId && entry?.id === imageId ? entry.url : null
}

/** The image the card should show: null means the emblem. */
export function shownImageId(record: LegendRecord): string | null {
  return record.art.useEmblem ? null : record.art.selectedId
}

export function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
