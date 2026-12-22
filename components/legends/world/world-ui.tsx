"use client"

/** Small shared pieces for the Market Legends pages. */

import { type ReactNode, useEffect, useId, useRef } from "react"
import { BackArt, CardDefs } from "../card-art"
import { TIER_THEMES } from "../tier-themes"
import type { LegendTier } from "@/lib/legends/types"

export const TIER_ORDER: readonly LegendTier[] = ["legendary", "epic", "rare", "uncommon", "common", "unstable"]

export const TIER_LABEL: Record<LegendTier, string> = {
  legendary: "Legendary",
  epic: "Epic",
  rare: "Rare",
  uncommon: "Uncommon",
  common: "Common",
  unstable: "Unstable",
}

/** One swatch colour per tier, taken from its frame's gem. */
export function tierColor(tier: LegendTier): string {
  return TIER_THEMES[tier].gemA.light
}

export function TierDot({ tier }: { tier: LegendTier }) {
  const color = tierColor(tier)
  return <i className="lgw-tier-dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }} aria-hidden="true" />
}

export function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date)
}

/** The card back, used for empty and loading states. */
export function CardBack({ width = 280, loading = false, className = "" }: { width?: number | string; loading?: boolean; className?: string }) {
  const p = `lb${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  return (
    <div
      className={`lgw-back${loading ? " is-loading" : ""} ${className}`}
      style={{ ["--w" as string]: typeof width === "number" ? `${width}px` : width }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 500 700">
        <CardDefs p={p} t={TIER_THEMES.legendary} />
        <BackArt p={p} t={TIER_THEMES.legendary} />
      </svg>
    </div>
  )
}

export function Notice({
  tone = "neutral",
  title,
  children,
  action,
  icon,
}: {
  tone?: "neutral" | "error" | "info"
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className={`lgw-notice${tone === "error" ? " is-error" : tone === "info" ? " is-info" : ""}`} role={tone === "error" ? "alert" : "status"}>
      {icon}
      <div className="min-w-0 flex-1">
        {title && <strong>{title}</strong>}
        {children}
      </div>
      {action && <div className="flex-none self-center">{action}</div>}
    </div>
  )
}

export function Spinner() {
  return <span className="lgw-spinner" aria-hidden="true" />
}

/** Confirmation dialog on the native <dialog>: focus is kept inside and Escape cancels. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="lgw-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
      onClick={(event) => {
        if (event.target === ref.current && !busy) onCancel() // click on the backdrop
      }}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="lg-serif text-lg font-semibold text-[#f6ecd2]">
          {title}
        </h2>
        <div className="text-[14px] leading-6 text-[#cfc6b0]">{children}</div>
        <div className="mt-2 flex flex-wrap justify-end gap-3">
          <button type="button" className="lgw-btn is-quiet" onClick={onCancel} disabled={busy} autoFocus>
            Keep it
          </button>
          <button type="button" className="lgw-btn is-danger" onClick={onConfirm} disabled={busy}>
            {busy && <Spinner />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}

export function TrashIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  )
}

export function SparkIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5" />
    </svg>
  )
}

export function ChevronIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}
