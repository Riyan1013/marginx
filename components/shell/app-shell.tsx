"use client"

/**
 * MarginX application frame: a sidebar on large screens, a compact top bar
 * with the same links on small screens, and the engine status in both.
 * The sidebar can be collapsed to an icon rail; the choice is remembered in
 * this browser (localStorage), and it starts expanded.
 */

import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, type SVGProps, useState, useSyncExternalStore } from "react"
import { Icon, cx } from "@/components/studio/ui"
import { LegendsNavIcon } from "@/components/legends/nav-icon"
import { LEGENDS_ENABLED } from "@/lib/legends/config"
import {
  ENGINE_STATUS_DOT,
  ENGINE_STATUS_TEXT,
  EngineStatusProvider,
  useEngineStatus,
} from "./engine-status"

const NAV = [
  { href: "/", label: "Dashboard", short: "Dashboard", icon: Icon.Grid },
  { href: "/studio", label: "Scenario Studio", short: "Studio", icon: Icon.Tune },
  ...(LEGENDS_ENABLED ? [{ href: "/legends", label: "Market Legends", short: "Legends", icon: LegendsNavIcon }] : []),
  { href: "/analyses", label: "Saved analyses", short: "Saved", icon: Icon.Bookmark },
] as const

// ---------------------------------------------------------------- collapsed state

const COLLAPSED_KEY = "marginx.sidebarCollapsed"
const collapseListeners = new Set<() => void>()
let memoryCollapsed: boolean | null = null // used only when localStorage is unavailable

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "1"
  } catch {
    return false
  }
}

function subscribeCollapsed(listener: () => void): () => void {
  collapseListeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === COLLAPSED_KEY) listener()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    collapseListeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

function setCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0")
  } catch {
    // storage disabled: the toggle still works until the page reloads
    memoryCollapsed = collapsed
  }
  collapseListeners.forEach((listener) => listener())
}

function useSidebarCollapsed(): boolean {
  return useSyncExternalStore(
    subscribeCollapsed,
    () => memoryCollapsed ?? readCollapsed(),
    () => false, // server render and hydration: expanded
  )
}

function PanelIcon({ collapsed, ...props }: SVGProps<SVGSVGElement> & { collapsed: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
      <path d={collapsed ? "M13.5 10l2 2-2 2" : "M16 10l-2 2 2 2"} />
    </svg>
  )
}

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)
}

export function Logo({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={iconOnly ? "MarginX dashboard" : undefined}
      className={cx("flex items-center gap-2 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent", className)}
    >
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="6" fill="#162136" />
        <path d="M7 7L17 17M17 7L12.8 11.2M7 17L11.2 12.8" stroke="#5B8DEF" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      {!iconOnly && <span className="text-base font-semibold tracking-[-0.01em]">MarginX</span>}
    </Link>
  )
}

function EngineIndicator({ compact = false }: { compact?: boolean }) {
  const { status, recheck } = useEngineStatus()
  const text = ENGINE_STATUS_TEXT[status]
  return (
    <div role="status" title={compact ? text : undefined} className="flex items-center gap-2 text-[13px] text-ink-2">
      <span className={cx("inline-block h-2 w-2 shrink-0 rounded-full", ENGINE_STATUS_DOT[status])} aria-hidden="true" />
      <span className={cx(compact && "sr-only")}>{text}</span>
      {status === "offline" && !compact && (
        <button
          type="button"
          onClick={recheck}
          className="ml-auto rounded-input px-2 py-1 text-[12px] font-medium text-accent hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Retry
        </button>
      )}
    </div>
  )
}

function Sidebar({ pathname }: { pathname: string }) {
  const collapsed = useSidebarCollapsed()
  // Animate only a click, not the jump to a remembered state after a page load.
  const [animate, setAnimate] = useState(false)
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar"
  const toggle = (
    <button
      type="button"
      onClick={() => {
        setAnimate(true)
        setCollapsed(!collapsed)
      }}
      aria-label={toggleLabel}
      aria-expanded={!collapsed}
      aria-controls="app-sidebar"
      title={toggleLabel}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-input text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <PanelIcon collapsed={collapsed} />
    </button>
  )

  return (
    <aside
      id="app-sidebar"
      className={cx(
        "sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-line bg-surface lg:flex",
        animate && "transition-[width] duration-200 ease-out",
        collapsed ? "w-[68px]" : "w-60",
      )}
    >
      {collapsed ? (
        <div className="flex flex-col items-center gap-3 pb-6 pt-5">
          <Logo iconOnly />
          {toggle}
        </div>
      ) : (
        <div className="px-5 pb-6 pt-5">
          <div className="flex items-center justify-between gap-2">
            <Logo />
            <span className="-mr-2">{toggle}</span>
          </div>
          <p className="mt-1 whitespace-nowrap pl-[34px] text-[11px] leading-4 text-ink-3">Cross-border financial intelligence</p>
        </div>
      )}
      <nav aria-label="Main" className="flex flex-col gap-1 px-3">
        {NAV.map(({ href, label, icon: NavIcon }) => {
          const active = isActive(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? label : undefined}
              title={collapsed ? label : undefined}
              className={cx(
                "flex items-center gap-3 rounded-input py-2.5 text-sm font-medium transition-colors duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                collapsed ? "justify-center px-0" : "px-3",
                active ? "bg-accent-tint text-ink" : "text-ink-2 hover:bg-raised hover:text-ink",
              )}
            >
              <NavIcon className={cx("h-[18px] w-[18px] shrink-0", active ? "text-accent" : "text-ink-3")} />
              {!collapsed && <span className="whitespace-nowrap">{label}</span>}
            </Link>
          )
        })}
      </nav>
      <div className={cx("mt-auto flex flex-col gap-3 border-t border-line py-4", collapsed ? "items-center px-0" : "px-5")}>
        <EngineIndicator compact={collapsed} />
        {!collapsed && (
          <p className="text-[11px] leading-4 text-ink-3">Estimates from your inputs. Not financial, tax or legal advice.</p>
        )}
      </div>
    </aside>
  )
}

function MobileHeader({ pathname }: { pathname: string }) {
  return (
    <header className="flex flex-col gap-3 border-b border-line bg-surface px-4 pb-3 pt-3 lg:hidden">
      <div className="flex items-center justify-between">
        <Logo />
        <EngineIndicator compact />
      </div>
      <nav aria-label="Main" className="flex gap-1">
        {NAV.map(({ href, short, icon: NavIcon }) => {
          const active = isActive(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex flex-1 items-center justify-center gap-2 rounded-input px-2 py-2 text-[13px] font-medium",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active ? "bg-accent-tint text-ink" : "text-ink-2 hover:bg-raised",
              )}
            >
              <NavIcon className={cx("h-4 w-4", active ? "text-accent" : "text-ink-3")} />
              {short}
            </Link>
          )
        })}
      </nav>
    </header>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // Market Legends is a full-screen world with its own exit: no app frame there.
  if (LEGENDS_ENABLED && (pathname === "/legends" || pathname.startsWith("/legends/"))) {
    return <EngineStatusProvider>{children}</EngineStatusProvider>
  }
  return (
    <EngineStatusProvider>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <Sidebar pathname={pathname} />
        <MobileHeader pathname={pathname} />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </EngineStatusProvider>
  )
}

/** Standard page header used by the non-Studio pages. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
