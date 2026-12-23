// The Full costs (Preview) screen switch.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { COST_MODEL_ENABLED } from "./config.ts"

test("the Full costs screen is switched on", () => {
  assert.equal(COST_MODEL_ENABLED, true)
})

test("switching it off leaves only the Quick estimate in Scenario Studio", () => {
  const entry = readFileSync(new URL("../../components/studio/studio-entry.tsx", import.meta.url), "utf8")
  assert.match(entry, /if \(!COST_MODEL_ENABLED\) return <QuickEstimate \/>/)
})
