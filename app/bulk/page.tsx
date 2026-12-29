import type { Metadata } from "next"
import { notFound } from "next/navigation"
import BulkCheck from "@/components/bulk/bulk-check"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"

export const metadata: Metadata = {
  title: "Bulk check",
}

export default function BulkPage() {
  // It runs on the Full costs evaluator, so it follows the same switch.
  if (!COST_MODEL_ENABLED) notFound()
  return <BulkCheck />
}
