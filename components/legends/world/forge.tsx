"use client"

/**
 * Forge: pick a saved analysis or type the figures, choose how the card looks
 * (category, description, destination market), and forge it. The engine
 * result and the artwork start together; the reveal never waits for the art.
 *
 * Category, description and market only change how the card LOOKS. They are
 * not part of the calculation and never change the score or tier.
 */

import Link from "next/link"
import { useRouter } from "next/navigation"
import { type CSSProperties, type FormEvent, type ReactNode, useId, useMemo, useState } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import { type SavedAnalysis, useHydrated, useSavedAnalyses } from "@/lib/analyses/store"
import { CATEGORIES, type CategoryKey, guessCategory } from "@/lib/legends/categories"
import { DESTINATIONS, type DestinationKey, destinationForMarket, destinationOf } from "@/lib/legends/destinations"
import { type ForgeResult, forgeNew } from "@/lib/legends/forge"
import type { InputSource } from "@/lib/legends/types"
import { useCurrencySupport } from "@/lib/studio/currencies"
import { isDemoForm } from "@/lib/studio/demo"
import { formatMoney, formatRate, parseInputNumber } from "@/lib/studio/format"
import { FIELD_META, NUMERIC_FIELDS, inputKind } from "@/lib/studio/form"
import { type FieldNote, type NumberStyle, fieldState, noteText } from "@/lib/studio/number-input"
import { setNumberStyle, useNumberStyle } from "@/lib/studio/number-style"
import type { ExchangeRateQuote, NumericField, ScenarioInputs } from "@/types/studio"
import { FieldNoteText } from "@/components/studio/number-style"
import { CardDefs } from "../card-art"
import { CategoryEmblem } from "../emblems"
import { TIER_THEMES } from "../tier-themes"
import { Notice, Spinner } from "./world-ui"

const FALLBACK_CURRENCIES = ["AUD", "CAD", "CNY", "EUR", "GBP", "INR", "JPY", "USD"]
const DESCRIPTION_MAX = 60

interface Figures {
  productName: string
  sourceCurrency: string
  targetCurrency: string
  quote: ExchangeRateQuote
  values: Record<NumericField, string>
}

const BLANK: Figures = {
  productName: "",
  sourceCurrency: "INR",
  targetCurrency: "USD",
  quote: "source_per_target",
  values: {
    productCost: "",
    otherFixedCosts: "",
    shippingCost: "",
    sellingPrice: "",
    platformFeePercent: "",
    paymentFeePercent: "",
    exchangeRate: "",
  },
}

const MONEY_FIELDS: { field: NumericField; label: string; side: "source" | "target"; hint: string }[] = [
  { field: "productCost", label: "Product cost", side: "source", hint: "Per unit, in the cost currency" },
  { field: "otherFixedCosts", label: "Other fixed costs", side: "source", hint: "Packing, labour and similar, per unit" },
  { field: "shippingCost", label: "Shipping cost", side: "target", hint: "Per unit, paid in the selling currency" },
  { field: "sellingPrice", label: "Selling price", side: "target", hint: "Per unit, in the selling currency" },
]

function figuresFrom(analysis: SavedAnalysis): Figures {
  const { form } = analysis
  return {
    productName: form.productName.trim() || analysis.name,
    sourceCurrency: form.sourceCurrency,
    targetCurrency: form.targetCurrency,
    quote: form.exchangeRateQuote,
    values: { ...form.base },
  }
}

type Errors = Partial<Record<NumericField | "productName" | "currency", string>>

/** What the user typed into each figure, read in the chosen number style. */
type Typed = Partial<Record<NumericField, string>>

interface ResolvedFigures {
  /** Stored-format text ("1,400.00", "1.085"), read the way it always was. */
  figures: Figures
  /** What each input shows. */
  shown: Figures
  notes: Partial<Record<NumericField, FieldNote>>
  /** Typed text that is not a number: never sent. */
  inputErrors: Errors
}

function resolveFigures(figures: Figures, typed: Typed, style: NumberStyle): ResolvedFigures {
  const values = { ...figures.values }
  const shownValues = { ...figures.values }
  const notes: ResolvedFigures["notes"] = {}
  const inputErrors: Errors = {}
  for (const field of NUMERIC_FIELDS) {
    const text = typed[field]
    const state = fieldState(figures.values[field], text === undefined ? undefined : { text, editing: true }, inputKind(field), style)
    values[field] = state.stored
    shownValues[field] = state.shown
    if (state.note) notes[field] = state.note
    if (state.error) inputErrors[field] = state.error
  }
  return { figures: { ...figures, values }, shown: { ...figures, values: shownValues }, notes, inputErrors }
}

function validate(figures: Figures, inputErrors: Errors = {}): { errors: Errors; inputs: ScenarioInputs | null } {
  const errors: Errors = {}
  if (!figures.productName.trim()) errors.productName = "Give the product a name"
  const inputs = {} as Record<NumericField, number>
  for (const field of Object.keys(figures.values) as NumericField[]) {
    if (field === "exchangeRate" && figures.sourceCurrency === figures.targetCurrency) {
      inputs.exchangeRate = 1 // same currency: no exchange rate, the engine takes 1
      continue
    }
    if (inputErrors[field]) {
      errors[field] = inputErrors[field]
      continue
    }
    const text = figures.values[field].trim()
    if (!text) {
      errors[field] = "Required"
      continue
    }
    const value = parseInputNumber(text)
    if (value === null) errors[field] = "Enter a number"
    else inputs[field] = value
  }
  return { errors, inputs: Object.keys(errors).length ? null : (inputs as ScenarioInputs) }
}

export function ForgeStudio({ fromAnalysis }: { fromAnalysis?: string }) {
  const router = useRouter()
  const hydrated = useHydrated()
  const saved = useSavedAnalyses()
  const support = useCurrencySupport()
  const { status: engine, recheck } = useEngineStatus()
  const currencies = useMemo(() => (support ? [...support.codes].sort() : FALLBACK_CURRENCIES), [support])

  // Starting point: a saved analysis (picked or from the URL) or typed figures.
  const [mode, setMode] = useState<"saved" | "manual" | null>(null)
  const [analysisId, setAnalysisId] = useState<string | null>(fromAnalysis ?? null)
  const [figures, setFigures] = useState<Figures>(BLANK)
  const [typed, setTyped] = useState<Typed>({})
  const numberStyle = useNumberStyle()
  const [source, setSource] = useState<InputSource>("entered")

  const [category, setCategory] = useState<CategoryKey | null>(null)
  const [description, setDescription] = useState("")
  const [market, setMarket] = useState<DestinationKey | null>(null)
  const [confirmed, setConfirmed] = useState(false)

  const [errors, setErrors] = useState<Errors>({})
  const [phase, setPhase] = useState<"idle" | "forging">("idle")
  const [failure, setFailure] = useState<Exclude<ForgeResult, { kind: "ok" }> | null>(null)

  const effectiveMode = mode ?? (hydrated && saved.length > 0 ? "saved" : "manual")
  const selected = saved.find((a) => a.id === analysisId) ?? (effectiveMode === "saved" ? saved[0] : undefined)
  const manual = resolveFigures(figures, typed, numberStyle)
  const usingSaved = effectiveMode === "saved" && selected !== undefined
  // A saved analysis is forged from its stored text, read exactly as before.
  const active: Figures = usingSaved ? figuresFrom(selected) : manual.figures
  const activeSource: InputSource =
    effectiveMode === "saved" && selected ? (isDemoForm(selected.form) ? "demo" : "saved") : source
  const shownCategory = category ?? guessCategory(active.productName)
  const shownMarket = market ?? (effectiveMode === "saved" && selected ? destinationForMarket(selected.form.targetMarket) : "usa")
  const sameCurrency = active.sourceCurrency === active.targetCurrency

  const editSaved = () => {
    if (selected) {
      setFigures(figuresFrom(selected))
      setTyped({})
      setSource("entered")
    }
    setMode("manual")
  }

  // Only the field whose note asked for the switch (`keep`) is read again in the new
  // style; every other ambiguous typed figure keeps the value it has now.
  const changeNumberStyle = (style: NumberStyle, keep?: NumericField) => {
    if (style === numberStyle) return
    const nextTyped: Typed = { ...typed }
    const values = { ...figures.values }
    for (const field of Object.keys(typed) as NumericField[]) {
      if (field === keep || manual.notes[field]?.kind !== "ambiguous") continue
      values[field] = manual.figures.values[field]
      delete nextTyped[field]
    }
    setFigures({ ...figures, values })
    setTyped(nextTyped)
    setNumberStyle(style)
  }

  const setValue = (field: NumericField, value: string) => {
    setTyped((t) => ({ ...t, [field]: value }))
    setErrors((e) => ({ ...e, [field]: undefined }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (phase === "forging") return
    const { errors: found, inputs } = validate(active, usingSaved ? {} : manual.inputErrors)
    setErrors(found)
    if (!inputs) {
      if (effectiveMode === "saved") editSaved() // show the fields that need fixing
      return
    }
    setFailure(null)
    setPhase("forging")
    const result = await forgeNew({
      request: {
        productName: active.productName.trim(),
        sourceCurrency: active.sourceCurrency,
        targetCurrency: active.targetCurrency,
        exchangeRateQuote: active.quote,
        inputs,
        figuresConfirmed: confirmed,
        inputSource: activeSource,
      },
      category: shownCategory,
      description: description.trim(),
      market: shownMarket,
      analysisId: effectiveMode === "saved" && selected ? selected.id : null,
    })
    if (result.kind === "ok") {
      router.push(`/legends/card/${result.id}`)
      return
    }
    if (result.kind === "unreachable") recheck()
    setPhase("idle")
    if (result.kind !== "aborted") setFailure(result)
  }

  const accent = destinationOf(shownMarket).accent
  const forging = phase === "forging"

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-8" aria-busy={forging}>
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="lgw-eyebrow">The forge</p>
        <h1 className="lgw-title lg-serif">Forge a new card</h1>
        <p className="lgw-lead max-w-[60ch]">
          The MarginX engine calculates the margin, tests it under stress and grades the card. Every figure on the card comes from the engine.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8">
        <div className="flex flex-col gap-6">
          {/* 1. Figures */}
          <section className="lgw-panel flex flex-col gap-5 p-5 sm:p-6" aria-labelledby="forge-figures">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="forge-figures" className="lgw-panel-title">
                1 · The figures
              </h2>
              <div className="lgw-seg" role="group" aria-label="Start from">
                <button type="button" aria-pressed={effectiveMode === "saved"} onClick={() => setMode("saved")} disabled={saved.length === 0}>
                  Saved analysis
                </button>
                <button type="button" aria-pressed={effectiveMode === "manual"} onClick={() => setMode("manual")}>
                  Enter figures
                </button>
              </div>
            </div>

            {effectiveMode === "saved" && selected ? (
              <SavedPicker
                saved={saved}
                selected={selected}
                onSelect={(id) => {
                  setAnalysisId(id)
                  setMarket(null)
                  setCategory(null)
                }}
                onEdit={editSaved}
                numberStyle={numberStyle}
              />
            ) : (
              <ManualFields
                figures={manual.shown}
                notes={manual.notes}
                numberStyle={numberStyle}
                onNumberStyle={changeNumberStyle}
                errors={errors}
                currencies={currencies}
                onName={(value) => {
                  setFigures((f) => ({ ...f, productName: value }))
                  setErrors((e) => ({ ...e, productName: undefined }))
                }}
                onCurrency={(side, code) => setFigures((f) => ({ ...f, [side]: code }))}
                onValue={setValue}
                hasSaved={hydrated && saved.length > 0}
              />
            )}
            {sameCurrency && (
              <p className="lgw-hint">
                Costs and price are both in {active.sourceCurrency}, so there is no exchange rate and the stress test only
                raises freight.
              </p>
            )}
          </section>

          {/* 2. Look */}
          <section className="lgw-panel flex flex-col gap-5 p-5 sm:p-6" aria-labelledby="forge-look">
            <div className="flex flex-col gap-1">
              <h2 id="forge-look" className="lgw-panel-title">
                2 · How the card looks
              </h2>
              <p className="lgw-hint">These choices only change the artwork and colours. They never change the score or tier.</p>
            </div>
            <div className="flex items-center gap-4 lg:hidden">
              <Relic category={shownCategory} accent={accent} small />
              <p className="lgw-hint">
                The emblem shows at once; the AI artwork fades in when it&apos;s ready. You can switch back to the emblem any time.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="lgw-field">
                <span className="lgw-label">Category</span>
                <select className="lgw-input" value={shownCategory} onChange={(e) => setCategory(e.target.value as CategoryKey)}>
                  {CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <DescriptionField value={description} onChange={setDescription} productName={active.productName} />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="lgw-label mb-2">Destination market</legend>
              <div className="lgw-markets" role="radiogroup" aria-label="Destination market">
                {DESTINATIONS.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    role="radio"
                    aria-checked={shownMarket === d.key}
                    className="lgw-market"
                    style={{ "--mk": d.accent } as CSSProperties}
                    onClick={() => setMarket(d.key)}
                  >
                    <i aria-hidden="true" />
                    {d.label}
                  </button>
                ))}
              </div>
              <p className="lgw-hint">Sets the card&apos;s colour accents and the destination on its name plate.</p>
            </fieldset>
          </section>

          {/* 3. Confirm and forge */}
          <section className="lgw-panel flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="forge-go">
            <h2 id="forge-go" className="lgw-panel-title">
              3 · Forge
            </h2>
            <label className="lgw-check">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span className="flex flex-col gap-1">
                <span className="text-[14px] font-semibold text-[#ece6d6]">I confirm these figures are real</span>
                <span className="lgw-hint">
                  {activeSource === "demo"
                    ? "Demo figures always count as estimated, so this card can't rise above Rare."
                    : "Leave this unticked for estimates. Estimated cards can't rise above Rare."}
                </span>
              </span>
            </label>
            <Notice tone="info" icon={<AiIcon />}>
              To draw the artwork, the <b className="text-[#ece6d6]">category and description</b> are sent to an AI image service
              (Cloudflare Workers AI). Prices, costs and margins are never sent.
            </Notice>

            {failure && <ForgeFailure failure={failure} />}
            {engine === "waking" && forging && (
              <p className="lgw-hint" role="status">
                The forge is waking up. The first card after a quiet spell can take up to a minute.
              </p>
            )}

            <div className="flex flex-col items-center gap-3 pt-2">
              <button type="submit" className="lgw-forge w-full sm:w-auto" disabled={forging}>
                {forging ? <Spinner /> : <AnvilIcon />}
                {forging ? "Forging…" : "Forge card"}
              </button>
              <p className="lgw-small text-center">Based on projected figures. Not financial advice.</p>
            </div>
          </section>
        </div>

        {/* Preview of the relic in the window: the emblem stands in until the AI art arrives. */}
        <aside className="hidden lg:block">
          <div className="lgw-panel flex flex-col items-center gap-4 p-6 text-center lg:sticky lg:top-[92px]">
            <p className="lgw-eyebrow">Artwork preview</p>
            <Relic category={shownCategory} accent={accent} />
            <div className="flex flex-col gap-1">
              <p className="lg-serif text-[17px] font-semibold text-[#f6ecd2]">
                {CATEGORIES.find((c) => c.key === shownCategory)?.label}
              </p>
              <p className="lgw-hint">
                This emblem shows at once. The AI artwork fades in when it&apos;s ready, and you can switch back to the emblem
                any time.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </form>
  )
}

function SavedPicker({
  saved,
  selected,
  onSelect,
  onEdit,
  numberStyle,
}: {
  saved: readonly SavedAnalysis[]
  selected: SavedAnalysis
  onSelect: (id: string) => void
  onEdit: () => void
  numberStyle: NumberStyle
}) {
  const id = useId()
  const f = selected.form
  // Text saved before decimal commas were understood keeps its number; say how it was read.
  const earlier = NUMERIC_FIELDS.flatMap((field) => {
    const note = fieldState(f.base[field], undefined, inputKind(field), numberStyle).note
    return note?.kind === "earlierVersion" ? [`${FIELD_META[field].label}: ${noteText(note).text}`] : []
  })
  const v = (field: NumericField) => parseInputNumber(f.base[field])
  const money = (field: NumericField, currency: string) => {
    const value = v(field)
    return value === null ? "—" : formatMoney(value, currency)
  }
  const rate = v("exchangeRate")
  const pct = (field: NumericField) => (v(field) === null ? "—" : `${v(field)}%`)
  return (
    <div className="flex flex-col gap-4">
      <label className="lgw-field" htmlFor={id}>
        <span className="lgw-label">Saved analysis</span>
        <select id={id} className="lgw-input" value={selected.id} onChange={(e) => onSelect(e.target.value)}>
          {saved.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.form.sourceCurrency} → {a.form.targetCurrency}
            </option>
          ))}
        </select>
      </label>
      <dl className="lgw-dl rounded-xl border border-[rgba(236,230,214,0.1)] bg-black/30 p-4">
        <dt>Product</dt>
        <dd className="truncate">{f.productName || selected.name}</dd>
        <dt>Product cost</dt>
        <dd>{money("productCost", f.sourceCurrency)}</dd>
        <dt>Other fixed costs</dt>
        <dd>{money("otherFixedCosts", f.sourceCurrency)}</dd>
        <dt>Shipping cost</dt>
        <dd>{money("shippingCost", f.targetCurrency)}</dd>
        <dt>Selling price</dt>
        <dd>{money("sellingPrice", f.targetCurrency)}</dd>
        <dt>Platform and payment fees</dt>
        <dd>
          {pct("platformFeePercent")} + {pct("paymentFeePercent")}
        </dd>
        {f.sourceCurrency !== f.targetCurrency && (
          <>
            <dt>Exchange rate</dt>
            <dd>
              {rate === null
                ? "—"
                : f.exchangeRateQuote === "source_per_target"
                  ? `1 ${f.targetCurrency} = ${formatRate(rate)} ${f.sourceCurrency}`
                  : `1 ${f.sourceCurrency} = ${formatRate(rate)} ${f.targetCurrency}`}
            </dd>
          </>
        )}
      </dl>
      {earlier.map((line) => (
        <p key={line} className="lgw-hint text-warn">
          {line}
        </p>
      ))}
      <p className="lgw-hint">
        The Base scenario of this analysis is forged.{" "}
        <button type="button" className="lgw-link" onClick={onEdit}>
          Edit these figures
        </button>{" "}
        or{" "}
        <Link href="/studio" className="lgw-link">
          open Scenario Studio
        </Link>
        .
      </p>
    </div>
  )
}

function ManualFields({
  figures,
  notes,
  numberStyle,
  onNumberStyle,
  errors,
  currencies,
  onName,
  onCurrency,
  onValue,
  hasSaved,
}: {
  figures: Figures
  notes: Partial<Record<NumericField, FieldNote>>
  numberStyle: NumberStyle
  /** `keep`: the figure whose note asked for the switch, the only one read again. */
  onNumberStyle: (style: NumberStyle, keep?: NumericField) => void
  errors: Errors
  currencies: readonly string[]
  onName: (value: string) => void
  onCurrency: (side: "sourceCurrency" | "targetCurrency", code: string) => void
  onValue: (field: NumericField, value: string) => void
  hasSaved: boolean
}) {
  const same = figures.sourceCurrency === figures.targetCurrency
  const noteFor = (field: NumericField) => {
    const note = notes[field]
    return note ? <FieldNoteText note={note} onStyle={(style) => onNumberStyle(style, field)} buttonClassName="lgw-link" /> : undefined
  }
  return (
    <div className="flex flex-col gap-5">
      {!hasSaved && (
        <p className="lgw-hint">
          Tip: save an analysis in{" "}
          <Link href="/studio" className="lgw-link">
            Scenario Studio
          </Link>{" "}
          and it appears here ready to forge.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="lgw-label">Number format</span>
        <div className="lgw-seg" role="group" aria-label="Number format">
          <button type="button" aria-pressed={numberStyle === "dot"} onClick={() => onNumberStyle("dot")}>
            1,234.56
          </button>
          <button type="button" aria-pressed={numberStyle === "comma"} onClick={() => onNumberStyle("comma")}>
            1.234,56
          </button>
        </div>
      </div>
      <TextField label="Product name" value={figures.productName} onChange={onName} error={errors.productName} placeholder="e.g. Handmade Leather Wallet" maxLength={120} />
      <div className="grid grid-cols-2 gap-4">
        {(["sourceCurrency", "targetCurrency"] as const).map((side) => (
          <label key={side} className="lgw-field">
            <span className="lgw-label">{side === "sourceCurrency" ? "Cost currency" : "Selling currency"}</span>
            <select className="lgw-input" value={figures[side]} onChange={(e) => onCurrency(side, e.target.value)}>
              {(currencies.includes(figures[side]) ? currencies : [figures[side], ...currencies]).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {MONEY_FIELDS.map(({ field, label, side, hint }) => (
          <TextField
            key={field}
            label={label}
            value={figures.values[field]}
            onChange={(value) => onValue(field, value)}
            error={errors[field]}
            note={noteFor(field)}
            hint={hint}
            suffix={side === "source" ? figures.sourceCurrency : figures.targetCurrency}
            numeric
          />
        ))}
        <TextField label="Platform fee" value={figures.values.platformFeePercent} onChange={(value) => onValue("platformFeePercent", value)} error={errors.platformFeePercent} note={noteFor("platformFeePercent")} hint="Percent of the selling price" suffix="%" numeric />
        <TextField label="Payment fee" value={figures.values.paymentFeePercent} onChange={(value) => onValue("paymentFeePercent", value)} error={errors.paymentFeePercent} note={noteFor("paymentFeePercent")} hint="Percent of the selling price" suffix="%" numeric />
        {!same && (
          <TextField
            label="Exchange rate"
            value={figures.values.exchangeRate}
            onChange={(value) => onValue("exchangeRate", value)}
            error={errors.exchangeRate}
            note={noteFor("exchangeRate")}
            prefix={figures.quote === "source_per_target" ? `1 ${figures.targetCurrency} =` : `1 ${figures.sourceCurrency} =`}
            suffix={figures.quote === "source_per_target" ? figures.sourceCurrency : figures.targetCurrency}
            numeric
          />
        )}
      </div>
    </div>
  )
}

function TextField({
  label,
  value,
  onChange,
  error,
  note,
  hint,
  placeholder,
  prefix,
  suffix,
  numeric = false,
  maxLength,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  /** Shown instead of the hint, e.g. how a typed number was read. */
  note?: ReactNode
  hint?: string
  placeholder?: string
  prefix?: string
  suffix?: string
  numeric?: boolean
  maxLength?: number
}) {
  const id = useId()
  const describedBy = [(note || hint) && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined
  const prefixWidth = prefix ? Math.max(46, prefix.length * 7.4 + 18) : 0
  return (
    <div className="lgw-field">
      <label className="lgw-label" htmlFor={id}>
        {label}
      </label>
      <div className="lgw-affix">
        {prefix && <span className="is-start">{prefix}</span>}
        <input
          id={id}
          className={`lgw-input${prefix ? " has-start" : ""}${suffix ? " has-end" : ""}`}
          style={prefix ? { paddingLeft: prefixWidth } : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode={numeric ? "decimal" : undefined}
          autoComplete="off"
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
        {suffix && <span className="is-end">{suffix}</span>}
      </div>
      {error ? (
        <span id={`${id}-error`} className="lgw-error-text">
          {error}
        </span>
      ) : (
        (note || hint) && (
          <span id={`${id}-hint`} className="lgw-hint">
            {note ?? hint}
          </span>
        )
      )}
    </div>
  )
}

function DescriptionField({ value, onChange, productName }: { value: string; onChange: (value: string) => void; productName: string }) {
  const id = useId()
  const suggestion = productName.trim().slice(0, DESCRIPTION_MAX)
  return (
    <div className="lgw-field">
      <label className="lgw-label" htmlFor={id}>
        Short description <span className="font-normal text-[#9c968a]">(optional)</span>
      </label>
      <input
        id={id}
        className="lgw-input"
        value={value}
        maxLength={DESCRIPTION_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. brown leather wallet"
        autoComplete="off"
        aria-describedby={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="lgw-hint">
        {value.length}/{DESCRIPTION_MAX} · What the artwork should show.{" "}
        {suggestion && !value && (
          <button type="button" className="lgw-link" onClick={() => onChange(suggestion)}>
            Use the product name
          </button>
        )}
      </span>
    </div>
  )
}

function ForgeFailure({ failure }: { failure: Exclude<ForgeResult, { kind: "ok" }> }) {
  if (failure.kind === "invalid") {
    return (
      <Notice tone="error" title="The engine can't forge these figures">
        <ul className="mt-1 list-disc pl-5">
          {failure.messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </Notice>
    )
  }
  if (failure.kind === "storage") {
    return (
      <Notice tone="error" title="The card couldn't be saved">
        This browser refused to store it. Check that site storage is allowed, then forge again.
      </Notice>
    )
  }
  return (
    <Notice tone="error" title="The forge can't reach the MarginX engine">
      It may be waking up or switched off. Your figures are still here: press Forge card again in a moment.
    </Notice>
  )
}

function Relic({ category, accent, small = false }: { category: CategoryKey; accent: string; small?: boolean }) {
  const p = `lr${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const t = TIER_THEMES.legendary
  return (
    <div className={`lgw-relic${small ? " is-small" : ""}`} style={{ "--mk": accent } as CSSProperties} aria-hidden="true">
      <svg viewBox="110 122 280 280">
        <CardDefs p={p} t={t} />
        <rect x={100} y={110} width={300} height={300} fill={`url(#${p}-sky)`} />
        <circle cx={250} cy={262} r={150} fill={`url(#${p}-portal)`} />
        <CategoryEmblem p={p} t={t} category={category} />
      </svg>
    </div>
  )
}

function AnvilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2l2.4 6.2L21 9l-5 4.4L17.5 20 12 16.6 6.5 20 8 13.4 3 9l6.6-.8z" />
    </svg>
  )
}

function AiIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#5ff0e2" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 flex-none">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 16 5-5 4 4 3-3 6 6" />
      <circle cx="16" cy="9" r="1.5" />
    </svg>
  )
}
