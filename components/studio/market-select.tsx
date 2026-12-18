"use client"

import { useId, useMemo, useRef, useState } from "react"
import { type Market, MARKETS, findMarket, searchMarkets, supportedCurrencies } from "@/lib/markets"
import type { CurrencySupport } from "@/lib/studio/currencies"
import { Flag } from "./flag"
import { Icon, cx } from "./ui"

interface MarketSelectProps {
  id: string
  label: string
  /** Selected market id (ISO 3166 alpha-2). */
  market: string
  /** Selected ISO 4217 currency code: what the engine uses. */
  currency: string
  support: CurrencySupport | null
  error?: string
  onSelect: (market: string, currency: string) => void
}

/**
 * Searchable market picker (WAI-ARIA combobox with a listbox popup).
 * Type to filter by country, alias or currency code; arrow keys move, Enter
 * picks, Escape closes. Shows the flag, market name and the ISO currency code;
 * only currencies the engine supports can be picked.
 */
export function MarketSelect({ id, label, market, currency, support, error, onSelect }: MarketSelectProps) {
  const listId = useId()
  const messageId = `${id}-message`
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)

  const codes = support?.codes ?? null
  const selected = findMarket(market)
  const options = useMemo(() => searchMarkets(query), [query])
  const pickable = (m: Market) => supportedCurrencies(m, codes).length > 0

  const close = () => {
    setOpen(false)
    setQuery("")
  }
  const choose = (m: Market) => {
    if (!pickable(m)) return
    const available = supportedCurrencies(m, codes)
    // Keep the current currency when the new market also uses it (e.g. Germany -> France).
    onSelect(m.id, available.includes(currency) ? currency : available[0])
    close()
  }
  const move = (step: number) => {
    if (options.length === 0) return
    setOpen(true)
    setActive((index) => (index + step + options.length) % options.length)
  }

  const display = selected ? `${selected.name} (${currency})` : currency || ""
  const otherCurrencies = selected ? selected.currencies.filter((code) => code !== currency) : []
  const currencyChoices = selected ? supportedCurrencies(selected, codes) : []
  const currencyName = support?.byCode.get(currency)?.name

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium leading-[18px] text-ink-2">
        {label}
      </label>
      <div className="relative">
        <div
          className={cx(
            "flex items-center gap-2 rounded-input border bg-raised pl-3 transition-colors duration-150 focus-within:ring-2",
            error
              ? "border-loss focus-within:ring-loss/60"
              : "border-line focus-within:border-accent focus-within:ring-accent",
          )}
        >
          {selected && !open ? <Flag code={selected.id} /> : <Icon.Search className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && options[active] ? `${listId}-${options[active].id}` : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error || currencyName ? messageId : undefined}
            autoComplete="off"
            spellCheck={false}
            value={open ? query : display}
            placeholder={open ? `Search ${selected ? selected.name : "markets"}…` : "Choose a market"}
            onFocus={(event) => {
              setOpen(true)
              setActive(Math.max(0, MARKETS.findIndex((m) => m.id === market)))
              event.currentTarget.select()
            }}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
              setOpen(true)
            }}
            onBlur={close}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault()
                move(1)
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                move(-1)
              } else if (event.key === "Enter") {
                if (open && options[active]) {
                  event.preventDefault()
                  choose(options[active])
                }
              } else if (event.key === "Escape") {
                if (open) {
                  event.preventDefault()
                  close()
                }
              }
            }}
            className="w-full min-w-0 bg-transparent py-2 pr-1 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <Icon.Chevron className="mr-3 h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />
        </div>

        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-input border border-line-strong bg-raised p-1 shadow-xl shadow-black/40"
          >
            {options.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-3">No market matches “{query}”</li>}
            {options.map((m, index) => {
              const ok = pickable(m)
              return (
                <li
                  key={m.id}
                  id={`${listId}-${m.id}`}
                  role="option"
                  aria-selected={m.id === market}
                  aria-disabled={!ok || undefined}
                  onMouseDown={(event) => event.preventDefault()} // keep focus: choose before blur
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(m)}
                  className={cx(
                    "flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-sm",
                    index === active && "bg-accent-tint",
                    !ok && "cursor-not-allowed opacity-50",
                  )}
                >
                  <Flag code={m.id} />
                  <span className="min-w-0 flex-1 truncate text-ink">{m.name}</span>
                  <span className="flex shrink-0 gap-1">
                    {m.currencies.map((code) => {
                      const supported = !codes || codes.has(code)
                      return (
                        <span
                          key={code}
                          title={supported ? undefined : `${code} is not supported by the engine`}
                          className={cx(
                            "rounded-[5px] px-1.5 py-0.5 font-mono text-[11px]",
                            supported ? "bg-canvas text-ink-2" : "text-ink-3 line-through",
                          )}
                        >
                          {code}
                        </span>
                      )
                    })}
                  </span>
                  {m.id === market && <Icon.Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {currencyChoices.length > 1 && (
        <div role="radiogroup" aria-label={`${label} currency`} className="flex flex-wrap gap-1.5 pt-0.5">
          {currencyChoices.map((code) => (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={code === currency}
              onClick={() => selected && onSelect(selected.id, code)}
              className={cx(
                "rounded-[6px] border px-2 py-0.5 font-mono text-[12px]",
                code === currency ? "border-accent bg-accent-tint text-ink" : "border-line text-ink-2 hover:text-ink",
              )}
            >
              {code}
            </button>
          ))}
        </div>
      )}

      <span id={messageId} className={cx("text-[13px] leading-[18px]", error ? "text-loss" : "text-ink-3")}>
        {error ??
          [
            currencyName,
            otherCurrencies.length > 0 &&
              `${selected?.name} also uses ${otherCurrencies.join(", ")}${
                codes && otherCurrencies.some((code) => !codes.has(code)) ? " (not supported yet)" : ""
              }`,
          ]
            .filter(Boolean)
            .join(". ")}
      </span>
    </div>
  )
}
