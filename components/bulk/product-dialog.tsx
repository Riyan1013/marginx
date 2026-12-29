import { useEffect, useRef, useState } from "react"
import { Assumptions, CostLines, Headline, NotYourCost, ProfitSteps } from "@/components/costmodel/full-costs-results"
import { Button, Icon, Skeleton, cx } from "@/components/studio/ui"
import type { ResultRow } from "@/lib/bulk/results"
import { type FullCostsOutcome, evaluateFullCosts } from "@/lib/costmodel/api"
import { fullRateOrigin, isIndia, sellingCurrency } from "@/lib/costmodel/form"
import type { SellingMethod } from "@/lib/costmodel/types"
import { formatMoney } from "@/lib/studio/format"
import { readStoredNumber } from "@/lib/studio/number-input"
import { GroupPill, Message } from "./parts"

const TONE = { PROFITABLE: "text-profit", BREAK_EVEN: "text-ink-2", LOSS: "text-loss" } as const

function RiskTest({ row, method }: { row: ResultRow; method: SellingMethod }) {
  const { result, riskTest, product } = row
  if (!result || !riskTest) return null
  const selling = sellingCurrency(method)
  const india = isIndia(method)
  const typed = readStoredNumber(product.form.text[india ? "freight" : "fulfilment"]) ?? 0
  const currency = india ? product.form.freightCurrency : "GBP"
  const figures = [
    { label: "Profit now", value: result.profit, status: result.status, note: result.statusNote },
    { label: "Profit in the risk test", value: riskTest.profit, status: riskTest.status, note: riskTest.statusNote },
  ]
  return (
    <section aria-label="Now and in the risk test" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5">
      <dl className="grid grid-cols-2 gap-4">
        {figures.map(({ label, value, status, note }) => (
          <div key={label} className="flex flex-col gap-1">
            <dt className="text-[13px] text-ink-2">{label}</dt>
            <dd className={cx("font-mono text-xl font-semibold tabular-nums", TONE[status])}>
              {formatMoney(Number(value), selling)}
              {note && <span className="block font-sans text-[12px] font-normal text-ink-2">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] leading-[19px] text-ink-2">
        The test uses {india ? "freight" : "fulfilment"} of {formatMoney(Number(riskTest.freight), currency)} instead of {formatMoney(typed, currency)}
        {riskTest.exchangeRate ? `, and 1 USD = ${riskTest.exchangeRate} INR instead of ${product.form.text.exchangeRate}` : ""}.
      </p>
    </section>
  )
}

/** The full cost breakdown of one product: the same request, sent to the single Full costs route. */
export function ProductDialog({ row, method, stale, onClose }: { row: ResultRow; method: SellingMethod; stale: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [outcome, setOutcome] = useState<FullCostsOutcome | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { product } = row
  const { request } = product

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    void evaluateFullCosts(request, controller.signal).then((next) => {
      if (next.kind !== "aborted") setOutcome(next)
    })
    return () => controller.abort()
  }, [request, attempt])

  const failure =
    outcome === null || outcome.kind === "ok" ? null : outcome.kind === "limited" ? outcome.message : "The breakdown could not be loaded. Check your connection and try again."

  return (
    <dialog
      ref={dialog}
      aria-labelledby="bulk-product-heading"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close() // the backdrop
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-2xl overscroll-contain border-l border-line bg-canvas p-0 text-ink backdrop:bg-black/60"
    >
      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 id="bulk-product-heading" className="break-words text-lg font-semibold tracking-[-0.015em]">
              {product.sku || product.name || `Row ${product.row}`}
            </h2>
            <p className="break-words text-[13px] text-ink-2">
              {product.sku && product.name ? `${product.name}, row ${product.row}` : `Row ${product.row}`} in your file
            </p>
            <span>
              <GroupPill group={row.group} />
            </span>
          </div>
          <Button autoFocus onClick={() => dialog.current?.close()}>
            <Icon.Close />
            Close
          </Button>
        </header>
        <div className="flex flex-col gap-5 p-4 sm:p-6">
          {stale && (
            <Message tone="check">
              <p>You changed something after this was calculated. Close this and calculate again to update it.</p>
            </Message>
          )}
          <RiskTest row={row} method={method} />
          {product.notes.length > 0 && (
            <Message tone="check">
              {product.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </Message>
          )}
          {outcome === null && (
            <>
              <p role="status" className="text-[13px] text-ink-2">
                Loading the full cost breakdown…
              </p>
              <Skeleton className="h-40 rounded-card" />
              <Skeleton className="h-72 rounded-card" />
            </>
          )}
          {failure && (
            <Message tone="stop">
              <p>{failure}</p>
              <Button
                className="self-start"
                onClick={() => {
                  setOutcome(null)
                  setAttempt(attempt + 1)
                }}
              >
                Try again
              </Button>
            </Message>
          )}
          {outcome?.kind === "ok" && (
            <>
              <p className="text-[13px] leading-[19px] text-ink-2">
                Calculated with Full costs. Where the text below mentions “More costs”, add that cost as a column in your file.
              </p>
              <Headline data={outcome.data} />
              <ProfitSteps data={outcome.data} />
              <CostLines data={outcome.data} />
              <NotYourCost data={outcome.data} />
              <Assumptions data={outcome.data} rateOrigin={isIndia(method) ? fullRateOrigin(product.form) : null} />
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
