/**
 * The dashboard's figures: every product calculated by the engine, each shown
 * as soon as its own answer is there. Products without an answer are tried
 * again, by themselves and at once when the engine is back.
 */

import { useEffect, useRef, useState } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import type { AnalysisInput, EngineResult } from "@/lib/analyses/use-engine-results"
import { analyse } from "@/lib/studio/api"
import { buildRequest } from "@/lib/studio/form"

/** Asked at the same time: fifty products must not flood a small server. */
const AT_ONCE = 6
const FIRST_RETRY_MS = 4_000
const MAX_RETRY_MS = 30_000
/** A sleeping host can take a minute to answer; after this it is not coming. */
const GIVE_UP_MS = 90_000

const LOADING: EngineResult = { kind: "loading" }

interface Answer {
  /** The inputs it belongs to: a changed product is calculated again. */
  form: string
  result: EngineResult
}

export function useLiveResults(items: readonly AnalysisInput[]): Record<string, EngineResult> {
  const { status, report } = useEngineStatus()
  const signature = JSON.stringify(items)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const known = useRef<Record<string, Answer>>({})
  /** Raised to ask again for what is missing. `failures` counts the rounds in a row without any answer. */
  const [round, setRound] = useState({ id: 0, failures: 0 })
  const running = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    const wanted = (JSON.parse(signature) as AnalysisInput[]).map(({ key, form }) => ({ key, form, text: JSON.stringify(form) }))
    const queue = wanted.filter(({ key, text }) => {
      const answer = known.current[key]
      return answer?.form !== text || answer.result.kind === "unreachable"
    })
    let answered = false
    let missing = false
    let waitMs = Math.min(FIRST_RETRY_MS * 2 ** round.failures, MAX_RETRY_MS)

    const settle = (key: string, form: string, result: EngineResult) => {
      known.current = { ...known.current, [key]: { form, result } }
      setAnswers(known.current)
    }

    const work = async () => {
      for (let item = queue.shift(); item && !controller.signal.aborted; item = queue.shift()) {
        const { key, form, text } = item
        const built = buildRequest(form)
        if (built.kind !== "ok") {
          settle(key, text, { kind: "invalid" })
          continue
        }
        const outcome = await analyse(built.request, AbortSignal.any([controller.signal, AbortSignal.timeout(GIVE_UP_MS)]))
        if (controller.signal.aborted || outcome.kind === "aborted") return
        if (outcome.kind === "ok" || outcome.kind === "invalid") {
          settle(key, text, outcome.kind === "ok" ? { kind: "ok", data: outcome.data } : { kind: "invalid" })
          if (!answered) report(true)
          answered = true
        } else {
          missing = true
          // Too many requests at once: the engine is there, so the product just keeps waiting.
          if (outcome.kind === "limited") waitMs = Math.max(waitMs, outcome.retryAfterSeconds * 1000)
          else settle(key, text, { kind: "unreachable" })
        }
      }
    }

    running.current = true
    Promise.all(Array.from({ length: AT_ONCE }, work)).then(() => {
      if (controller.signal.aborted) return
      running.current = false
      if (!missing) return
      const kinds = wanted.map(({ key }) => known.current[key]?.result.kind)
      if (kinds.includes("unreachable") && !kinds.includes("ok")) report(false)
      const again = () => {
        // Nobody is looking: wait until they are.
        if (document.hidden) timer = window.setTimeout(again, FIRST_RETRY_MS)
        else setRound(({ id, failures }) => ({ id: id + 1, failures: answered ? 0 : failures + 1 }))
      }
      timer = window.setTimeout(again, waitMs)
    })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [signature, round, report])

  // The engine is back, seen by "Check again" or by another page: do not wait for the next round.
  const wasOnline = useRef(status === "online")
  useEffect(() => {
    const online = status === "online"
    const back = online && !wasOnline.current
    wasOnline.current = online
    const missing = Object.values(known.current).some(({ result }) => result.kind === "unreachable")
    if (back && missing && !running.current) setRound(({ id }) => ({ id: id + 1, failures: 0 }))
  }, [status])

  return Object.fromEntries(
    items.map(({ key, form }) => [key, answers[key]?.form === JSON.stringify(form) ? answers[key].result : LOADING]),
  )
}
