import Link from "next/link"
import { Button, Icon, cx } from "./ui"

interface SaveState {
  label: string
  /** The form matches what was last saved. */
  saved: boolean
  disabled: boolean
  /** The last save attempt could not write to browser storage. */
  failed: boolean
  onSave: () => void
}

interface TopBarProps {
  productName: string
  isDemo: boolean
  onLoadDemo: () => void
  onReset: () => void
  save: SaveState
}

export function TopBar({ productName, isDemo, onLoadDemo, onReset, save }: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 flex min-h-16 w-full flex-wrap items-center justify-between gap-4 border-b border-line bg-surface/95 px-6 py-3 backdrop-blur">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
        <Link href="/" className="text-ink-3 hover:text-ink-2">
          MarginX
        </Link>
        <span className="text-ink-3">/</span>
        <span className="text-ink-2">Scenario Studio</span>
        {productName && (
          <>
            <span className="text-ink-3">/</span>
            <span className="truncate font-medium text-ink">{productName}</span>
          </>
        )}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        {isDemo && (
          <span className="rounded-full border border-line bg-raised px-3 py-1 text-[11px] font-semibold tracking-[0.06em] text-ink-2">
            Demo data
          </span>
        )}
        {save.failed && (
          <span role="alert" className="text-[12px] text-loss">
            Could not save in this browser
          </span>
        )}
        <Button onClick={onLoadDemo}>Load demo</Button>
        <Button onClick={onReset}>Reset</Button>
        <Button
          variant={save.saved ? "secondary" : "primary"}
          onClick={save.onSave}
          disabled={save.disabled}
          title={save.saved ? "Saved on this device" : "Save the inputs on this device"}
        >
          {save.saved ? <Icon.Check className="text-profit" /> : <Icon.Bookmark />}
          <span className={cx(save.saved && "text-ink-2")}>{save.label}</span>
        </Button>
      </div>
    </header>
  )
}
