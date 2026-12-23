import { Button, Card, Icon, Skeleton } from "./ui"

/** First load: placeholders shaped like the verdict, the three cards and the two panels. */
export function ResultsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden="true">
      <Skeleton className="h-24 rounded-card" />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Card key={index} className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-1.5 w-full rounded-full" />
            <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
              {[0, 1, 2, 3].map((cell) => (
                <Skeleton key={cell} className="h-8" />
              ))}
            </div>
          </Card>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-card" />
        <Skeleton className="h-72 rounded-card" />
      </div>
    </div>
  )
}

/** Thin indeterminate line along the top edge of the window while results refresh. */
export function ProgressLine({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden" aria-hidden="true">
      <div className="progress-line h-full w-2/5 rounded-full bg-accent" />
    </div>
  )
}

/** Invalid inputs: how many fields to fix, and whether older results are still shown. */
export function InvalidBanner({
  fieldCount,
  messages,
  showingLastResults,
}: {
  fieldCount: number
  messages: string[]
  showingLastResults: boolean
}) {
  const parts: string[] = []
  if (fieldCount > 0) {
    parts.push(
      `Fix ${fieldCount} field${fieldCount === 1 ? "" : "s"} to ${showingLastResults ? "update" : "see"} results.`,
    )
  }
  parts.push(...messages)
  if (showingLastResults) parts.push("Showing last valid results.")

  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-card border border-loss/30 bg-loss-tint px-5 py-4 text-sm text-ink"
    >
      <Icon.Alert className="mt-0.5 h-5 w-5 text-loss" />
      <p>{parts.join(" ")}</p>
    </div>
  )
}

/** Small tag over dimmed results that are no longer current. */
export function LastValidBadge() {
  return (
    <span className="inline-flex items-center self-start rounded-full border border-line-strong bg-raised px-3 py-1 text-[11px] font-semibold tracking-[0.06em] text-ink-2">
      Last valid results
    </span>
  )
}

/** The backend could not be reached (network error or proxy 5xx). */
export function EngineUnreachable({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <Card className="flex flex-col items-center gap-4 py-14 text-center" role="alert">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-loss-tint text-loss">
        <Icon.Plug className="h-6 w-6" />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-[-0.015em]">Can&apos;t reach the MarginX engine</h2>
        <p className="text-sm text-ink-2">Check that the backend is running, then retry.</p>
      </div>
      <Button variant="primary" onClick={onRetry} disabled={retrying} className="px-5">
        <Icon.Refresh className={retrying ? "animate-spin" : undefined} />
        {retrying ? "Retrying…" : "Retry"}
      </Button>
      <p className="font-mono text-[12px] text-ink-3">
        Dev: run <span className="text-ink-2">python -m uvicorn main:app</span> in backend/
      </p>
    </Card>
  )
}

/** A rate limit was reached; the last results stay on screen and Studio retries by itself. */
export function RateLimitNotice({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="flex items-start gap-3 rounded-card border border-line bg-raised px-5 py-3 text-[13px] text-ink-2"
    >
      <Icon.Refresh className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
      <span className="flex-1">{message}</span>
    </p>
  )
}

/** Nothing entered yet. */
export function EmptyState({ onLoadDemo }: { onLoadDemo: () => void }) {
  return (
    <Card className="flex flex-col items-center gap-3 py-12 text-center">
      <h2 className="text-base font-semibold">Start a new analysis</h2>
      <p className="max-w-md text-sm text-ink-2">
        Enter your product&apos;s costs, selling price, fees and exchange rate in Setup to compare Best,
        Base and Worst scenarios.
      </p>
      <Button onClick={onLoadDemo}>Load the leather wallet demo</Button>
    </Card>
  )
}
