/**
 * Materials for each tier's frame. Richer metal, gems and foil as the tier rises:
 *   Unstable  - scorched black iron, ember cracks, almost no foil
 *   Common    - weathered pewter, iron studs, no gems, matte
 *   Uncommon  - bronze with emeralds and verdigris light
 *   Rare      - polished silver with sapphires
 *   Epic      - rose gold with amethysts and magenta foil
 *   Legendary - the approved aged gold with teal and violet gems (unchanged)
 *
 * Decoration only: a theme never changes a figure on the card.
 */

import type { LegendTier } from "@/lib/legends/types"

export type Stops = [number, string][]
export type GemTone = { hi: string; light: string; mid: string; dark: string; deep: string }
type Rgb = [number, number, number]

export interface TierTheme {
  metal: Stops // diagonal metal used for every band
  metalV: [string, string, string, string, string] // vertical metal (plates, cartouches)
  brass: [string, string, string] // plate centre
  edge: [string, string, string]
  line: string // solid metal for straight lines
  accent: string // small stars and rivet centres
  ink: string // engraving shadow
  hi: string // engraving light
  label: string // cartouche and medallion lettering
  statLabel: string
  route: string // trade-route engraving on the field
  shadeRamp: [string, string, string, string, string, string]
  gemA: GemTone // side gems, emblem body
  gemB: GemTone // divider gems, emblem detail
  field: [string, string, string, string, string]
  mottle: [Rgb, Rgb]
  mottleOpacity: [number, number]
  sparkle: [number, number, number] // opacity of the three sparkle layers
  graticule: string
  graticuleOpacity: number
  tierGlow: [string, number, string, number]
  tierFill: [string, string, string, string]
  tierGlowF: [string, number, string, number]
  groove: string
  enamel: [string, string, string]
  medallionGlow: [string, number]
  panel: [string, string]
  panelLine: string
  specular: string
  grain: Rgb
  sky: [string, string, string, string, string]
  aura: [string, string]
  /** How brightly the window and emblem glow (1 = full). Dim for the low tiers. */
  glow: number
  ornament: {
    rope: boolean
    innerMolding: boolean
    filigree: "none" | "plain" | "leaf"
    corners: "stud" | "star" | "compass"
    sideGems: boolean
    bezelDiamonds: boolean
    fineTicks: boolean
    cracks: boolean
  }
}

const GOLD: Stops = [
  [0, "#2e1d07"],
  [0.12, "#7d5a22"],
  [0.24, "#d8b56a"],
  [0.31, "#f2dca0"],
  [0.4, "#9c7232"],
  [0.53, "#4f3511"],
  [0.65, "#b38a44"],
  [0.75, "#e9cf8c"],
  [0.86, "#7a5420"],
  [1, "#271806"],
]

const metal = (c: string[]): Stops => [0, 0.12, 0.24, 0.31, 0.4, 0.53, 0.65, 0.75, 0.86, 1].map((o, i) => [o, c[i]])

const TEAL: GemTone = { hi: "#e6fffb", light: "#8ff5ea", mid: "#22c7bd", dark: "#0b6c70", deep: "#05343a" }
const VIOLET: GemTone = { hi: "#fbeaff", light: "#d79bff", mid: "#9d4dff", dark: "#56209c", deep: "#270b4d" }
const MAGENTA: GemTone = { hi: "#ffe8f6", light: "#ff9fd6", mid: "#e0399c", dark: "#8a1a5e", deep: "#3d0a2a" }
const SAPPHIRE: GemTone = { hi: "#eaf2ff", light: "#9cc2ff", mid: "#3a7bff", dark: "#173f9e", deep: "#0a1d4d" }
const ICE: GemTone = { hi: "#f0ffff", light: "#a8f0ff", mid: "#38c6f0", dark: "#11607e", deep: "#062a38" }
const EMERALD: GemTone = { hi: "#eafff2", light: "#8ff0b8", mid: "#22b870", dark: "#0b6a3e", deep: "#05341f" }
const JADE: GemTone = { hi: "#e8fff8", light: "#8ae8cc", mid: "#2aa88a", dark: "#0f5e4c", deep: "#062e26" }
const SLATE: GemTone = { hi: "#e6eef4", light: "#a8b8c4", mid: "#6a7c8a", dark: "#36444e", deep: "#1a2228" }
const EMBER: GemTone = { hi: "#fff0e0", light: "#ffb070", mid: "#ff5a2a", dark: "#9a1e0a", deep: "#400a04" }
// Burnt-out crystal for the Unstable emblem body: the ember shows only in the cracks and small gems.
const CINDER: GemTone = { hi: "#d8b8a8", light: "#8a5a48", mid: "#5a2a1c", dark: "#2e120c", deep: "#140806" }

export const TIER_THEMES: Record<LegendTier, TierTheme> = {
  legendary: {
    metal: GOLD,
    metalV: ["#fff1c4", "#dcb062", "#8f6424", "#c99a46", "#4c310c"],
    brass: ["#d9b46a", "#b48a44", "#7c5722"],
    edge: ["#3a2a12", "#120c05", "#2c1f0c"],
    line: "#d4ad5e",
    accent: "#f6dc95",
    ink: "#2a1806",
    hi: "#fff1c4",
    label: "#e9cd85",
    statLabel: "#d9c08a",
    route: "#e8c877",
    shadeRamp: ["#3f2709", "#6f4a17", "#a77a2f", "#d6ad5c", "#f6df9f", "#fff4cf"],
    gemA: TEAL,
    gemB: VIOLET,
    field: ["#05242c", "#08303d", "#141f4f", "#2a1250", "#0e0620"],
    mottle: [[0.2, 0.95, 0.9], [0.65, 0.3, 1]],
    mottleOpacity: [0.55, 0.5],
    sparkle: [0.9, 0.75, 0.55],
    graticule: "#7ff3e6",
    graticuleOpacity: 0.07,
    tierGlow: ["#ffd77a", 0.55, "#38e0cf", 0.18],
    tierFill: ["#fffdf0", "#ffe9a8", "#f3bb4c", "#a86c18"],
    tierGlowF: ["#ffc861", 0.85, "#3fe6d6", 0.45],
    groove: "#5a3a0c",
    enamel: ["#4a35a0", "#1d1650", "#07071a"],
    medallionGlow: ["#5ff0e2", 0.25],
    panel: ["#101c28", "#05090f"],
    panelLine: "#7ff3e6",
    specular: "#fff3d2",
    grain: [0.1, 0.06, 0.01],
    sky: ["#040b18", "#0b2342", "#24205e", "#3b3487", "#5d63b8"],
    aura: ["#2be0c8", "#9a5bff"],
    glow: 1,
    ornament: { rope: true, innerMolding: true, filigree: "leaf", corners: "compass", sideGems: true, bezelDiamonds: true, fineTicks: true, cracks: false },
  },
  epic: {
    metal: metal(["#2a1010", "#74382c", "#d99a86", "#f6d2c2", "#9a5a48", "#4a2018", "#b77562", "#eebda8", "#7a3c2e", "#24100c"]),
    metalV: ["#ffe2d6", "#dc9e88", "#8e4c3c", "#c98670", "#47201a"],
    brass: ["#dba390", "#b47a66", "#7c4a3c"],
    edge: ["#3a1c18", "#120707", "#2c1410"],
    line: "#d99c86",
    accent: "#f6cdbd",
    ink: "#2a0f0a",
    hi: "#ffe4d8",
    label: "#ebbfae",
    statLabel: "#d9b2a4",
    route: "#e7a6c8",
    shadeRamp: ["#3f1a12", "#6f3224", "#a8614c", "#d99a84", "#f6cdbd", "#fff0e8"],
    gemA: VIOLET,
    gemB: MAGENTA,
    field: ["#1a0a2e", "#2a0f45", "#3d1258", "#4a0f45", "#12061c"],
    mottle: [[0.85, 0.3, 1], [1, 0.35, 0.7]],
    mottleOpacity: [0.5, 0.45],
    sparkle: [0.85, 0.75, 0.5],
    graticule: "#e7a6ff",
    graticuleOpacity: 0.07,
    tierGlow: ["#ff9fd6", 0.45, "#9d4dff", 0.25],
    tierFill: ["#fff4fb", "#ffc8ec", "#e070c0", "#7a2a8a"],
    tierGlowF: ["#ff7ad0", 0.8, "#9d4dff", 0.5],
    groove: "#4a1438",
    enamel: ["#6a2a9a", "#2e0f50", "#0c051a"],
    medallionGlow: ["#c77dff", 0.25],
    panel: ["#1c1028", "#0a050f"],
    panelLine: "#e7a6ff",
    specular: "#ffe6dc",
    grain: [0.1, 0.04, 0.03],
    sky: ["#0c0418", "#24093e", "#4a1260", "#6a1e7a", "#a04aa8"],
    aura: ["#e0399c", "#9d4dff"],
    glow: 0.95,
    ornament: { rope: true, innerMolding: true, filigree: "leaf", corners: "compass", sideGems: true, bezelDiamonds: true, fineTicks: true, cracks: false },
  },
  rare: {
    metal: metal(["#14181f", "#4d5866", "#b9c4d2", "#eef3f8", "#7a8696", "#2e3640", "#98a4b4", "#dde5ee", "#56606e", "#12161c"]),
    metalV: ["#f4f8fc", "#b8c3d0", "#66727f", "#a2adba", "#262c34"],
    brass: ["#c4ccd6", "#98a2ae", "#646d78"],
    edge: ["#2a3038", "#0b0d10", "#20252c"],
    line: "#b8c4d2",
    accent: "#e6eef8",
    ink: "#10151c",
    hi: "#f4f8ff",
    label: "#cdd8e6",
    statLabel: "#b8c6d6",
    route: "#a9c8f0",
    shadeRamp: ["#1c222a", "#3a434e", "#6c7886", "#a7b3c1", "#dbe4ee", "#f8fbff"],
    gemA: SAPPHIRE,
    gemB: ICE,
    field: ["#04101f", "#071a33", "#0c2552", "#10204a", "#050a18"],
    mottle: [[0.3, 0.6, 1], [0.4, 0.9, 1]],
    mottleOpacity: [0.45, 0.35],
    sparkle: [0.6, 0.4, 0.45],
    graticule: "#9cc2ff",
    graticuleOpacity: 0.06,
    tierGlow: ["#cfe2ff", 0.4, "#3a7bff", 0.2],
    tierFill: ["#ffffff", "#e4eefc", "#a9bfdc", "#4e6688"],
    tierGlowF: ["#9cc2ff", 0.7, "#3a7bff", 0.45],
    groove: "#1a2433",
    enamel: ["#2a4fa0", "#0f2250", "#050a1a"],
    medallionGlow: ["#6aa8ff", 0.22],
    panel: ["#0e1826", "#05090f"],
    panelLine: "#9cc2ff",
    specular: "#f0f6ff",
    grain: [0.03, 0.04, 0.06],
    sky: ["#030814", "#081a36", "#0f2d5c", "#1a3f7a", "#3a6ab0"],
    aura: ["#38c6f0", "#3a7bff"],
    glow: 0.85,
    ornament: { rope: true, innerMolding: true, filigree: "plain", corners: "star", sideGems: true, bezelDiamonds: true, fineTicks: true, cracks: false },
  },
  uncommon: {
    metal: metal(["#1c0f06", "#5e3416", "#b87a44", "#e2ad78", "#8a5228", "#3e2210", "#a2683a", "#d29a64", "#64391a", "#1a0e05"]),
    metalV: ["#f4d0a8", "#c88a52", "#7c4a22", "#b07440", "#3a1e0a"],
    brass: ["#c99262", "#a0683a", "#6a4020"],
    edge: ["#2e1a0c", "#0e0804", "#24140a"],
    line: "#c58c58",
    accent: "#e8b888",
    ink: "#1e0f05",
    hi: "#fbe0c2",
    label: "#e0b088",
    statLabel: "#cfae8e",
    route: "#7fd6a8",
    shadeRamp: ["#2e1708", "#5a3214", "#8e5628", "#c28a54", "#e8bc8c", "#fbe2c6"],
    gemA: EMERALD,
    gemB: JADE,
    field: ["#04160f", "#072319", "#0b2e22", "#0a2420", "#040c0a"],
    mottle: [[0.2, 0.85, 0.55], [0.3, 0.75, 0.7]],
    mottleOpacity: [0.4, 0.3],
    sparkle: [0.35, 0.2, 0.3],
    graticule: "#8ff0b8",
    graticuleOpacity: 0.05,
    tierGlow: ["#ffcf98", 0.35, "#22b870", 0.16],
    tierFill: ["#fff6ea", "#f6d2a8", "#d08a4c", "#6e3a14"],
    tierGlowF: ["#ffa860", 0.55, "#22b870", 0.35],
    groove: "#3a1e0a",
    enamel: ["#1c6a48", "#0c3324", "#04120c"],
    medallionGlow: ["#4fd89a", 0.18],
    panel: ["#0c1a14", "#050c09"],
    panelLine: "#8ff0b8",
    specular: "#ffe6cc",
    grain: [0.08, 0.05, 0.02],
    sky: ["#03100b", "#082218", "#0f3a2a", "#185040", "#2e7a60"],
    aura: ["#22b870", "#2aa88a"],
    glow: 0.75,
    ornament: { rope: true, innerMolding: false, filigree: "none", corners: "star", sideGems: true, bezelDiamonds: false, fineTicks: true, cracks: false },
  },
  common: {
    metal: metal(["#141516", "#3a3d40", "#7c8186", "#a3a8ad", "#5a5e62", "#2a2c2f", "#666b70", "#8e9398", "#404346", "#121314"]),
    metalV: ["#c4c8cc", "#8e9398", "#54585c", "#767b80", "#26282a"],
    brass: ["#8e9398", "#6c7176", "#484c50"],
    edge: ["#26282a", "#0b0c0d", "#1c1e20"],
    line: "#8a8f94",
    accent: "#b9bec3",
    ink: "#0e0f10",
    hi: "#dfe3e6",
    label: "#b4b9be",
    statLabel: "#a8adb2",
    route: "#8a9aa6",
    shadeRamp: ["#1c1d1f", "#36393c", "#55595d", "#7a7f84", "#a2a7ac", "#c8ccd0"],
    gemA: SLATE,
    gemB: SLATE,
    field: ["#0e1114", "#14181c", "#1a1f24", "#15191d", "#0a0c0e"],
    mottle: [[0.45, 0.5, 0.55], [0.5, 0.52, 0.6]],
    mottleOpacity: [0.3, 0.2],
    sparkle: [0, 0, 0.12],
    graticule: "#a8b8c4",
    graticuleOpacity: 0.05,
    tierGlow: ["#dfe3e6", 0.16, "#6a7c8a", 0.08],
    tierFill: ["#f4f6f8", "#d4d8dc", "#9ea4aa", "#565b60"],
    tierGlowF: ["#c8ccd0", 0.3, "#6a7c8a", 0.2],
    groove: "#26282a",
    enamel: ["#3a4048", "#1c2026", "#0a0c0e"],
    medallionGlow: ["#8a9aa6", 0.12],
    panel: ["#14171a", "#08090a"],
    panelLine: "#a8b8c4",
    specular: "#f0f2f4",
    grain: [0.05, 0.05, 0.05],
    sky: ["#07090b", "#0e1216", "#161c22", "#1e262e", "#2e3a44"],
    aura: ["#6a7c8a", "#4a5664"],
    glow: 0.5,
    ornament: { rope: false, innerMolding: false, filigree: "none", corners: "stud", sideGems: false, bezelDiamonds: false, fineTicks: false, cracks: false },
  },
  unstable: {
    metal: metal(["#0c0807", "#2a1c18", "#5a443c", "#7a6058", "#3a2a25", "#1a1110", "#4a3832", "#65504a", "#2a1d1a", "#0a0606"]),
    metalV: ["#8a706a", "#5a443e", "#2e201c", "#4a3832", "#140c0a"],
    brass: ["#5e4842", "#463430", "#2a1e1a"],
    edge: ["#1c1210", "#060404", "#140c0a"],
    line: "#6a5048",
    accent: "#ff7a3a",
    ink: "#080404",
    hi: "#a88a80",
    label: "#c48a6a",
    statLabel: "#a8887a",
    route: "#a04a3a",
    shadeRamp: ["#120a08", "#22160f", "#3a2a24", "#56423a", "#76605a", "#96807a"],
    gemA: CINDER,
    gemB: EMBER,
    field: ["#0c0606", "#160a08", "#1e0e0a", "#140806", "#080404"],
    mottle: [[0.6, 0.15, 0.08], [0.4, 0.1, 0.15]],
    mottleOpacity: [0.35, 0.25],
    sparkle: [0.18, 0, 0],
    graticule: "#ff7a3a",
    graticuleOpacity: 0.04,
    tierGlow: ["#ff5a2a", 0.3, "#7a0a0a", 0.2],
    tierFill: ["#ffe8d8", "#ffa070", "#d84a1a", "#5a1206"],
    tierGlowF: ["#ff4a1a", 0.75, "#7a0a0a", 0.5],
    groove: "#2a0c06",
    enamel: ["#4a1a12", "#200a08", "#0a0404"],
    medallionGlow: ["#ff5a2a", 0.2],
    panel: ["#160c0a", "#080404"],
    panelLine: "#ff7a3a",
    specular: "#ffd2b8",
    grain: [0.06, 0.03, 0.02],
    sky: ["#080303", "#1a0606", "#2e0a06", "#401208", "#6a2010"],
    aura: ["#ff5a2a", "#7a0a0a"],
    glow: 0.32,
    ornament: { rope: true, innerMolding: false, filigree: "none", corners: "stud", sideGems: true, bezelDiamonds: false, fineTicks: false, cracks: true },
  },
}
