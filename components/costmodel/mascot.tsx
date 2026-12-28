import { type Ref, useEffect, useId, useImperativeHandle, useRef } from "react"
import type { EstimateMode } from "@/lib/costmodel/coverage"
import { type Frame, type Pose, planHop, restPose } from "@/lib/costmodel/hop"
import styles from "./mode-switch.module.css"

/** What the switch asks of him. Everything else he does by himself. */
export interface MascotHandle {
  /** Flips over to the other side from wherever he is. Returns when he lands, in ms. */
  hop: (to: EstimateMode) => number
  /** Turns his eyes to an element; null looks ahead again. */
  look: (target: Element | null) => void
  /** Pumps his green arrow twice. */
  cheer: () => void
}

const BLINK_EVERY_MS = 4600
const BLINK_MS = 520
/** How far the pupils can move, in drawing units. */
const LOOK = 1.25

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * The MarginX logo with a face, living in the Quick estimate / Full costs
 * switch. Decoration only: hidden from screen readers and never clickable.
 *
 * Each kind of movement has its own element (along, up, turn, squash), so all
 * of them run on the compositor and can be read back at any moment.
 */
export function Mascot({ mode, ref }: { mode: EstimateMode; ref: Ref<MascotHandle> }) {
  const id = `mascot${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const along = useRef<HTMLSpanElement>(null)
  const up = useRef<HTMLSpanElement>(null)
  const turn = useRef<HTMLSpanElement>(null)
  const squash = useRef<HTMLSpanElement>(null)
  const face = useRef<SVGSVGElement>(null)
  const flight = useRef<Animation[]>([])
  /** Where he was last sent, to tell a click on the switch from any other change of `mode`. */
  const sentTo = useRef<EstimateMode>(mode)

  useImperativeHandle(ref, () => ({
    hop(to) {
      sentTo.current = to
      if (!along.current || !up.current || !turn.current || !squash.current) return 0
      const from = readPose(along.current, up.current, turn.current, squash.current)
      const { frames, duration, landsAt } = planHop(from, to)
      const play = (element: Element, frame: (at: Frame) => Keyframe) =>
        element.animate(frames.map((at) => ({ offset: at.at / duration, ...frame(at) })), { duration, easing: "linear" })
      const previous = flight.current
      flight.current = [
        play(along.current, ({ x }) => ({ translate: `${x}% 0px` })),
        play(up.current, ({ y }) => ({ translate: `0px ${y}px` })),
        play(turn.current, (at) => ({ rotate: `${at.turn}deg` })),
        play(squash.current, ({ scaleX, scaleY }) => ({ scale: `${scaleX} ${scaleY}` })),
      ]
      for (const animation of previous) animation.cancel()
      return landsAt
    },
    look(target) {
      if (!face.current) return
      let x = 0
      let y = 0
      if (target) {
        const me = face.current.getBoundingClientRect()
        const it = target.getBoundingClientRect()
        const dx = it.left + it.width / 2 - (me.left + me.width / 2)
        const dy = it.top + it.height / 2 - (me.top + me.height / 2)
        const far = Math.hypot(dx, dy) || 1
        x = (dx / far) * LOOK
        y = (dy / far) * LOOK
      }
      face.current.style.setProperty("--look-x", `${x.toFixed(2)}px`)
      face.current.style.setProperty("--look-y", `${y.toFixed(2)}px`)
    },
    cheer() {
      const rest = { translate: "0px 0px" }
      const out = { translate: "2px -2px" }
      face.current?.querySelector("[data-arrow]")?.animate([rest, out, rest, out, rest], { duration: 520, easing: "ease-in-out" })
    },
  }), [])

  // The estimate changed without a click (another analysis was opened): he is simply there.
  useEffect(() => {
    if (sentTo.current === mode) return
    sentTo.current = mode
    for (const animation of flight.current) animation.cancel()
    flight.current = []
  }, [mode])

  // A slow blink every few seconds while he is relaxed. A timer, not an endless
  // animation: nothing runs in between, and nothing runs in a hidden tab.
  useEffect(() => {
    if (mode !== "quick") return
    let timer: number | undefined
    const start = () => {
      window.clearInterval(timer)
      if (document.hidden) return
      timer = window.setInterval(() => {
        if (reducedMotion()) return
        // No first or last frame: the blink starts and ends wherever the lids are.
        const blink = (part: string, shut: Keyframe) =>
          face.current?.querySelectorAll(part).forEach((element) =>
            element.animate([{ ...shut, offset: 0.4 }, { ...shut, offset: 0.6 }], { duration: BLINK_MS, easing: "ease-in-out" }),
          )
        blink("[data-lid]", { translate: "0px 0px" })
        blink("[data-lash]", { opacity: 1 })
      }, BLINK_EVERY_MS)
    }
    start()
    document.addEventListener("visibilitychange", start)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", start)
    }
  }, [mode])

  const rest = restPose(mode)
  return (
    <span ref={along} aria-hidden="true" data-mascot className={styles.along} style={{ translate: `${rest.x}% 0px` }}>
      <span ref={up} className={styles.seat}>
        <span ref={turn} className={styles.turn} style={{ rotate: `${rest.turn}deg` }}>
          <span ref={squash} className={styles.squash}>
            <svg ref={face} viewBox="0 0 32 32" fill="none" data-mode={mode} className={styles.face}>
              <defs>
                <linearGradient id={`${id}-a`} x1="6" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#7DA8FF" />
                  <stop offset="1" stopColor="#8B6CF6" />
                </linearGradient>
                <linearGradient id={`${id}-b`} x1="7" y1="25" x2="25" y2="7" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#22C7B8" />
                  <stop offset="1" stopColor="#4ADE80" />
                </linearGradient>
                <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
                  <rect width="32" height="32" fill="#fff" />
                  <path d="M7.5 24.5L24.5 7.5" stroke="#000" strokeWidth="8.6" strokeLinecap="round" />
                </mask>
                <clipPath id={`${id}-e`}>
                  <ellipse rx="3" ry="3.4" />
                </clipPath>
              </defs>
              {/* The app icon (app/icon.svg). The rim keeps him visible against the dark header in mid-air. */}
              <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="#0f1420" stroke="#34415f" />
              <g transform="translate(2.4 2.4) scale(0.85)" strokeWidth="4.6" strokeLinecap="round">
                <path d="M7.5 7.5L24.5 24.5" stroke={`url(#${id}-a)`} mask={`url(#${id}-m)`} />
                <path data-arrow d="M7.5 24.5L24.5 7.5M24.5 7.5H18M24.5 7.5V14" stroke={`url(#${id}-b)`} strokeLinejoin="round" />
              </g>
              <Eye x={7.4} clip={`${id}-e`} />
              <Eye x={24.6} clip={`${id}-e`} />
              <path d="M13.7 25.6q2.3 2.2 4.6 0" stroke="#eef2fb" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
        </span>
      </span>
    </span>
  )
}

function Eye({ x, clip }: { x: number; clip: string }) {
  return (
    <g transform={`translate(${x} 17.4)`}>
      <g className={styles.eye}>
        {/* A rim in the badge's own colour keeps the eye apart from the X. */}
        <ellipse rx="3.7" ry="4.1" fill="#0f1420" />
        <g clipPath={`url(#${clip})`}>
          <ellipse rx="3" ry="3.4" fill="#fff" />
          <circle r="1.65" fill="#0f1420" className={styles.pupil} />
          <g data-lid className={styles.lid}>
            <path d="M-4 -4.6H4V3.7Q0 4.4 -4 3.7Z" fill="#2f3b5a" />
            {/* Shown only by a blink: a contented curve. */}
            <path data-lash opacity="0" d="M-2.3 0.9Q0 3.1 2.3 0.9" stroke="#c9d5ee" strokeWidth="0.95" strokeLinecap="round" />
          </g>
        </g>
      </g>
    </g>
  )
}

function readPose(along: Element, up: Element, turn: Element, squash: Element): Pose {
  // Computed "translate" is "x y", without y when it is 0; "scale" is "x y", without y when both are equal.
  const numbers = (value: string) => (value === "none" ? [] : value.split(" ").map(parseFloat))
  const [x = 0] = numbers(getComputedStyle(along).translate)
  const [, y = 0] = numbers(getComputedStyle(up).translate)
  const [angle = 0] = numbers(getComputedStyle(turn).rotate)
  const [scaleX = 1, scaleY = scaleX] = numbers(getComputedStyle(squash).scale)
  return { x, y, turn: angle, scaleX, scaleY }
}
