import { Cinzel } from "next/font/google"

/**
 * Display serif for Market Legends: product names, tier names and headings
 * only. Every number stays in Geist. Self-hosted by next/font at build time.
 */
export const cinzel = Cinzel({
  subsets: ["latin"],
  variable: "--font-cinzel",
  display: "swap",
})
