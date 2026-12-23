/**
 * The number style setting (1,234.56 or 1.234,56), kept in this browser.
 *
 * The first choice comes from the browser language (dot when it is unknown).
 * The server always renders the dot style and the browser switches after
 * hydration, so the setting never causes a hydration mismatch.
 */

import { useSyncExternalStore } from "react"
import { type NumberStyle, defaultStyleFor } from "./number-input"

export const NUMBER_STYLE_KEY = "marginx.numberStyle"

const listeners = new Set<() => void>()
// Used when localStorage is unavailable (e.g. strict privacy mode).
let chosenInMemory: NumberStyle | null = null

function getSnapshot(): NumberStyle {
  try {
    const stored = window.localStorage.getItem(NUMBER_STYLE_KEY)
    if (stored === "dot" || stored === "comma") return stored
  } catch {
    // storage disabled: fall through
  }
  return chosenInMemory ?? defaultStyleFor(typeof navigator === "undefined" ? undefined : navigator.language)
}

function getServerSnapshot(): NumberStyle {
  return "dot"
}

function onStorage(event: StorageEvent) {
  if (event.key === NUMBER_STYLE_KEY || event.key === null) listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", onStorage)
  }
}

export function setNumberStyle(style: NumberStyle): void {
  chosenInMemory = style
  try {
    window.localStorage.setItem(NUMBER_STYLE_KEY, style)
  } catch {
    // storage disabled: the in-memory choice lasts until the page is closed
  }
  listeners.forEach((listener) => listener())
}

export function useNumberStyle(): NumberStyle {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
