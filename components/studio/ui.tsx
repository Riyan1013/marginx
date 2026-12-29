/**
 * Small presentational primitives for the Scenario Studio (no dependencies).
 * Used only from client components.
 */

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, SVGProps } from "react"
import type { ScenarioStatus } from "@/types/studio"

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ")
}

// ---------------------------------------------------------------- icons

type IconProps = SVGProps<SVGSVGElement>

function Svg({ children, className, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cx("h-4 w-4 shrink-0", className)}
      {...props}
    >
      {children}
    </svg>
  )
}

export const Icon = {
  Check: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </Svg>
  ),
  Alert: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5h.01" />
    </Svg>
  ),
  Warning: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 4 2.8 19.5h18.4L12 4Z" />
      <path d="M12 10v4.5M12 17h.01" />
    </Svg>
  ),
  Block: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.6 5.6 12.8 12.8" />
    </Svg>
  ),
  Minus: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </Svg>
  ),
  ArrowDown: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v9M8.5 13l3.5 3.5 3.5-3.5" />
    </Svg>
  ),
  Plug: (p: IconProps) => (
    <Svg {...p}>
      <path d="M9 3v4M15 3v4M6 7h12v3a6 6 0 0 1-12 0V7ZM12 16v5" />
      <path d="m4 4 16 16" />
    </Svg>
  ),
  Refresh: (p: IconProps) => (
    <Svg {...p}>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </Svg>
  ),
  Shield: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" />
    </Svg>
  ),
  Chevron: (p: IconProps) => (
    <Svg {...p}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  ),
  Tune: (p: IconProps) => (
    <Svg {...p}>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </Svg>
  ),
  Grid: (p: IconProps) => (
    <Svg {...p}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </Svg>
  ),
  Bookmark: (p: IconProps) => (
    <Svg {...p}>
      <path d="M7 4h10v16l-5-3.5L7 20V4Z" />
    </Svg>
  ),
  Sparkle: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9L12 3.5Z" />
    </Svg>
  ),
  Chart: (p: IconProps) => (
    <Svg {...p}>
      <path d="M4 20h16" />
      <path d="M7 16v-4M12 16V7M17 16v-6" />
    </Svg>
  ),
  Trash: (p: IconProps) => (
    <Svg {...p}>
      <path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" />
    </Svg>
  ),
  Plus: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  ),
  ArrowRight: (p: IconProps) => (
    <Svg {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  ),
  Engine: (p: IconProps) => (
    <Svg {...p}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" />
    </Svg>
  ),
  Search: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.4-4.4" />
    </Svg>
  ),
  Rows: (p: IconProps) => (
    <Svg {...p}>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <path d="M4 9.5h16M4 14.5h16M10 9.5v10" />
    </Svg>
  ),
  Upload: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 16V4.5M7.5 8.5 12 4l4.5 4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </Svg>
  ),
  Download: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 4v11.5M7.5 11.5 12 16l4.5-4.5M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </Svg>
  ),
  Close: (p: IconProps) => (
    <Svg {...p}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Svg>
  ),
  /** Two opposed arrows: swap or flip. */
  Swap: (p: IconProps) => (
    <Svg {...p}>
      <path d="M7 4 4 7l3 3M4 7h13M17 14l3 3-3 3M20 17H7" />
    </Svg>
  ),
}

// ---------------------------------------------------------------- layout

export function Card({
  children,
  className,
  ...props
}: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cx("card-highlight rounded-card border border-line bg-surface p-6", className)}
      {...props}
    >
      {children}
    </section>
  )
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h3
      className={cx(
        "text-[11px] font-semibold uppercase leading-4 tracking-[0.06em] text-ink-3",
        className,
      )}
    >
      {children}
    </h3>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-input bg-raised", className)} />
}

// ---------------------------------------------------------------- controls

type ButtonVariant = "primary" | "secondary" | "ghost"

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: "bg-accent text-canvas hover:opacity-90",
  secondary: "border border-line bg-raised text-ink hover:border-line-strong",
  ghost: "text-ink-2 hover:bg-raised hover:text-ink",
}

export function Button({
  variant = "secondary",
  className,
  children,
  ...props
}: { variant?: ButtonVariant } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-input px-3 py-2 text-[13px] font-medium transition duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
        BUTTON_STYLES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

const INPUT_SHELL =
  "flex items-center rounded-input border bg-raised transition-colors duration-150 focus-within:ring-2"

interface TextInputProps {
  id: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  label?: string
  ariaLabel?: string
  prefix?: string
  suffix?: string
  error?: string
  helper?: string
  /** Shown instead of the helper text, e.g. how a typed number was read. */
  note?: ReactNode
  placeholder?: string
  numeric?: boolean
  mono?: boolean
  maxLength?: number
  compact?: boolean
  className?: string
  /** Show an accent dot (value differs from Base). */
  marked?: boolean
  /** Id of further text about this input, read after its own message. */
  describedBy?: string
}

/** A labelled input with optional prefix/suffix adornments, helper text and inline error. */
export function TextInput({
  id,
  value,
  onChange,
  onBlur,
  label,
  ariaLabel,
  prefix,
  suffix,
  error,
  helper,
  note,
  placeholder,
  numeric = false,
  mono = numeric,
  maxLength,
  compact = false,
  className,
  marked = false,
  describedBy,
}: TextInputProps) {
  const messageId = `${id}-message`
  const message = error ?? note ?? helper
  return (
    <div className={cx("flex flex-col gap-1", className)}>
      {label && (
        <label htmlFor={id} className="text-[13px] font-medium leading-[18px] text-ink-2">
          {label}
        </label>
      )}
      <div
        className={cx(
          INPUT_SHELL,
          error
            ? "border-loss focus-within:ring-loss/60"
            : "border-line focus-within:border-accent focus-within:ring-accent",
        )}
      >
        {prefix && <span className="select-none pl-3 font-mono text-sm text-ink-2">{prefix}</span>}
        <input
          id={id}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          inputMode={numeric ? "decimal" : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={maxLength}
          aria-label={label ? undefined : ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={[message && messageId, describedBy].filter(Boolean).join(" ") || undefined}
          className={cx(
            "w-full min-w-0 bg-transparent text-ink placeholder:text-ink-3 focus:outline-none",
            mono ? "font-mono text-sm tabular-nums" : "text-sm",
            compact ? "py-1.5" : "py-2",
            prefix ? "pl-2" : "pl-3",
            suffix || marked ? "pr-1" : "pr-3",
          )}
        />
        {marked && (
          <span
            className="mr-3 h-2 w-2 shrink-0 rounded-full bg-accent"
            title="Modified from Base"
            aria-hidden="true"
          />
        )}
        {suffix && (
          <span className="select-none pr-3 text-[11px] font-semibold tracking-[0.06em] text-ink-3">
            {suffix}
          </span>
        )}
      </div>
      {message ? (
        <span
          id={messageId}
          className={cx("text-[13px] leading-[18px]", error ? "text-loss" : "text-ink-3")}
        >
          {message}
        </span>
      ) : (
        !compact && <span className="min-h-[18px]" aria-hidden="true" />
      )}
    </div>
  )
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1"
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cx(
              "rounded-full px-4 py-1 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              active ? "border border-line-strong bg-raised text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** A figure that fades in briefly when it changes. The new value is there at once: never an in-between number. */
export function FadeOnChange({ children }: { children: string }) {
  return (
    <span key={children} className="transition-opacity duration-200 ease-out starting:opacity-20 motion-reduce:transition-none">
      {children}
    </span>
  )
}

// ---------------------------------------------------------------- status

const STATUS_STYLE: Record<
  ScenarioStatus,
  { label: string; className: string; icon: (p: IconProps) => ReactNode }
> = {
  PROFITABLE: {
    label: "Profitable",
    className: "border-profit/30 bg-profit-tint text-profit",
    icon: Icon.Check,
  },
  BREAK_EVEN: {
    label: "Break-even",
    className: "border-line-strong bg-raised text-ink-2",
    icon: Icon.Minus,
  },
  LOSS: { label: "Loss", className: "border-loss/30 bg-loss-tint text-loss", icon: Icon.ArrowDown },
}

/** Status pill: always icon plus text, never colour alone. */
export function StatusPill({ status }: { status: ScenarioStatus }) {
  const style = STATUS_STYLE[status]
  const StatusIcon = style.icon
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.04em]",
        style.className,
      )}
    >
      <StatusIcon className="h-3.5 w-3.5" />
      {style.label}
    </span>
  )
}

/** Text colour for a figure that carries a status. */
export const STATUS_TEXT: Record<ScenarioStatus, string> = {
  PROFITABLE: "text-profit",
  BREAK_EVEN: "text-ink-2",
  LOSS: "text-loss",
}

export const STATUS_FILL: Record<ScenarioStatus, string> = {
  PROFITABLE: "bg-profit",
  BREAK_EVEN: "bg-ink-3",
  LOSS: "bg-loss",
}
