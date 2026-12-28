import { useState } from "react"
import { Button, Icon, cx } from "@/components/studio/ui"
import { type Column, shortLabel, usableColumns } from "@/lib/bulk/columns"
import { SEPARATOR_NAMES } from "@/lib/bulk/csv"
import type { OpenedFile, Product, ReadFile } from "@/lib/bulk/read"
import { shownValue } from "@/lib/bulk/results"
import { type FullForm, type NumericKey, isPercent } from "@/lib/costmodel/form"
import type { NumberStyle } from "@/lib/studio/number-input"
import { Message } from "./parts"

/** The upload area: a real file input, so the keyboard and screen readers work, that also takes a dropped file. */
export function FilePicker({ name, onFile }: { name: string | null; onFile: (file: File) => void }) {
  const [over, setOver] = useState(false)
  return (
    <label
      onDragOver={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        const file = event.dataTransfer.files[0]
        if (file) onFile(file)
      }}
      className={cx(
        "flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-input border border-dashed px-4 py-5 transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-accent",
        over ? "border-accent bg-accent-tint" : "border-line-strong bg-raised hover:border-ink-3",
      )}
    >
      <Icon.Upload className="h-5 w-5 text-accent" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-sm font-medium">{name ? `Replace ${name}` : "Choose a CSV file, or drop it here"}</span>
        <span className="text-[13px] text-ink-2">Up to 500 products and 2 MB. Commas, semicolons or tabs.</span>
      </span>
      <input
        id="bulk-file"
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = "" // the same file can be chosen again after an edit
          if (file) onFile(file)
        }}
      />
    </label>
  )
}

const FORMATS: readonly { value: NumberStyle; label: string }[] = [
  { value: "dot", label: "1,234.56" },
  { value: "comma", label: "1.234,56" },
]

/** Real radio buttons: this can be a question with no answer yet. */
function FormatChoice({ style, onStyle }: { style: NumberStyle | null; onStyle: (style: NumberStyle) => void }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <legend className="float-left text-ink-2">Number format in this file</legend>
      <span className="flex gap-x-4">
        {FORMATS.map(({ value, label }) => (
          <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-[4px] py-1 font-mono has-focus-visible:ring-2 has-focus-visible:ring-accent">
            <input
              type="radio"
              name="bulk-number-format"
              checked={style === value}
              onChange={() => onStyle(value)}
              className="h-4 w-4 accent-accent focus:outline-none"
            />
            {label}
          </label>
        ))}
      </span>
    </fieldset>
  )
}

/** Why the number format has to be chosen, with the cells that show it. */
function FormatQuestion({ file }: { file: OpenedFile }) {
  const { dot, comma, likelyDot, likelyComma } = file.evidence
  const clear = dot.count > 0 ? dot : comma
  // The cell that speaks against the clear ones, or the first unclear one.
  const unclear = dot.count > 0 || likelyDot.count === 0 ? likelyComma : likelyDot
  const cells = (count: number) => `${count} ${count === 1 ? "cell" : "cells"}`
  return (
    <Message tone="check" title="Which number format does this file use?">
      {dot.count > 0 && comma.count > 0 ? (
        <p>
          It mixes two. {cells(dot.count)} can only be 1,234.56 (&quot;{dot.example}&quot; in row {dot.row}), and {cells(comma.count)} can only be 1.234,56 (&quot;
          {comma.example}&quot; in row {comma.row}). Rows in the format you do not choose will be shown as errors.
        </p>
      ) : clear.count > 0 ? (
        <p>
          &quot;{clear.example}&quot; in row {clear.row} can only be {clear === dot ? "1,234.56" : "1.234,56"}. But then &quot;{unclear.example}&quot; in row {unclear.row} would be{" "}
          {clear === dot ? unclear.asDot : unclear.asComma}, not {clear === dot ? unclear.asComma : unclear.asDot}. Choose the format above. Rows in the other format will be shown as errors.
        </p>
      ) : (
        <p>
          &quot;{unclear.example}&quot; in row {unclear.row} could be {unclear.asDot} or {unclear.asComma}, and nothing else in the file settles it. Choose the format above.
        </p>
      )}
    </Message>
  )
}

function ColumnHead({ column, form }: { column: Column; form: FullForm }) {
  return (
    <th scope="col" className={cx("min-w-28 max-w-56 px-3 py-2 text-left align-top font-normal", !column.key && "opacity-70")}>
      <span className="block break-words text-[13px] font-medium text-ink">{column.header || "(no name)"}</span>
      {column.key ? (
        <span className={cx("block text-[12px] leading-[17px]", column.assumed ? "text-warn" : "text-ink-2")}>
          {[column.header === shortLabel(column.key, form) ? "" : shortLabel(column.key, form), column.as ?? ""].filter(Boolean).join(", ")}
          {column.assumed ? " (assumed)" : ""}
        </span>
      ) : (
        <span className="block text-[12px] leading-[17px] text-warn">Not used. {column.reason}.</span>
      )}
    </th>
  )
}

function PreviewCell({ column, product, raw, numberStyle, shared }: { column: Column; product: Product; raw: string; numberStyle: NumberStyle; shared: boolean }) {
  const key = column.key
  if (!key) return <td className="max-w-56 truncate px-3 py-2 text-[13px] text-ink-3">{raw}</td>
  if (key === "sku" || key === "name") return <td className="max-w-56 truncate px-3 py-2 text-[13px]">{product[key]}</td>
  const read = shownValue(product.own[key], key, numberStyle)
  const unread = read === "" && raw.trim() !== ""
  return (
    <td className={cx("whitespace-nowrap px-3 py-2 font-mono text-[13px] tabular-nums", unread ? "text-loss" : read === "" && "font-sans text-ink-3")}>
      {read || (unread ? raw : shared ? "Shared value" : "Blank")}
    </td>
  )
}

const PROBLEMS_SHOWN = 5

/** Rows with a problem of their own. A blank shared value is one message for all rows, not a problem of each. */
const withOwnProblem = (products: Product[]) => products.filter((product) => product.errors.length > product.missing.length)

/** Rows that will not be calculated, each with its number and the reason. */
function RowProblems({ products }: { products: Product[] }) {
  const [all, setAll] = useState(false)
  const bad = withOwnProblem(products)
  if (bad.length === 0) return null
  const shown = all ? bad : bad.slice(0, PROBLEMS_SHOWN)
  return (
    <Message quiet tone="check" title={`${bad.length} ${bad.length === 1 ? "row has" : "rows have"} a problem and will be listed as ${bad.length === 1 ? "an error" : "errors"}`}>
      <ul id="bulk-row-problems" className={cx("flex flex-col gap-1", all && "max-h-72 overflow-y-auto")} tabIndex={all ? 0 : undefined}>
        {shown.map((product) => (
          <li key={product.row}>
            <span className="font-medium">
              Row {product.row}
              {product.sku && ` (${product.sku})`}:
            </span>{" "}
            <span className="text-ink-2">{product.errors.join(" ")}</span>
          </li>
        ))}
      </ul>
      {bad.length > PROBLEMS_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls="bulk-row-problems"
          onClick={() => setAll(!all)}
          className="self-start rounded-[4px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {all ? "Show fewer" : `Show all ${bad.length}`}
        </button>
      )}
    </Message>
  )
}

/** How the file was read: separator, number format, columns and the first five rows, before anything is calculated. */
export function FileReading({
  name,
  file,
  read,
  style,
  form,
  numberStyle,
  missingShared,
  onStyle,
}: {
  name: string
  file: OpenedFile
  read: ReadFile | null
  /** The number format in use; null while the user has to choose. */
  style: NumberStyle | null
  form: FullForm
  numberStyle: NumberStyle
  /** Shared values that are blank, and the rows that need them. */
  missingShared: { keys: NumericKey[]; rows: number }
  onStyle: (style: NumberStyle) => void
}) {
  const count = file.rows.length
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" className="sr-only">
        {name} was read. {count} {count === 1 ? "product" : "products"}.
        {read && withOwnProblem(read.products).length > 0 && ` ${withOwnProblem(read.products).length} with a problem.`}
      </p>
      {file.separator && (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-[13px]">
          <span>
            <span className="text-ink-2">Products </span>
            <span className="font-medium">{count.toLocaleString("en-US")}</span>
          </span>
          <span>
            <span className="text-ink-2">Separator </span>
            <span className="font-medium">{SEPARATOR_NAMES[file.separator]}</span>
          </span>
          <FormatChoice style={style} onStyle={onStyle} />
        </div>
      )}
      {file.problems.length > 0 && (
        <Message tone="stop" title="This file cannot be calculated yet">
          {file.problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </Message>
      )}
      {style === null && count > 0 && <FormatQuestion file={file} />}

      {read && read.products.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <h3 id="bulk-preview-heading" className="text-[13px] font-medium">
            {count > 5 ? "The first five rows, as they were read" : "Your rows, as they were read"}
          </h3>
          <div role="region" aria-labelledby="bulk-preview-heading" tabIndex={0} className="overflow-x-auto rounded-input border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <table className="w-full border-collapse">
              <thead className="border-b border-line bg-raised">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left align-top text-[13px] font-medium text-ink-2">
                    Row
                  </th>
                  {file.columns.map((column) => (
                    <ColumnHead key={column.index} column={column} form={form} />
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {read.products.slice(0, 5).map((product, index) => (
                  <tr key={product.row}>
                    <th scope="row" className="px-3 py-2 text-left font-mono text-[13px] font-normal text-ink-2">
                      {product.row}
                    </th>
                    {file.columns.map((column) => (
                      <PreviewCell
                        key={column.index}
                        column={column}
                        product={product}
                        raw={file.rows[index].cells[column.index] ?? ""}
                        numberStyle={numberStyle}
                        shared={column.key !== null && column.key !== "sku" && column.key !== "name" && product.form.text[column.key].trim() !== ""}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {missingShared.rows > 0 && (
        <Message tone="check" title="A shared value is needed">
          <p>
            {missingShared.rows === count ? "Your file does" : `${missingShared.rows} ${missingShared.rows === 1 ? "row does" : "rows do"}`} not give a value for{" "}
            {missingShared.keys.map((key) => shortLabel(key, form)).join(", ")}. Set {missingShared.keys.length === 1 ? "it" : "them"} in step 2.
            {missingShared.keys.some(isPercent) && " Type 0 if there is none."}
          </p>
        </Message>
      )}
      {read && read.warnings.length > 0 && (
        <Message tone="check" title="Worth checking">
          {read.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </Message>
      )}
      {read && file.problems.length === 0 && <RowProblems products={read.products} />}
    </div>
  )
}

/** The template covers the usual columns. This lists all of them, one click away. */
export function ColumnList({ form }: { form: FullForm }) {
  const { needed, overrides, optional } = usableColumns(form)
  const groups = [
    ["Needed", needed],
    ["Instead of a shared value", overrides],
    ["Optional", optional],
  ] as const
  return (
    <details className="text-[13px] leading-[19px]">
      <summary className="w-fit cursor-pointer rounded-[4px] font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        Column names you can use
      </summary>
      <dl className="mt-3 flex max-w-[78ch] flex-col gap-3">
        {groups.map(([title, names]) => (
          <div key={title}>
            <dt className="font-medium">{title}</dt>
            <dd className="text-ink-2">{names.join(", ")}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

export function TemplateButton({ onClick }: { onClick: () => void }) {
  return (
    <Button onClick={onClick} className="self-start">
      <Icon.Download />
      Download the template
    </Button>
  )
}
