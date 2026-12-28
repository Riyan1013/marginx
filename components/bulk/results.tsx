import { type ReactNode, useMemo, useRef, useState } from "react"
import { Button, Icon, cx } from "@/components/studio/ui"
import {
  type Group,
  GROUP_LABELS,
  GROUP_MEANINGS,
  type ResultRow,
  type Sort,
  type SortKey,
  countGroups,
  filterRows,
  riskTestText,
  sortRows,
  summaryText,
} from "@/lib/bulk/results"
import { sellingCurrency } from "@/lib/costmodel/form"
import type { SellingMethod } from "@/lib/costmodel/types"
import { formatMoney } from "@/lib/studio/format"
import { GROUP_STYLE, GroupPill, Message } from "./parts"
import { ProductDialog } from "./product-dialog"

const GROUPS: readonly Group[] = ["loses_money", "at_risk", "healthy", "error"]
const PAGE = 50
const WORST: Sort = { key: "worst", descending: false }

/** What the three labels mean for this way of selling. */
export function RiskExplained({ method }: { method: SellingMethod }) {
  const terms = ["loses_money", "at_risk", "healthy"] as const
  return (
    <div className="flex flex-col gap-2 text-[13px] leading-[19px] text-ink-2">
      <p className="max-w-[78ch]">{riskTestText(method)}</p>
      <ul className="flex flex-col gap-1">
        {terms.map((group) => {
          const { Icon: Mark, text } = GROUP_STYLE[group]
          return (
            <li key={group} className="flex items-start gap-2">
              <Mark className={cx("mt-0.5 h-4 w-4", text)} />
              <span>
                <span className="font-medium text-ink">{GROUP_LABELS[group]}:</span> {GROUP_MEANINGS[group]}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The whole file at a glance. Each part of the bar is also a filter below it. */
function Summary({ rows, group, onGroup }: { rows: ResultRow[]; group: Group | "all"; onGroup: (group: Group | "all") => void }) {
  const counts = countGroups(rows)
  const chip = (value: Group | "all", content: ReactNode, count: number) => (
    <button
      key={value}
      type="button"
      aria-pressed={group === value}
      onClick={() => onGroup(value)}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        group === value ? "border-accent bg-accent-tint text-ink" : "border-line bg-raised text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {content}
      <span className="font-mono tabular-nums">{count}</span>
    </button>
  )
  return (
    <div className="flex flex-col gap-4">
      <p role="status" data-summary className="text-lg font-semibold leading-snug tracking-[-0.015em] sm:text-xl">
        {summaryText(rows)}
      </p>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-[4px]" aria-hidden="true">
        {GROUPS.filter((value) => counts[value] > 0).map((value) => (
          <span key={value} className={cx("min-w-1", GROUP_STYLE[value].fill)} style={{ flexGrow: counts[value], flexBasis: 0 }} />
        ))}
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {chip("all", "All", rows.length)}
        {GROUPS.map((value) => {
          const { Icon: Mark, text } = GROUP_STYLE[value]
          return chip(value, <><Mark className={cx("h-3.5 w-3.5", text)} />{value === "error" ? "Errors" : GROUP_LABELS[value]}</>, counts[value])
        })}
      </div>
    </div>
  )
}

function SortHead({ label, sortKey, sort, onSort, className }: { label: string; sortKey: SortKey; sort: Sort; onSort: (sort: Sort) => void; className?: string }) {
  const active = sort.key === sortKey
  return (
    <th scope="col" aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined} className={cx("px-3 py-2 align-bottom", className)}>
      <button
        type="button"
        onClick={() => onSort({ key: sortKey, descending: active ? !sort.descending : false })}
        className={cx(
          "inline-flex items-center gap-1 rounded-[4px] text-[13px] font-medium hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          active ? "text-ink" : "text-ink-2",
        )}
      >
        {label}
        <Icon.Chevron className={cx("h-3.5 w-3.5", active ? sort.descending ? undefined : "rotate-180" : "opacity-0")} />
      </button>
    </th>
  )
}

const FIGURE = "px-3 py-3 text-right align-top font-mono text-sm tabular-nums whitespace-nowrap"

function ProductRow({ row, currency, onOpen }: { row: ResultRow; currency: string; onOpen: () => void }) {
  const { product, group, errors, result, riskTest } = row
  const money = (value: string) => formatMoney(Number(value), currency)
  const title = product.sku || product.name || `Row ${product.row}`
  const heading = (
    <>
      <span className="block break-words text-sm font-medium">{title}</span>
      {product.sku && product.name && <span className="block break-words text-[13px] font-normal text-ink-2">{product.name}</span>}
    </>
  )
  const rowNumber = <td className="hidden px-3 py-3 align-top font-mono text-[13px] text-ink-2 md:table-cell">{product.row}</td>

  if (!result || !riskTest) {
    return (
      <tr data-row={product.row}>
        {rowNumber}
        <th scope="row" className="max-w-64 px-3 py-3 text-left align-top">
          {heading}
          <span className="mt-1.5 block sm:hidden"><GroupPill group={group} /></span>
        </th>
        <td className="hidden px-3 py-3 align-top sm:table-cell"><GroupPill group={group} /></td>
        <td colSpan={4} className="px-3 py-3 text-left align-top text-[13px] leading-[19px] text-ink-2">
          <span className="md:hidden">Row {product.row}. </span>
          {errors.join(" ")}
        </td>
      </tr>
    )
  }
  return (
    <tr data-row={product.row} onClick={onOpen} className="cursor-pointer hover:bg-raised">
      {rowNumber}
      <th scope="row" className="max-w-64 px-3 py-3 text-left align-top">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
          className="w-full rounded-[4px] text-left hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {heading}
          <span className="sr-only">, open the cost breakdown</span>
        </button>
        <span className="mt-1.5 block sm:hidden"><GroupPill group={group} /></span>
        {product.notes.length > 0 && <span className="mt-1 block text-[12px] font-normal leading-[17px] text-warn">{product.notes.join(" ")}</span>}
      </th>
      <td className="hidden px-3 py-3 align-top sm:table-cell"><GroupPill group={group} /></td>
      <td className={cx(FIGURE, result.status === "LOSS" ? "text-loss" : "text-ink")}>
        {money(result.profit)}
        {result.statusNote && <span className="block whitespace-normal font-sans text-[12px] text-ink-2">{result.statusNote}</span>}
        <span className="mt-1 block font-sans text-[12px] text-ink-2 sm:hidden">
          In the test <span className={cx("block font-mono", riskTest.status === "LOSS" && "text-loss")}>{money(riskTest.profit)}</span>
        </span>
      </td>
      <td className={cx(FIGURE, "hidden sm:table-cell", riskTest.status === "LOSS" ? "text-loss" : "text-ink")}>{money(riskTest.profit)}</td>
      <td className={cx(FIGURE, "hidden text-ink-2 md:table-cell")}>{result.marginPercent}%</td>
      <td className={cx(FIGURE, "hidden text-ink-2 lg:table-cell")}>{result.breakEvenPrice === null ? "None" : money(result.breakEvenPrice)}</td>
    </tr>
  )
}

/** Summary first, then the table: worst first, with search, filters and sorting. */
export function BulkResults({ rows, method, stale, onExcel, onCsv }: { rows: ResultRow[]; method: SellingMethod; stale: boolean; onExcel: () => Promise<void>; onCsv: () => void }) {
  const [group, setGroup] = useState<Group | "all">("all")
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<Sort>(WORST)
  const [page, setPage] = useState(0)
  const [openRow, setOpenRow] = useState<number | null>(null)
  const open = openRow === null ? undefined : rows.find((row) => row.product.row === openRow)
  const table = useRef<HTMLDivElement>(null)
  /** Another page starts at its top, for the eye and for the keyboard. */
  const turnTo = (next: number) => {
    setPage(next)
    table.current?.focus({ preventScroll: true })
    table.current?.scrollIntoView({ block: "start" })
  }
  const currency = sellingCurrency(method)
  const [creating, setCreating] = useState(false)
  /** The results whose Excel file could not be made. New results start clean. */
  const [failed, setFailed] = useState<ResultRow[] | null>(null)
  const exportExcel = () => {
    if (creating) return
    setCreating(true)
    onExcel()
      .then(
        () => setFailed(null),
        () => setFailed(rows),
      )
      .finally(() => setCreating(false))
  }

  const found = useMemo(() => sortRows(filterRows(rows, group, search), sort), [rows, group, search, sort])
  const pages = Math.max(1, Math.ceil(found.length / PAGE))
  const current = Math.min(page, pages - 1)
  const shown = found.slice(current * PAGE, (current + 1) * PAGE)
  const head = (label: string, sortKey: SortKey, className?: string) => (
    <SortHead
      label={label}
      sortKey={sortKey}
      sort={sort}
      className={className}
      onSort={(next) => {
        setSort(next)
        setPage(0)
      }}
    />
  )

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className={cx("flex min-w-0 flex-col gap-5 transition-opacity duration-200", stale && "opacity-60")}>
        <Summary
          rows={rows}
          group={group}
          onGroup={(next) => {
            setGroup(next)
            setPage(0)
          }}
        />
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
            <label htmlFor="bulk-search" className="text-[13px] font-medium text-ink-2">
              Search by SKU or product name
            </label>
            <span className="flex max-w-sm items-center gap-2 rounded-input border border-line bg-raised px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent">
              <Icon.Search className="text-ink-3" />
              <input
                id="bulk-search"
                type="search"
                value={search}
                autoComplete="off"
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(0)
                }}
                className="w-full min-w-0 bg-transparent py-2 text-sm focus:outline-none"
              />
            </span>
          </div>
          {sort.key !== "worst" && <Button onClick={() => setSort(WORST)}>Sort worst first</Button>}
          <div role="group" aria-label="Export all results" className="flex flex-wrap gap-2">
            <Button onClick={exportExcel} disabled={stale}>
              <Icon.Download />
              {creating ? "Creating the file…" : "Export to Excel"}
            </Button>
            <Button onClick={onCsv} disabled={stale}>
              <Icon.Download />
              Export to CSV
            </Button>
          </div>
        </div>
        <p className="text-[12px] leading-[18px] text-ink-2">Both exports include every product, not only the ones shown.</p>
        {failed === rows && !stale && !creating && (
          <Message tone="stop" title="The Excel file could not be created">
            <p>Try again. If it fails again, use Export to CSV, which has the same results.</p>
          </Message>
        )}

        {found.length === 0 ? (
          <p role="status" className="rounded-input border border-line bg-raised px-4 py-6 text-center text-[13px] text-ink-2">
            No products match. Clear the search or choose All.
          </p>
        ) : (
          <div ref={table} tabIndex={-1} role="group" aria-label="Results table" className="-mx-1 scroll-mt-4 overflow-x-auto px-1 focus:outline-none">
            <table className="w-full border-collapse">
              <caption className="sr-only">Results per unit, in {currency}. Choose a product to see its cost breakdown.</caption>
              <thead className="border-b border-line text-left">
                <tr>
                  {head("Row", "row", "hidden md:table-cell")}
                  {head("Product", "sku")}
                  <th scope="col" className="hidden px-3 py-2 align-bottom text-[13px] font-medium text-ink-2 sm:table-cell">
                    Result
                  </th>
                  {head("Profit now", "profit", "text-right")}
                  {head("In the risk test", "tested", "hidden text-right sm:table-cell")}
                  {head("Margin", "margin", "hidden text-right md:table-cell")}
                  {head("Break-even price", "breakEven", "hidden text-right lg:table-cell")}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((row) => (
                  <ProductRow key={row.product.row} row={row} currency={currency} onOpen={() => setOpenRow(row.product.row)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {found.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-2">
            <p role="status">
              {current * PAGE + 1} to {current * PAGE + shown.length} of {found.length}
              {sort.key === "worst" && found.length > 1 && ", worst first"}
            </p>
            {pages > 1 && (
              <div className="flex gap-2">
                <Button onClick={() => turnTo(current - 1)} disabled={current === 0}>
                  Previous
                </Button>
                <Button onClick={() => turnTo(current + 1)} disabled={current === pages - 1}>
                  Next
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      {open && <ProductDialog key={`${open.product.row} ${JSON.stringify(open.product.request)}`} row={open} method={method} stale={stale} onClose={() => setOpenRow(null)} />}
    </div>
  )
}
