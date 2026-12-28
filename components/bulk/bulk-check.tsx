"use client"

/**
 * Bulk check: a CSV of up to 500 products through the Full costs evaluator.
 * The file is read here, in the browser. Only the figures each row needs are
 * sent, without SKUs or names, and every result comes from the server.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { ChoiceCards } from "@/components/costmodel/choice-cards"
import { useFullForm } from "@/components/costmodel/full-costs"
import { PageHeader } from "@/components/shell/app-shell"
import { useEngineStatus } from "@/components/shell/engine-status"
import { useTakeLatest } from "@/components/studio/rate-info"
import { Button, Icon } from "@/components/studio/ui"
import { type RunEnd, runBulk, type WaitReason } from "@/lib/bulk/api"
import { sharedKeysFor } from "@/lib/bulk/columns"
import { type Separator, decodeCsv } from "@/lib/bulk/csv"
import { type Product, openFile, readRows } from "@/lib/bulk/read"
import { type BulkAnswer, type ResultRow, exportResults, joinResults, templateCsv } from "@/lib/bulk/results"
import {
  type FullForm,
  type NumericKey,
  NOTICE,
  SELLING_METHODS,
  blankForm,
  isIndia,
  localToday,
  pinFull,
  ratePair,
  rateTypedToday,
  sellingCurrency,
  switchMethod,
  withReferenceRate,
} from "@/lib/costmodel/form"
import type { SellingMethod } from "@/lib/costmodel/types"
import { useLatestRate } from "@/lib/studio/latest-rate"
import type { NumberStyle } from "@/lib/studio/number-input"
import { setNumberStyle } from "@/lib/studio/number-style"
import { storedRate } from "@/lib/studio/rates"
import { ColumnList, FilePicker, FileReading, TemplateButton } from "./file-step"
import { Message, StepCard, download } from "./parts"
import { BulkResults, RiskExplained } from "./results"
import { SharedValues } from "./shared-values"

interface LoadedFile {
  name: string
  text: string
}

interface Finished {
  fileName: string
  rows: ResultRow[]
  method: SellingMethod
  /** The shared values and the day they were calculated with. */
  shared: FullForm
  date: string
  style: NumberStyle
  separator: Separator
  /** What it was calculated from. */
  key: string
}

/** A run in progress, or one that stopped or was cancelled and can go on. */
interface Run {
  key: string
  total: number
  answers: Map<number, BulkAnswer>
  answered: number
  end: Exclude<RunEnd, "done" | "aborted"> | "cancelled" | null
  waiting: { seconds: number; reason: WaitReason } | null
}

const SLOW_AFTER_MS = 5_000
const keyOf = (method: SellingMethod | null, products: readonly Product[]) => method + JSON.stringify(products.map(({ row, sku, name, request, errors }) => [row, sku, name, request ?? errors]))

const STOPPED: Record<NonNullable<Run["end"]>, string> = {
  cancelled: "You cancelled it.",
  unreachable: "The server did not answer or had a problem. It may be waking up or busy, or you may be offline.",
  off: "Bulk check is not available on the server right now. Your file is still here.",
  refused: "The server did not accept this file's figures. Check the first rows above, then try again.",
}

export default function BulkCheck() {
  const { form, setForm, typed, setTyped, numberStyle, resolved, ownPin } = useFullForm()
  const { report } = useEngineStatus()
  const [file, setFile] = useState<LoadedFile | null>(null)
  const [fileProblem, setFileProblem] = useState<{ name: string; message: string } | null>(null)
  /** What changing the way of selling did to the shared values. */
  const [notice, setNotice] = useState<string | null>(null)
  /** The number format the user chose for this file. */
  const [chosenStyle, setChosenStyle] = useState<NumberStyle | null>(null)
  const [run, setRun] = useState<Run | null>(null)
  const [finished, setFinished] = useState<Finished | null>(null)
  const [slow, setSlow] = useState<"waking" | "busy" | null>(null)
  const controller = useRef<AbortController | null>(null)
  const fileCount = useRef(0)
  const controls = useRef<HTMLDivElement>(null)
  const method = form.method
  const running = run !== null && run.end === null

  useEffect(() => () => controller.current?.abort(), [])

  // Calculate, Cancel and Continue replace each other. Pressing one removes it,
  // so the keyboard goes to the next one, unless the user is somewhere else.
  const wasRunning = useRef(false)
  useEffect(() => {
    if (wasRunning.current !== running && document.activeElement === document.body) controls.current?.querySelector("button")?.focus({ preventScroll: true })
    wasRunning.current = running
  }, [running])

  // Only the values this page shows can reach a row.
  const shared = useMemo<FullForm>(() => {
    const text = { ...blankForm(null).text }
    for (const key of sharedKeysFor(form)) if (!resolved.inputErrors[key]) text[key] = resolved.values[key]
    return { ...form, text }
  }, [form, resolved])
  const opened = useMemo(() => (file && method ? openFile(file.text, blankForm(method)) : null), [file, method])
  const style = chosenStyle ?? opened?.format ?? null
  const read = useMemo(() => (opened && style && opened.columns.length > 0 ? readRows(opened, shared, style) : null), [opened, shared, style])

  const lacking = read ? read.products.filter((product) => product.missing.length > 0) : []
  const missingShared = { keys: sharedKeysFor(form).filter((key) => lacking.some((product) => product.missing.includes(key))), rows: lacking.length }
  const sharedErrors = sharedKeysFor(form).some((key) => resolved.inputErrors[key])
  const ready = read && opened?.problems.length === 0 ? read.products.filter((product) => product.request).length : 0
  const key = useMemo(() => (read && (finished || run) ? keyOf(method, read.products) : ""), [method, read, finished, run])
  const canContinue = run !== null && run.end !== null && run.answers.size > 0 && run.key === key

  const stop = () => {
    controller.current?.abort()
    controller.current = null
    setRun(null)
  }
  /** Stops, and keeps what is done so that Continue can go on from there. */
  const cancel = () => {
    controller.current?.abort()
    controller.current = null
    setRun((current) => current && (current.answers.size > 0 ? { ...current, answered: current.answers.size, waiting: null, end: "cancelled" } : null))
  }

  const chooseMethod = (next: SellingMethod) => {
    if (next === method) return
    stop()
    // Finished results stay, marked with the way of selling they are for, so a slip of the arrow keys loses nothing.
    const change = switchMethod(form, typed, resolved.values, next, localToday(), resolved.shown)
    setForm(change.form)
    setTyped(change.typed)
    setNotice(change.notice)
  }

  const takeFile = async (picked: File) => {
    const turn = (fileCount.current += 1)
    const decoded = picked.size > 5_000_000 ? decodeCsv(new Uint8Array(5_000_000)) : decodeCsv(new Uint8Array(await picked.arrayBuffer().catch(() => new ArrayBuffer(0))))
    if (turn !== fileCount.current) return // another file was chosen meanwhile
    setFileProblem(decoded.ok ? null : { name: picked.name, message: decoded.message })
    if (!decoded.ok) return // the file before it stays
    stop()
    setChosenStyle(null)
    setFile({ name: picked.name, text: decoded.text })
  }

  const calculate = async () => {
    if (!method || !file || !read || !opened?.separator || !style) return
    const products = read.products
    const runKey = keyOf(method, products)
    const answers = canContinue && run ? run.answers : new Map<number, BulkAnswer>()
    controller.current?.abort()
    const own = new AbortController()
    controller.current = own
    const started: Run = { key: runKey, total: ready, answers, answered: answers.size, end: null, waiting: null }
    setRun(started)
    setSlow(null)
    let slowTimer = window.setTimeout(() => setSlow("waking"), SLOW_AFTER_MS)
    const end = await runBulk(method, products, answers, {
      signal: own.signal,
      onProgress: (answered) => {
        window.clearTimeout(slowTimer)
        slowTimer = window.setTimeout(() => setSlow("busy"), SLOW_AFTER_MS) // it has answered, so it is awake
        setSlow(null)
        setRun({ ...started, answered })
      },
      onWait: (seconds, reason) => {
        window.clearTimeout(slowTimer)
        setSlow(null)
        setRun({ ...started, answered: answers.size, waiting: { seconds, reason } })
      },
    })
    window.clearTimeout(slowTimer)
    if (end === "aborted" || controller.current !== own) return
    report(end !== "unreachable")
    if (end !== "done") {
      setRun({ ...started, answered: answers.size, end })
      return
    }
    // Move to the results only if the user is still waiting here.
    const at = document.activeElement
    if (at === null || at === document.body || controls.current?.contains(at)) document.getElementById("bulk-results-heading")?.focus()
    setFinished({ fileName: file.name, rows: joinResults(products, answers), method, shared, date: localToday(), style, separator: opened.separator, key: runKey })
    setRun(null)
  }

  // ---- shared values
  const pair = ratePair(form)
  const latestState = useLatestRate(pair)
  const { checking, take } = useTakeLatest(pair, JSON.stringify([form.method, typed.exchangeRate?.text, form.text.exchangeRate]), (latest) => {
    setForm((current) => withReferenceRate(current, storedRate(latest), { kind: "reference", source: latest.source, date: latest.rateDate }))
    setTyped((current) => {
      const next = { ...current }
      delete next.exchangeRate
      return next
    })
  })
  const typeNumber = (field: NumericKey, text: string) => {
    setTyped((current) => ({ ...current, [field]: { text, editing: true } }))
    if (field === "exchangeRate") setForm((current) => rateTypedToday(current, localToday()))
  }
  const blurNumber = (field: NumericKey) =>
    setTyped((current) => {
      const entry = current[field]
      return entry?.editing ? { ...current, [field]: { ...entry, editing: false } } : current
    })
  const changeNumberStyle = (next: NumberStyle, keep: NumericKey) => {
    if (next === numberStyle) return
    const pinned = pinFull(form, typed, resolved, keep)
    setForm(pinned.form)
    setTyped(pinned.typed)
    setNumberStyle(next, ownPin)
  }

  const stale = finished !== null && finished.key !== key
  const elsewhere = finished !== null && (finished.method !== method || finished.fileName !== file?.name)

  return (
    <main className="mx-auto flex w-full max-w-screen-xl flex-col gap-5 p-4 sm:p-8">
      <PageHeader title="Bulk check" description="Find the products that lose money, or would if freight went up. Up to 500 at a time, each calculated with Full costs." />
      <p className="flex items-start gap-2 text-[13px] text-ink-2">
        <Icon.Warning className="mt-0.5 h-3.5 w-3.5 text-warn" />
        {NOTICE}
      </p>

      <StepCard id="bulk-method-heading" step={1} title="How you sell" intro="One way of selling for the whole file.">
        <ChoiceCards legend="How do you sell these products?" name="bulk-method" options={SELLING_METHODS} value={method} onChange={chooseMethod} columns="md:grid-cols-2" />
        {notice && (
          <p role="status" className="text-[13px] leading-[19px] text-ink-2">
            {notice}
          </p>
        )}
      </StepCard>

      {method && (
        <>
          <StepCard
            id="bulk-shared-heading"
            step={2}
            title="Shared values"
            intro={`Used for every product. If your file has its own value in a row, that value is used instead.${isIndia(method) ? "" : " Bulk check assumes you are paid in GBP and that percentage fees are charged on the price including VAT. For anything else, use Full costs."}`}
          >
            <SharedValues
              form={form}
              resolved={resolved}
              latestRate={{ pair, state: latestState, checking, onUse: take }}
              onNumber={typeNumber}
              onBlur={blurNumber}
              onNumberStyle={changeNumberStyle}
            />
          </StepCard>

          <StepCard
            id="bulk-file-heading"
            step={3}
            title="Your file"
            intro="Your file is read in this browser. Only the figures needed for the calculation are sent, without SKUs or product names, and nothing is stored on the server."
          >
            <TemplateButton onClick={() => download(`marginx-template-${method.toLowerCase().replaceAll("_", "-")}.csv`, templateCsv(form, localToday(), numberStyle))} />
            <ColumnList form={form} />
            <FilePicker name={file?.name ?? null} onFile={(picked) => void takeFile(picked)} />
            {fileProblem && (
              <Message tone="stop" title={`${fileProblem.name} could not be read`}>
                <p>{fileProblem.message}</p>
                {file && <p>{file.name} is still in use.</p>}
              </Message>
            )}
            {file && opened && (
              <FileReading
                name={file.name}
                file={opened}
                read={read}
                style={style}
                form={form}
                numberStyle={numberStyle}
                missingShared={missingShared}
                onStyle={setChosenStyle}
              />
            )}
          </StepCard>

          <StepCard id="bulk-results-heading" step={4} title="Results">
            <RiskExplained method={method} />
            {file && opened && opened.problems.length === 0 && (
              <div ref={controls} className="flex flex-col gap-3">
                {running ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <p role="status" className="text-sm">
                        {`${run.waiting ? "Waiting" : "Calculating"}. ${run.answered} of ${run.total} products done.`}
                        {run.waiting &&
                          ` ${run.waiting.reason === "limit" ? "Many products were checked in a short time." : "The server is busy with other checks."} Continuing in about ${run.waiting.seconds} seconds.`}
                        {slow === "waking" && " The server may be waking up, which can take a minute."}
                        {slow === "busy" && " The server is busy, so this takes longer than usual."}
                      </p>
                      <Button onClick={cancel}>Cancel</Button>
                    </div>
                    <progress aria-label="Products calculated" value={run.answered} max={run.total} className="h-1.5 w-full max-w-md accent-accent" />
                  </div>
                ) : (
                  <>
                    {run?.end && (finished === null || stale) && (
                      <Message tone={run.end === "cancelled" ? "check" : "stop"} title="The check stopped before the end">
                        <p>
                          {STOPPED[run.end]}
                          {canContinue && ` ${run.answered} of ${run.total} products are done and kept.`}
                        </p>
                      </Message>
                    )}
                    {(finished === null || stale) && (
                      <Button variant="primary" className="self-start px-5 py-3 text-sm" disabled={ready === 0 || sharedErrors} onClick={() => void calculate()}>
                        {canContinue ? "Continue" : ready === 0 ? "Calculate" : `Calculate ${ready} ${ready === 1 ? "product" : "products"}`}
                      </Button>
                    )}
                    {ready === 0 && (
                      <p className="text-[13px] text-ink-2">
                        {style === null ? "Choose the number format in step 3 first." : "No row is ready yet. The reasons are in step 3."}
                      </p>
                    )}
                    {sharedErrors && <p className="text-[13px] text-loss">Fix the marked shared value in step 2 first.</p>}
                  </>
                )}
              </div>
            )}
            {finished && stale && (
              <Message tone="check">
                <p>
                  {elsewhere
                    ? `The results below are for ${finished.fileName}, ${SELLING_METHODS.find((option) => option.value === finished.method)?.label}. Calculate again to replace them.`
                    : "You changed something after these results were calculated. Calculate again to update them."}
                </p>
              </Message>
            )}
            {finished && (
              <BulkResults
                key={`${finished.method} ${finished.fileName}`} // another file starts worst first, with no filter
                rows={finished.rows}
                method={finished.method}
                stale={stale || running}
                onExcel={async () => {
                  const { XLSX_TYPE, excelFile } = await import("@/lib/bulk/xlsx") // only needed here
                  download("marginx-bulk-results.xlsx", excelFile(finished), XLSX_TYPE)
                }}
                onCsv={() => download("marginx-bulk-results.csv", exportResults(finished.rows, sellingCurrency(finished.method), finished.style, finished.separator))}
              />
            )}
          </StepCard>
        </>
      )}
    </main>
  )
}
