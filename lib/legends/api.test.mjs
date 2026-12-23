// Tests for the artwork part of lib/legends/api.ts. Run with: pnpm test
// fetch is replaced by a stub: nothing reaches the network or Cloudflare.

import { test } from "node:test"
import assert from "node:assert/strict"
import { artProblem, requestArtwork } from "./api.ts"

function stubFetch(status, body, headers = {}) {
  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
}

test("a per-visitor artwork limit is read as its own code", async () => {
  stubFetch(429, { detail: { code: "visitor_daily_cap", message: "limited" } }, { "retry-after": "3600" })
  const outcome = await requestArtwork({ category: "textiles", description: "" })
  assert.deepEqual(outcome, { kind: "error", code: "visitor_daily_cap", retryAfter: 3600 })
})

test("the per-minute limit keeps the existing rate_limited handling", async () => {
  stubFetch(429, { detail: { code: "rate_limited", message: "limited" } }, { "retry-after": "40" })
  const outcome = await requestArtwork({ category: "textiles", description: "" })
  assert.deepEqual(outcome, { kind: "error", code: "rate_limited", retryAfter: 40 })
  assert.equal(artProblem("rate_limited", 40, true).canRetry, true)
})

test("the message says the card keeps its picture or emblem", () => {
  const withArt = artProblem("visitor_daily_cap", 3600, true)
  assert.match(withArt.detail, /keeps its current picture/)
  assert.match(withArt.detail, /10 pictures a day/)
  assert.equal(withArt.canRetry, false)
  assert.match(artProblem("visitor_daily_cap", 3600, false).detail, /keeps its emblem/)
})
