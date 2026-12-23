// Tests for lib/safety/proxy-headers.ts. Run with: pnpm test

import { test } from "node:test"
import assert from "node:assert/strict"
import { CLIENT_IP_HEADER, SECRET_HEADER, upstreamHeaders, vercelVisitorIp } from "./proxy-headers.ts"

const SECRET = "test-secret-not-real"

test("on Vercel with a secret, the visitor IP and secret are added", () => {
  const out = upstreamHeaders(new Headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" }), {
    secret: SECRET,
    onVercel: true,
  })
  assert.equal(out.get(SECRET_HEADER), SECRET)
  assert.equal(out.get(CLIENT_IP_HEADER), "203.0.113.9")
})

test("headers a browser sends are replaced, never passed on", () => {
  const forged = new Headers({
    "x-real-ip": "203.0.113.9",
    [SECRET_HEADER]: "guess",
    [CLIENT_IP_HEADER]: "198.51.100.1",
  })
  const withSecret = upstreamHeaders(forged, { secret: SECRET, onVercel: true })
  assert.equal(withSecret.get(CLIENT_IP_HEADER), "203.0.113.9")
  assert.equal(withSecret.get(SECRET_HEADER), SECRET)
  const withoutSecret = upstreamHeaders(forged, { secret: undefined, onVercel: true })
  assert.equal(withoutSecret.get(SECRET_HEADER), null)
  assert.equal(withoutSecret.get(CLIENT_IP_HEADER), null)
})

test("without a secret nothing is added", () => {
  const out = upstreamHeaders(new Headers({ "x-real-ip": "203.0.113.9" }), { secret: "", onVercel: true })
  assert.equal(out.get(SECRET_HEADER), null)
  assert.equal(out.get(CLIENT_IP_HEADER), null)
})

test("off Vercel the client's own headers are not trusted", () => {
  assert.equal(vercelVisitorIp(new Headers({ "x-real-ip": "203.0.113.9" }), false), null)
  const out = upstreamHeaders(new Headers({ "x-real-ip": "203.0.113.9" }), { secret: SECRET, onVercel: false })
  assert.equal(out.get(SECRET_HEADER), null)
})

test("x-forwarded-for is used when x-real-ip is missing", () => {
  assert.equal(vercelVisitorIp(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }), true), "203.0.113.9")
  assert.equal(vercelVisitorIp(new Headers(), true), null)
})

test("spaces and newlines around the secret are dropped", () => {
  const out = upstreamHeaders(new Headers({ "x-real-ip": "203.0.113.9" }), { secret: ` ${SECRET}\n`, onVercel: true })
  assert.equal(out.get(SECRET_HEADER), SECRET)
  const blank = upstreamHeaders(new Headers({ "x-real-ip": "203.0.113.9" }), { secret: "  ", onVercel: true })
  assert.equal(blank.get(SECRET_HEADER), null)
})

test("other request headers are kept", () => {
  const out = upstreamHeaders(new Headers({ "content-type": "application/json" }), { secret: SECRET, onVercel: true })
  assert.equal(out.get("content-type"), "application/json")
})
