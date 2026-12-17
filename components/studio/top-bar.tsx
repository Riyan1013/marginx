import { Button, cx } from "./ui"

export type EngineState = "unknown" | "connected" | "unreachable"

const ENGINE_LABEL: Record<EngineState, { text: string; dot: string }> = {
  unknown: { text: "Connecting to engine", dot: "bg-ink-3" },
  connected: { text: "Engine connected", dot: "bg-profit" },
  unreachable: { text: "Engine unreachable", dot: "bg-loss" },
}

interface TopBarProps {
  productName: string
  isDemo: boolean
  engine: EngineState
  onLoadDemo: () => void
  onReset: () => void
}

export function TopBar({ productName, isDemo, engine, onLoadDemo, onReset }: TopBarProps) {
  const status = ENGINE_LABEL[engine]
  return (
    <header className="sticky top-0 z-20 flex min-h-16 w-full flex-wrap items-center justify-between gap-4 border-b border-line bg-surface px-6 py-3">
      <div className="flex min-w-0 items-center gap-6">
        <div className="flex items-center gap-2">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
            <rect width="24" height="24" rx="6" fill="#162136" />
            <path
              d="M7 7L17 17M17 7L12.8 11.2M7 17L11.2 12.8"
              stroke="#5B8DEF"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          <span className="text-base font-semibold tracking-[-0.01em]">MarginX</span>
        </div>
        <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 text-[13px] sm:flex">
          <span className="text-ink-3">/</span>
          <span className="text-ink-2">Scenario Studio</span>
          {productName && (
            <>
              <span className="text-ink-3">/</span>
              <span className="truncate font-medium text-ink">{productName}</span>
            </>
          )}
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isDemo && (
          <span className="rounded-full border border-line bg-raised px-3 py-1 text-[11px] font-semibold tracking-[0.06em] text-ink-2">
            Demo data
          </span>
        )}
        <Button onClick={onLoadDemo}>Load demo</Button>
        <Button onClick={onReset}>Reset</Button>
        <div
          role="status"
          className="ml-1 flex items-center gap-2 border-l border-line pl-3 text-[13px] text-ink-2"
        >
          <span className={cx("inline-block h-2 w-2 rounded-full", status.dot)} aria-hidden="true" />
          <span className="hidden md:inline">{status.text}</span>
          <span className="sr-only md:hidden">{status.text}</span>
        </div>
      </div>
    </header>
  )
}
