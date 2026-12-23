import { cx } from "@/components/studio/ui"

/** One choice out of a few, as cards. Native radio buttons, so arrow keys and screen readers work. */
export function ChoiceCards<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  columns,
  hideLegend = false,
}: {
  legend: string
  name: string
  options: readonly { value: T; label: string; detail: string }[]
  value: T | null
  onChange: (value: T) => void
  /** Tailwind grid columns, e.g. "sm:grid-cols-2". */
  columns?: string
  hideLegend?: boolean
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={hideLegend ? "sr-only" : "mb-3 text-base font-semibold tracking-[-0.01em]"}>{legend}</legend>
      <div className={cx("grid grid-cols-1 gap-3", columns)}>
        {options.map((option) => {
          const active = option.value === value
          return (
            <label
              key={option.value}
              className={cx(
                "flex cursor-pointer items-start gap-3 rounded-input border px-4 py-3 transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-accent",
                active ? "border-accent bg-accent-tint" : "border-line bg-raised hover:border-line-strong",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={active}
                onChange={() => onChange(option.value)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-accent focus:outline-none"
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium text-ink">{option.label}</span>
                <span className="text-[13px] leading-[18px] text-ink-2">{option.detail}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
