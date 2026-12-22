"use client"

/**
 * The Market Legends world: its own full-screen frame with a clear exit back
 * to MarginX, the section links, and the engine (forge) status. Entering plays
 * a 600 ms portal transition (CSS only) and wakes the backend, which may be
 * asleep on a free host.
 */

import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, useEffect } from "react"
import { useEngineStatus } from "@/components/shell/engine-status"
import { cinzel } from "@/lib/legends/fonts"
import "../legends.css"
import "./world.css"

const LINKS = [
  { href: "/legends", label: "Home" },
  { href: "/legends/forge", label: "Forge" },
  { href: "/legends/collection", label: "Collection" },
] as const

const STATUS_TEXT = {
  checking: "Reaching the forge…",
  waking: "Waking the forge…",
  online: "Forge ready",
  offline: "Forge offline",
} as const

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/legends") return pathname === "/legends"
  if (href === "/legends/collection") return pathname.startsWith("/legends/collection") || pathname.startsWith("/legends/card/")
  return pathname.startsWith(href)
}

export function LegendsWorld({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { status, recheck } = useEngineStatus()

  // Wake the backend on entry (a sleeping host starts while the user looks around).
  useEffect(() => {
    recheck()
  }, [recheck])

  return (
    <div className={`${cinzel.variable} lg-root lgw`}>
      <div className="lgw-portal" aria-hidden="true" />
      <div className="lgw-enter">
        <header className="lgw-header">
          <Link href="/" className="lgw-exit" aria-label="Exit Market Legends and return to MarginX">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            MarginX
          </Link>
          <nav className="lgw-nav" aria-label="Market Legends">
            {LINKS.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={isCurrent(pathname, href) ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="lgw-status" role="status">
            <span className={`lgw-dot is-${status === "checking" ? "waking" : status}`} aria-hidden="true" />
            <span className="lgw-status-text">{STATUS_TEXT[status]}</span>
            <span className="sr-only">{status === "offline" ? "The MarginX engine can't be reached." : ""}</span>
            {status === "offline" && (
              <button type="button" className="lgw-link text-[12px]" onClick={recheck}>
                Retry
              </button>
            )}
          </div>
        </header>
        <div className="lgw-main">{children}</div>
        <footer className="px-5 pb-8 text-center">
          <p className="lgw-small">Market Legends · Cards are based on projected figures. Not financial advice.</p>
        </footer>
      </div>
    </div>
  )
}
