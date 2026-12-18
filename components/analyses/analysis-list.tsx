"use client"

/** Saved analyses with their live engine results (Base and worst case). */

import Link from "next/link"
import { useState } from "react"
import { type EngineResult, useEngineResults } from "@/lib/analyses/use-engine-results"
import type { StudioForm } from "@/lib/studio/form"
import { formatMoney, formatPercent } from "@/lib/studio/format"
import { Button, Icon, STATUS_TEXT, Skeleton, StatusPill, cx } from "@/components/studio/ui"

export interface AnalysisListItem {
  key: string
  name: string
  form: StudioForm
  href: string
  /** e.g. "Saved 18 Dec, 14:05" or "Demo". */
  caption: string
  badge?: string
  onDelete?: () => void
}

function ResultCells({ result }: { result: EngineResult }) {
  if (result.kind === "loading") {
    return (
      <div className="flex items-center gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
    )
  }
  if (result.kind === "invalid") {
    return <span className="text-[13px] text-warn">Inputs need attention: open to fix</span>
  }
  if (result.kind === "unreachable") {
    return <span className="text-[13px] text-ink-3">Engine unreachable</span>
  }
  const { base } = result.data.scenarios
  const worst = result.data.summary.worstCaseStatus
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-col">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Base profit / unit</span>
        <span className={cx("font-mono text-sm font-semibold tabular-nums", STATUS_TEXT[base.status])}>
          {formatMoney(base.netProfit, result.data.targetCurrency)}
          <span className="ml-2 font-normal text-ink-2">{formatPercent(base.profitMarginPercent)}</span>
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">Worst case</span>
        <StatusPill status={worst} />
      </div>
    </div>
  )
}

function DeleteButton({ onDelete, name }: { onDelete: () => void; name: string }) {
  const [confirming, setConfirming] = useState(false)
  if (!confirming) {
    return (
      <Button variant="ghost" onClick={() => setConfirming(true)} aria-label={`Delete ${name}`}>
        <Icon.Trash />
      </Button>
    )
  }
  return (
    <span className="flex items-center gap-1">
      <Button variant="ghost" onClick={() => setConfirming(false)}>
        Keep
      </Button>
      <Button className="border border-loss/40 bg-loss-tint text-loss hover:border-loss" onClick={onDelete}>
        Delete
      </Button>
    </span>
  )
}

export function AnalysisList({ items }: { items: readonly AnalysisListItem[] }) {
  const results = useEngineResults(items.map(({ key, form }) => ({ key, form })))
  return (
    <ul className="flex flex-col divide-y divide-line">
      {items.map((item) => (
        <li key={item.key} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0">
          <div className="flex min-w-[200px] flex-1 flex-col gap-1">
            <div className="flex items-center gap-2">
              <Link
                href={item.href}
                className="truncate text-sm font-semibold hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {item.name}
              </Link>
              {item.badge && (
                <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-2">
                  {item.badge}
                </span>
              )}
            </div>
            <span className="text-[12px] text-ink-3">
              {item.form.sourceCurrency} → {item.form.targetCurrency} · {item.caption}
            </span>
          </div>
          <div className="min-w-[220px] flex-1">
            <ResultCells result={results[item.key] ?? { kind: "loading" }} />
          </div>
          <div className="flex items-center gap-1">
            <Link
              href={item.href}
              className="inline-flex items-center gap-1 rounded-input px-3 py-2 text-[13px] font-medium text-accent hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Open <Icon.ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {item.onDelete && <DeleteButton onDelete={item.onDelete} name={item.name} />}
          </div>
        </li>
      ))}
    </ul>
  )
}

const savedFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})

export function savedCaption(savedAt: string): string {
  return `Saved ${savedFormatter.format(new Date(savedAt))}`
}
