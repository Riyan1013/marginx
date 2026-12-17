import type { ScenarioKey } from "@/types/studio"

/** Display name and identity colours for each scenario (static class strings for Tailwind). */
export const SCENARIO_META: Record<ScenarioKey, { name: string; rule: string; text: string }> = {
  best: { name: "Best", rule: "bg-scn-best", text: "text-scn-best" },
  base: { name: "Base", rule: "bg-scn-base", text: "text-scn-base" },
  worst: { name: "Worst", rule: "bg-scn-worst", text: "text-scn-worst" },
}

/** "Best", "Best and Base", "Best, Base and Worst". */
export function joinNames(keys: readonly ScenarioKey[]): string {
  const names = keys.map((key) => SCENARIO_META[key].name)
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}
