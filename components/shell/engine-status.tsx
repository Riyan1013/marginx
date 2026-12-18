"use client"

/**
 * App-wide engine (FastAPI backend) status. Probes /api/health once on load,
 * shows "waking" when a sleeping host is slow to answer, and lets pages that
 * call the engine report what they saw, so every indicator agrees.
 */

import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

export type EngineStatus = "checking" | "waking" | "online" | "offline"

interface EngineContextValue {
  status: EngineStatus
  /** Probe /api/health again (e.g. from a Retry button). */
  recheck: () => void
  /** Record the outcome of a real engine call made by a page. */
  report: (reachable: boolean) => void
}

const EngineContext = createContext<EngineContextValue | null>(null)

/** After this long without an answer, say the engine is waking up (cold start). */
const WAKING_AFTER_MS = 2500

async function probeHealth(signal: AbortSignal): Promise<"online" | "offline"> {
  try {
    const response = await fetch("/api/health", { cache: "no-store", signal })
    return response.ok ? "online" : "offline"
  } catch {
    return "offline"
  }
}

export function EngineStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<EngineStatus>("checking")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const wakingTimer = window.setTimeout(
      () => setStatus((current) => (current === "checking" ? "waking" : current)),
      WAKING_AFTER_MS,
    )
    probeHealth(controller.signal).then((result) => {
      window.clearTimeout(wakingTimer)
      if (!controller.signal.aborted) setStatus(result)
    })
    return () => {
      window.clearTimeout(wakingTimer)
      controller.abort()
    }
  }, [attempt])

  const recheck = useCallback(() => {
    setStatus("checking")
    setAttempt((current) => current + 1)
  }, [])

  const report = useCallback((reachable: boolean) => setStatus(reachable ? "online" : "offline"), [])

  const value = useMemo(() => ({ status, recheck, report }), [status, recheck, report])
  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>
}

export function useEngineStatus(): EngineContextValue {
  const value = useContext(EngineContext)
  if (!value) throw new Error("useEngineStatus must be used inside <EngineStatusProvider>")
  return value
}

export const ENGINE_STATUS_TEXT: Record<EngineStatus, string> = {
  checking: "Connecting to engine",
  waking: "Waking the engine…",
  online: "Engine online",
  offline: "Engine unreachable",
}

export const ENGINE_STATUS_DOT: Record<EngineStatus, string> = {
  checking: "bg-ink-3",
  waking: "bg-warn animate-pulse",
  online: "bg-profit",
  offline: "bg-loss",
}
