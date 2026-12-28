/**
 * The number style setting (1,234.56 or 1.234,56), kept in this browser.
 *
 * The first choice comes from the browser language (dot when it is unknown).
 * The server always renders the dot style and the browser switches after
 * hydration, so the setting never causes a hydration mismatch.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { type NumberStyle, defaultStyleFor } from "./number-input"

export const NUMBER_STYLE_KEY = "marginx.numberStyle"

const listeners = new Set<() => void>()
/** Run just before the style changes, so every open form keeps the numbers already typed in it. */
const beforeChange = new Set<() => void>()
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
  if (event.key !== NUMBER_STYLE_KEY && event.key !== null) return
  beforeChange.forEach((pin) => pin())
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", onStorage)
  }
}

/** `own`: the pin of the form that asks for the change, when it has already done its own. */
export function setNumberStyle(style: NumberStyle, own?: () => void): void {
  beforeChange.forEach((pin) => {
    if (pin !== own) pin()
  })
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

/**
 * The style is shared, and Quick estimate and Full costs stay open together.
 * `pin` fixes this form's ambiguous numbers ("1,085") as they were read, when
 * the style is changed anywhere else. Pass the result to setNumberStyle.
 */
export function usePinBeforeStyleChange(pin: () => void): () => void {
  const latest = useRef(pin)
  useEffect(() => {
    latest.current = pin
  })
  const run = useCallback(() => latest.current(), [])
  useEffect(() => {
    beforeChange.add(run)
    return () => {
      beforeChange.delete(run)
    }
  }, [run])
  return run
}
