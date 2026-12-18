import type { Metadata } from "next"
import { Suspense } from "react"
import StudioEntry, { StudioLoading } from "@/components/studio/studio-entry"

export const metadata: Metadata = {
  title: "Scenario Studio",
}

export default function StudioPage() {
  // useSearchParams (in StudioEntry) needs a Suspense boundary on a prerendered route.
  return (
    <Suspense fallback={<StudioLoading />}>
      <StudioEntry />
    </Suspense>
  )
}
