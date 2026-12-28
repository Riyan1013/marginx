/**
 * The path the small mascot takes when the Quick estimate / Full costs switch
 * changes: crouch, one flip over the label in a high arc, a small squash on
 * landing. Decoration only.
 *
 * A path always starts from the pose it is given, so a click in mid-air bends
 * the flight from where he is instead of jumping or queueing.
 */

import type { EstimateMode } from "./coverage"

export interface Pose {
  /** How far along the switch, in %: 0 on Quick estimate, 100 on Full costs. */
  x: number
  /** Pixels above (negative) his place. */
  y: number
  /** Degrees. Quick rests at 0 and Full at 360, so going back unwinds the flip the other way. */
  turn: number
  scaleX: number
  scaleY: number
}

export interface Frame extends Pose {
  /** Milliseconds from the click. */
  at: number
}

export interface Hop {
  frames: Frame[]
  duration: number
  /** When his feet touch the switch again; the squash follows. */
  landsAt: number
}

export const restPose = (mode: EstimateMode): Pose => ({ x: mode === "full" ? 100 : 0, y: 0, turn: mode === "full" ? 360 : 0, scaleX: 1, scaleY: 1 })

/** High enough for his feet to clear the label under him. */
export const HOP_HEIGHT = 30
const CROUCH_MS = 100
const AIR_MS = 390
const SQUASH_MS = 130
const AIR_FRAMES = 24
/** He looks a little further away at the top, which also keeps the flip clear of the label. */
const SHRINK = 0.22
/** 2 would be a round arc. Higher: steep up, high across the label, steep down. */
const ARC = 4.6

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const smooth = (u: number) => u * u * u * (u * (6 * u - 15) + 10)
/** Height of the arc (0 to 1) at a point along it (0 to 1). */
const arc = (along: number) => Math.max(0, 1 - Math.abs(2 * along - 1) ** ARC) ** (1 / ARC)

export function planHop(from: Pose, to: EstimateMode): Hop {
  const rest = restPose(to)
  const frames: Frame[] = [{ at: 0, ...from }]
  const grounded = from.y > -1
  // A short way back (he had hardly left) gets a smaller, quicker hop.
  const share = Math.min(1, Math.abs(rest.x - from.x) / 100)

  let at = 0
  if (grounded && share > 0.9) {
    frames.push({ ...from, at: CROUCH_MS * 0.75, scaleX: 1.1, scaleY: 0.78 })
    at = CROUCH_MS
    frames.push({ ...from, at, scaleX: 0.96, scaleY: 1.06 })
  }

  const start = frames[frames.length - 1]
  const air = AIR_MS * (0.4 + 0.6 * Math.max(share, -from.y / HOP_HEIGHT))
  // What is left of the hump: none is added to the height he already has.
  const hump = HOP_HEIGHT * Math.min(1, share * 1.5) * (1 - Math.min(1, -start.y / HOP_HEIGHT))
  for (let i = 1; i <= AIR_FRAMES; i++) {
    const u = i / AIR_FRAMES
    const along = smooth(u)
    const up = arc(along)
    const size = 1 - SHRINK * Math.sin(Math.PI * u) * share
    frames.push({
      at: at + air * u,
      x: mix(start.x, rest.x, along),
      // From mid-air: he keeps his height until he is nearly there.
      y: start.y * (1 - u ** 6) - hump * up,
      turn: mix(start.turn, rest.turn, along),
      scaleX: mix(start.scaleX, 1, u) * size,
      scaleY: mix(start.scaleY, 1, u) * size,
    })
  }
  const landsAt = at + air
  // Exact, so nothing is left over from rounding.
  frames[frames.length - 1] = { at: landsAt, ...rest }
  frames.push({ at: landsAt + SQUASH_MS * 0.4, ...rest, scaleX: 1.12, scaleY: 0.84 })
  frames.push({ at: landsAt + SQUASH_MS, ...rest })
  return { frames, landsAt, duration: landsAt + SQUASH_MS }
}
