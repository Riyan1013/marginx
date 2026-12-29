import { type FocusEvent, type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react"
import styles from "./sidebar.module.css"

const FIRST_MS = 300
/** After a label was showing, the next one within this time needs no wait. */
const WARM_MS = 250
/** Half a label and a little air: it never touches the screen's edge. */
const EDGE = 24

type Tip = { label: string; y: number; open: false | "first" | "next" }

export type TipTarget = {
  onPointerEnter: (event: PointerEvent<HTMLElement>) => void
  onPointerLeave: () => void
  onPointerDown: () => void
  onFocus: (event: FocusEvent<HTMLElement>) => void
  onBlur: () => void
}

/**
 * One tooltip shared by everything in the folded sidebar. It repeats the names
 * screen readers already get, so it is hidden from them.
 */
export function useSidebarTip(sidebar: RefObject<HTMLElement | null>, enabled: boolean) {
  const [tip, setTip] = useState<Tip>({ label: "", y: 0, open: false })
  const timer = useRef(0)
  const closedAt = useRef(-Infinity)
  const owner = useRef<HTMLElement | null>(null)
  const open = enabled && tip.open

  const heightOf = useCallback(
    (element: HTMLElement | null) => {
      const frame = sidebar.current?.getBoundingClientRect()
      if (!frame || !element) return 0
      const box = element.getBoundingClientRect()
      return Math.min(Math.max(box.top + box.height / 2 - frame.top, EDGE), frame.height - EDGE)
    },
    [sidebar],
  )

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setTip((current) => {
      if (!current.open) return current
      return { ...current, open: false }
    })
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Also while a label is still waiting to be shown.
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [enabled, hide])

  useEffect(() => {
    if (!open) return
    return () => {
      closedAt.current = performance.now()
    }
  }, [open])

  const show = (element: HTMLElement, label: string, wait = FIRST_MS) => {
    window.clearTimeout(timer.current)
    const next = Boolean(open) || performance.now() - closedAt.current < WARM_MS
    const act = () => {
      owner.current = element
      setTip({ label, y: heightOf(element), open: next ? "next" : "first" })
    }
    if (next || wait === 0) act()
    else timer.current = window.setTimeout(act, wait)
  }

  const target = (label: string): TipTarget | undefined => {
    if (!enabled) return undefined
    return {
      onPointerEnter: (event) => {
        if (event.pointerType !== "touch") show(event.currentTarget, label)
      },
      onPointerLeave: hide,
      onPointerDown: hide,
      onFocus: (event) => {
        if (event.currentTarget.matches(":focus-visible")) show(event.currentTarget, label, 0)
      },
      onBlur: hide,
    }
  }

  /** On a short screen the sidebar scrolls, also when the keyboard reaches an item below the edge. */
  const onScroll = () => {
    if (open) setTip((current) => ({ ...current, y: heightOf(owner.current) }))
  }

  const element = (
    <span aria-hidden="true" data-tip data-open={open || undefined} className={styles.tip} style={{ top: tip.y }}>
      {tip.label}
    </span>
  )
  return { target, show, hide, onScroll, element }
}
