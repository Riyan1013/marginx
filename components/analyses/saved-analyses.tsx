"use client"

import Link from "next/link"
import { PageHeader } from "@/components/shell/app-shell"
import { Card, Icon, Skeleton } from "@/components/studio/ui"
import { deleteAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import { AnalysisList, savedCaption } from "./analysis-list"

export function NewAnalysisLink({ primary = true }: { primary?: boolean }) {
  return (
    <Link
      href="/studio?new=1"
      className={
        primary
          ? "inline-flex items-center gap-2 rounded-input bg-accent px-3 py-2 text-[13px] font-medium text-canvas hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          : "inline-flex items-center gap-2 rounded-input border border-line bg-raised px-3 py-2 text-[13px] font-medium hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      }
    >
      <Icon.Plus /> New analysis
    </Link>
  )
}

export default function SavedAnalyses() {
  const hydrated = useHydrated()
  const analyses = useSavedAnalyses()

  return (
    <main className="mx-auto flex w-full max-w-screen-xl flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Saved analyses"
        description="Saved in this browser. Only the inputs are stored: opening or listing an analysis recalculates it with the engine."
        actions={<NewAnalysisLink />}
      />
      <Card>
        {!hydrated ? (
          <div className="flex flex-col gap-4" aria-hidden="true">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : analyses.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Icon.Bookmark className="h-8 w-8 text-ink-3" />
            <p className="text-sm font-semibold">No saved analyses yet</p>
            <p className="max-w-md text-[13px] text-ink-2">
              Open the Scenario Studio, enter a product (or load the demo) and click Save analysis.
            </p>
            <Link href="/studio" className="text-[13px] font-medium text-accent hover:underline">
              Open Scenario Studio
            </Link>
          </div>
        ) : (
          <AnalysisList
            items={analyses.map((analysis) => ({
              key: analysis.id,
              name: analysis.name,
              form: analysis.form,
              href: `/studio?analysis=${encodeURIComponent(analysis.id)}`,
              caption: savedCaption(analysis.savedAt),
              onDelete: () => deleteAnalysis(analysis.id),
            }))}
          />
        )}
      </Card>
    </main>
  )
}
