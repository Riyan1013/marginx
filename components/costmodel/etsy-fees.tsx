import type { ReactNode } from "react"
import { FadeOnChange, Icon, STATUS_TEXT, TextInput, cx } from "@/components/studio/ui"
import type { EtsyFeesResponse, Marketplace, OffsiteAdResponse, OffsiteAds } from "@/lib/costmodel/etsy"
import { longDate } from "@/lib/costmodel/form"
import { formatMoney } from "@/lib/studio/format"
import type { FieldState } from "@/lib/studio/number-input"
import { ChoiceCards } from "./choice-cards"

const MARKETPLACES: readonly { value: Marketplace["name"]; label: string; detail: string }[] = [
  { value: "other", label: "Other", detail: "You type the fees." },
  { value: "etsy", label: "Etsy", detail: "Fills in Etsy's fees." },
]

const LINK =
  "rounded-[4px] font-medium text-accent underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"

export function LinkButton({ onClick, children, ariaLabel }: { onClick: () => void; children: ReactNode; ariaLabel?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel} className={LINK}>
      {children}
    </button>
  )
}

function Warn({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-warn">
      <Icon.Warning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export interface MarketplaceProps {
  market: Marketplace
  /** Etsy's fees for the country on the screen. */
  answer: EtsyFeesResponse | null
  waiting: boolean
  tax: FieldState
  /** What the last choice of marketplace did, while it can be undone. */
  undoable: boolean
  onChoose: (name: Marketplace["name"]) => void
  onUndo: () => void
  onAds: (ads: OffsiteAds) => void
  onTax: (text: string) => void
  onTaxBlur: () => void
  onRetry: () => void
}

/** Which marketplace the fees are for, and what Etsy's depend on. The fee boxes follow right after it. */
export function MarketplaceChoice({ market, answer, waiting, tax, undoable, controlClass, ...on }: MarketplaceProps & { controlClass: string }) {
  const etsy = market.name === "etsy"
  const said = etsy
    ? waiting
      ? "Getting Etsy's fees…"
      : market.failed
        ? null
        : "Etsy's fees are in the boxes below. The conversion fee and return rate are still yours to type."
    : undoable
      ? "Etsy's fees were taken out. Type your marketplace's fees below."
      : null
  return (
    <div className="col-span-full flex flex-col gap-3 border-t border-line pt-4 text-[13px] leading-[18px]">
      <ChoiceCards legend="Marketplace" name="marketplace" options={MARKETPLACES} value={market.name} onChange={on.onChoose} columns="min-[360px]:grid-cols-2" />
      <div role="status" className="flex flex-col gap-2 empty:hidden">
        {(said || undoable) && (
          <p className="text-ink-2">
            {said} {undoable && <LinkButton onClick={on.onUndo} ariaLabel="Undo the change of marketplace">Undo</LinkButton>}
          </p>
        )}
        {etsy && market.failed && !waiting && (
          <Warn>
            Etsy&apos;s fees could not be loaded. Type them yourself, or <LinkButton onClick={on.onRetry}>try again</LinkButton>.
          </Warn>
        )}
        {etsy && answer?.warnings.map((text) => <Warn key={text}>{text}</Warn>)}
      </div>
      {etsy && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <div className="flex flex-col gap-1">
              <label htmlFor="full-offsite-ads" className="font-medium text-ink-2">
                Offsite Ads fee
              </label>
              <select
                id="full-offsite-ads"
                value={market.ads}
                onChange={(event) => on.onAds(event.target.value as OffsiteAds)}
                aria-describedby="full-offsite-ads-message"
                className={cx(controlClass, "w-full")}
              >
                <option value="none">None</option>
                <option value="15">15%</option>
                <option value="12">12%, shops that reached 10,000 USD in a year</option>
              </select>
              <span id="full-offsite-ads-message" className="text-ink-3">
                Etsy charges it only when the buyer came from one of its ads on other sites.
              </span>
            </div>
            <TextInput
              id="full-tax-on-fees"
              numeric
              label="Tax on Etsy's fees"
              value={tax.shown}
              onChange={on.onTax}
              onBlur={on.onTaxBlur}
              error={tax.error ?? undefined}
              helper="Blank assumes your tax ID is on file with Etsy, so it adds no tax. If not, type the rate Etsy charges you. Needs a professional check."
              suffix="%"
            />
          </div>
          <div className="flex flex-col gap-1 text-ink-3">
            {answer && (
              <details>
                <summary className="cursor-pointer rounded-[4px] text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  Etsy fees, checked {longDate(answer.checkedOn)}. See the sources
                </summary>
                <ul className="flex list-disc flex-col gap-1.5 py-2 pl-5">
                  {answer.sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                        {source.title}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>{" "}
                      {source.pageDate ? `Page dated ${longDate(source.pageDate)}.` : "The page shows no date."}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p>MarginX is not connected with or endorsed by Etsy.</p>
          </div>
        </>
      )}
    </div>
  )
}

/** What an Offsite Ad does to this result: the profit with one, or what Etsy's cap does to the break-even price. */
export function OffsiteAdLine({ ads, data, loading }: { ads: OffsiteAds; data: OffsiteAdResponse | null; loading: boolean }) {
  return (
    <div role="status" className="flex flex-col gap-1.5 rounded-card border border-line bg-raised px-5 py-3 text-[13px] leading-[18px] text-ink-2">
      {ads !== "none" && (
        <>
          <p>This result counts Etsy&apos;s Offsite Ads fee.{loading && " Checking its cap…"}</p>
          {!data && !loading && <Warn>Etsy&apos;s cap on this fee could not be checked right now, so the break-even price may be wrong.</Warn>}
        </>
      )}
      {ads === "none" && (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span>Profit if the sale came from an Etsy Offsite Ad at 15%</span>
          {data?.profit && data.status ? (
            <span data-ad-profit className={cx("font-mono text-sm font-semibold tabular-nums", STATUS_TEXT[data.status])}>
              <FadeOnChange>{formatMoney(Number(data.profit), data.sellingCurrency)}</FadeOnChange>
            </span>
          ) : (
            <span className="text-ink-3">{loading ? "Calculating…" : "Not available right now"}</span>
          )}
        </p>
      )}
      {data?.notes.map((text) => (ads === "none" ? <p key={text}>{text}</p> : <Warn key={text}>{text}</Warn>))}
    </div>
  )
}
