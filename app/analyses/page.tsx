import type { Metadata } from "next"
import SavedAnalyses from "@/components/analyses/saved-analyses"

export const metadata: Metadata = {
  title: "Saved analyses",
}

export default function AnalysesPage() {
  return <SavedAnalyses />
}
