import type { SVGProps } from "react"

/** Sidebar icon for Market Legends: a card with a star. */
export function LegendsNavIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className ?? "h-4 w-4 shrink-0"} {...props}>
      <rect x="5" y="3" width="14" height="18" rx="2.5" />
      <path d="M12 8.2l1.1 2.4 2.6.3-1.9 1.8.5 2.6L12 14l-2.3 1.3.5-2.6-1.9-1.8 2.6-.3z" />
    </svg>
  )
}
