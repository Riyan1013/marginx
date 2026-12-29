import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { cx } from "@/components/studio/ui"
import styles from "./sidebar.module.css"

/** One item (44 px) and the gap below it (4 px). */
const STEP = 48

/**
 * The light behind the active item: one shape that glides from item to item.
 *
 * Transitions do the moving, so a new target is always reached from wherever
 * the light is at that moment. `from` is the item it starts at when it appears.
 */
export function SidebarLight({ index, from, gold, fromGold }: { index: number; from: number; gold: boolean; fromGold: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const topEdge = useRef<HTMLDivElement>(null)
  // What React renders stays as it was at first; the effect below moves the light from there.
  const [start] = useState({ index, from, fromGold })
  const target = useRef(index)

  // Once it has set off, the start is used up: showing the sidebar again must not replay it.
  useLayoutEffect(() => {
    if (!root.current || !topEdge.current) return
    void getComputedStyle(topEdge.current).transform // starts the move
    root.current.dataset.from = ""
    root.current.style.setProperty("--from", root.current.style.getPropertyValue("--top"))
  }, [])

  useLayoutEffect(() => {
    if (!root.current || !topEdge.current || target.current === index) return
    target.current = index
    const top = index * STEP
    // Which edge leads depends on where the light really is, also halfway a move.
    const now = new DOMMatrixReadOnly(getComputedStyle(topEdge.current).transform).m42
    root.current.dataset.dir = top > now ? "down" : "up"
    root.current.style.setProperty("--top", `${top}px`)
    root.current.style.setProperty("--from", `${top}px`)
  }, [index])

  return (
    <div
      ref={root}
      aria-hidden="true"
      data-light
      data-dir={start.index > start.from ? "down" : "up"}
      data-from={start.fromGold ? "gold" : ""}
      data-tone={gold ? "gold" : "blue"}
      className={styles.light}
      style={{ "--top": `${start.index * STEP}px`, "--from": `${start.from * STEP}px` } as CSSProperties}
    >
      <div className={styles.field}>
        <div className={styles.halo}>
          <Tones />
        </div>
        <div className={styles.pane}>
          <div ref={topEdge} className={styles.topEdge}>
            <Glass />
            <div className={styles.rim}>
              <Tones />
            </div>
          </div>
        </div>
        <div className={styles.beam}>
          <div className={styles.topEdge}>
            <Glass />
          </div>
        </div>
      </div>
    </div>
  )
}

function Glass(): ReactNode {
  return (
    <div className={styles.steady}>
      <div className={styles.bottomEdge}>
        <Tones />
      </div>
    </div>
  )
}

/** The same light in blue and in gold; the styles crossfade them. */
export function Tones({ className }: { className?: string }) {
  return (
    <>
      <span className={cx(styles.blue, className)} />
      <span className={cx(styles.gold, className)} />
    </>
  )
}
