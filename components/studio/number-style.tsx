import { type FieldNote, type NumberStyle, noteText } from "@/lib/studio/number-input"
import { SegmentedControl, cx } from "./ui"

const STYLE_OPTIONS: readonly { value: NumberStyle; label: string }[] = [
  { value: "dot", label: "1,234.56" },
  { value: "comma", label: "1.234,56" },
]

/** Chooses how numbers are written: decimal point or decimal comma. */
export function NumberStyleControl({ style, onChange }: { style: NumberStyle; onChange: (style: NumberStyle) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] font-medium leading-[18px] text-ink-2">Number format</span>
      <SegmentedControl label="Number format" options={STYLE_OPTIONS} value={style} onChange={onChange} />
    </div>
  )
}

/** How a typed number was read, with a one-click style switch for ambiguous entries. */
export function FieldNoteText({
  note,
  onStyle,
  className,
  buttonClassName,
}: {
  note: FieldNote
  onStyle: (style: NumberStyle) => void
  className?: string
  buttonClassName?: string
}) {
  const { text, action } = noteText(note)
  return (
    <span className={cx(note.kind === "otherStyle" ? undefined : "text-warn", className)}>
      {text}
      {action && (
        <>
          {" "}
          <button
            type="button"
            onClick={() => onStyle(action.style)}
            className={buttonClassName ?? "font-medium text-accent underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"}
          >
            {action.label}
          </button>
        </>
      )}
    </span>
  )
}
