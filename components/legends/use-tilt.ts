"use client"

import { type RefObject, useEffect } from "react"

/**
 * Pointer-driven tilt. Writes three CSS custom properties on the element:
 *   --tx, --ty  pointer position from -1 to 1 (0 = centre)
 *   --ta        0 to 1, how "active" the light is (fades out on leave)
 * Children turn these into transforms and opacity, so React never re-renders
 * while the pointer moves. Works for mouse, pen and touch drag. Does nothing
 * when disabled or when the user prefers reduced motion.
 *
 * Attach it to an element that is NOT itself transformed, so its bounding
 * box stays still while the card inside tilts.
 */
export function useTilt(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    const reset = () => {
      el.style.setProperty("--tx", "0")
      el.style.setProperty("--ty", "0")
      el.style.setProperty("--ta", "0")
    }
    if (!enabled || reduce.matches) {
      reset()
      return
    }

    const cur = { x: 0, y: 0, a: 0 }
    const target = { x: 0, y: 0, a: 0 }
    let frame = 0

    const write = () => {
      el.style.setProperty("--tx", cur.x.toFixed(4))
      el.style.setProperty("--ty", cur.y.toFixed(4))
      el.style.setProperty("--ta", cur.a.toFixed(4))
    }
    const tick = () => {
      cur.x += (target.x - cur.x) * 0.16
      cur.y += (target.y - cur.y) * 0.16
      cur.a += (target.a - cur.a) * 0.12
      write()
      const moving = Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) + Math.abs(target.a - cur.a) > 0.002
      frame = moving ? requestAnimationFrame(tick) : 0
    }
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const clamp = (v: number) => Math.max(-1, Math.min(1, v))

    const onMove = (event: PointerEvent) => {
      const box = el.getBoundingClientRect()
      target.x = clamp(((event.clientX - box.left) / box.width) * 2 - 1)
      target.y = clamp(((event.clientY - box.top) / box.height) * 2 - 1)
      target.a = 1
      kick()
    }
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") el.setPointerCapture(event.pointerId)
      onMove(event)
    }
    const onLeave = () => {
      target.x = 0
      target.y = 0
      target.a = 0
      kick()
    }
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") onLeave()
    }

    el.addEventListener("pointermove", onMove)
    el.addEventListener("pointerdown", onDown)
    el.addEventListener("pointerleave", onLeave)
    el.addEventListener("pointerup", onUp)
    el.addEventListener("pointercancel", onLeave)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener("pointermove", onMove)
      el.removeEventListener("pointerdown", onDown)
      el.removeEventListener("pointerleave", onLeave)
      el.removeEventListener("pointerup", onUp)
      el.removeEventListener("pointercancel", onLeave)
      reset()
    }
  }, [ref, enabled])
}
