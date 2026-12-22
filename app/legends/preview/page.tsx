import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { LegendsPreview } from "@/components/legends/legends-preview"
import { LEGENDS_ENABLED } from "@/lib/legends/config"

export const metadata: Metadata = {
  title: "Market Legends preview",
  robots: { index: false },
}

/** Design preview with sample data. Development only. */
export default function LegendsPreviewPage() {
  if (!LEGENDS_ENABLED || process.env.NODE_ENV === "production") notFound()
  return <LegendsPreview />
}
