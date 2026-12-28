// Tests for lib/costmodel/hop.ts, the mascot's path. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { registerHooks } from "node:module"

// The app's bundler resolves "./x" to "./x.ts"; Node needs to be told.
registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
})
const { planHop, restPose } = await import("./hop.ts")

const PARTS = ["x", "y", "turn", "scaleX", "scaleY"]
const pose = (frame) => Object.fromEntries(PARTS.map((part) => [part, frame[part]]))

/** The pose at a moment, as the browser draws it: straight between two frames. */
function poseAt(hop, ms) {
  const next = Math.max(1, hop.frames.findIndex((frame) => frame.at >= ms))
  const [a, b] = [hop.frames[next - 1], hop.frames[next]]
  const share = (ms - a.at) / (b.at - a.at)
  return Object.fromEntries(PARTS.map((part) => [part, a[part] + (b[part] - a[part]) * share]))
}

test("a full switch flips once, lands, and ends exactly in the other seat", () => {
  for (const [from, to] of [["quick", "full"], ["full", "quick"]]) {
    const hop = planHop(restPose(from), to)
    assert.equal(hop.duration, 620)
    assert.deepEqual(pose(hop.frames[0]), restPose(from))
    assert.deepEqual(pose(hop.frames.at(-1)), restPose(to))
    assert.equal(Math.abs(restPose(to).turn - restPose(from).turn), 360)
    assert.ok(hop.landsAt < hop.duration)
  }
})

test("a click at any moment continues from where he is, without a jump", () => {
  for (const [from, to] of [["quick", "full"], ["full", "quick"]]) {
    const first = planHop(restPose(from), to)
    for (let ms = 10; ms < first.duration; ms += 10) {
      const here = poseAt(first, ms)
      const back = planHop(here, from)
      assert.deepEqual(pose(back.frames[0]), here)
      assert.deepEqual(pose(back.frames.at(-1)), restPose(from))
      assert.ok(back.duration <= 620, `${ms}: ${back.duration}`)
      for (let i = 1; i < back.frames.length; i++) {
        const [a, b] = [back.frames[i - 1], back.frames[i]]
        assert.ok(b.at > a.at, `${ms}: time goes forward`)
        assert.ok(Math.abs(b.y - a.y) < 16 && Math.abs(b.x - a.x) < 16 && Math.abs(b.turn - a.turn) < 40, `${ms}: frame ${i} jumps`)
      }
    }
  }
})

// ---------------------------------------------------------------- he never covers the label

/** How deep his badge reaches into the letters of "Quick estimate", and how far above his middle he gets, in px. */
function measure(frames, { width, size, edge, gap, text, letters }) {
  const [left, right] = [edge + size + gap, edge + size + gap + text]
  let overlap = 0
  let top = 0
  const half = size / 2
  const corner = size / 4
  const outline = []
  for (const [sx, sy, quarter] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let i = 0; i <= 4; i++) {
      const angle = (quarter + i / 4) * (Math.PI / 2)
      outline.push([sx * (half - corner) + corner * Math.cos(angle), sy * (half - corner) + corner * Math.sin(angle)])
    }
  }
  const hop = { frames }
  for (let ms = 1; ms < frames.at(-1).at; ms += 4) {
    const { x, y, turn, scaleX, scaleY } = poseAt(hop, ms)
    const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
    for (const [px, py] of outline) {
      const across = px * scaleX
      const down = half - (half - py) * scaleY // squashed towards his feet
      const atX = edge + half + (x / 100) * width + across * cos - down * sin
      const atY = y + across * sin + down * cos
      top = Math.min(top, atY)
      if (atX > left && atX < right) overlap = Math.max(overlap, Math.min(atY + letters, atX - left, right - atX))
    }
  }
  return { overlap, top }
}

const LAYOUTS = {
  desktop: { width: 176, size: 34, edge: 14, gap: 8, text: 98, letters: 6 },
  "375 px": { width: 167.5, size: 34, edge: 10, gap: 8, text: 98, letters: 6 },
  "320 px": { width: 140, size: 30, edge: 8, gap: 6, text: 84, letters: 6 },
}

test("a whole flip never touches the label and stays inside the page", () => {
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    for (const [from, to] of [["quick", "full"], ["full", "quick"]]) {
      const { overlap, top } = measure(planHop(restPose(from), to).frames, layout)
      assert.equal(overlap, 0, `${name} to ${to}`)
      // 24 px above the switch, 4 px of track and half a pill (22 px) are there above his middle.
      assert.ok(top > -50, `${name}: ${top}`)
    }
  }
})

test("turning back in mid-air does not touch the label either", () => {
  let worst = { overlap: 0 }
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    for (const [from, to] of [["quick", "full"], ["full", "quick"]]) {
      const first = planHop(restPose(from), to)
      for (let ms = 10; ms < first.landsAt; ms += 10) {
        const { overlap } = measure(planHop(poseAt(first, ms), from).frames, layout)
        if (overlap > worst.overlap) worst = { overlap, name, to, ms }
      }
    }
  }
  assert.ok(worst.overlap < 1, JSON.stringify(worst))
})
