import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { LegendsWorld } from "@/components/legends/world/legends-world"
import { LEGENDS_ENABLED } from "@/lib/legends/config"

export const metadata: Metadata = {
  title: { default: "Market Legends", template: "%s · Market Legends" },
  robots: { index: false },
}

/** The Market Legends world: its own frame (the app sidebar is hidden here). */
export default function LegendsLayout({ children }: LayoutProps<"/legends">) {
  if (!LEGENDS_ENABLED) notFound()
  return <LegendsWorld>{children}</LegendsWorld>
}
