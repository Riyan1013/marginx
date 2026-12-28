import type { ReactNode } from "react"
import { Card, Icon, cx } from "@/components/studio/ui"
import type { Group } from "@/lib/bulk/results"
import { GROUP_LABELS } from "@/lib/bulk/results"

/** One step of the page. The steps are done in order, so they are numbered. */
export function StepCard({ id, step, title, intro, children }: { id: string; step: number; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Card aria-labelledby={id} className="flex min-w-0 flex-col gap-5 max-sm:p-4">
      <header className="flex flex-col gap-1">
        <h2 id={id} tabIndex={-1} className="scroll-mt-6 text-base font-semibold tracking-[-0.01em] focus:outline-none">
          {step}. {title}
        </h2>
        {intro && <p className="max-w-[72ch] text-[13px] leading-[19px] text-ink-2">{intro}</p>}
      </header>
      {children}
    </Card>
  )
}

const TONES = {
  stop: { box: "border-loss/30 bg-loss-tint", icon: "text-loss", Icon: Icon.Alert },
  check: { box: "border-line bg-raised", icon: "text-warn", Icon: Icon.Warning },
} as const

/** Something that stops the check ("stop"), or is worth a look ("check"). */
export function Message({ tone, title, quiet = false, children }: { tone: keyof typeof TONES; title?: string; /** Long content: shown, but not read out by itself. */ quiet?: boolean; children: ReactNode }) {
  const style = TONES[tone]
  return (
    <div role={quiet ? undefined : tone === "stop" ? "alert" : "status"} className={cx("flex items-start gap-3 rounded-input border px-4 py-3 text-[13px] leading-[19px] text-ink", style.box)}>
      <style.Icon className={cx("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
        {title && <p className="font-medium">{title}</p>}
        {children}
      </div>
    </div>
  )
}

/** The look of each group: always an icon and a word, never colour alone. */
export const GROUP_STYLE: Record<Group, { text: string; fill: string; pill: string; Icon: (typeof Icon)["Check"] }> = {
  loses_money: { text: "text-loss", fill: "bg-loss", pill: "border-loss/30 bg-loss-tint text-loss", Icon: Icon.ArrowDown },
  at_risk: { text: "text-warn", fill: "bg-warn", pill: "border-warn/30 bg-warn-tint text-warn", Icon: Icon.Warning },
  healthy: { text: "text-profit", fill: "bg-profit", pill: "border-profit/30 bg-profit-tint text-profit", Icon: Icon.Check },
  error: { text: "text-ink", fill: "bg-ink-3", pill: "border-line-strong bg-raised text-ink", Icon: Icon.Block },
}

export function GroupPill({ group }: { group: Group }) {
  const style = GROUP_STYLE[group]
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-medium", style.pill)}>
      <style.Icon className="h-3.5 w-3.5" />
      {GROUP_LABELS[group]}
    </span>
  )
}

export function download(name: string, content: BlobPart, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
