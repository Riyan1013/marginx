"use client"

/**
 * MarginX application frame: a sidebar on large screens, a compact top bar
 * with the same links on small screens, and the engine status in both.
 * The sidebar can be collapsed to an icon rail; the choice is remembered in
 * this browser (localStorage), and it starts expanded.
 */

import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, type SVGProps, useId, useState, useSyncExternalStore } from "react"
import { Icon, cx } from "@/components/studio/ui"
import { LegendsNavIcon } from "@/components/legends/nav-icon"
import { COST_MODEL_ENABLED } from "@/lib/costmodel/config"
import { LEGENDS_ENABLED } from "@/lib/legends/config"
import {
  ENGINE_STATUS_DOT,
  ENGINE_STATUS_TEXT,
  EngineStatusProvider,
  useEngineStatus,
} from "./engine-status"

type NavItem = {
  href: string
  label: string
  short: string
  icon: (props: SVGProps<SVGSVGElement>) => ReactNode
  /** Market Legends is a separate card world: it gets the gold treatment. */
  special?: boolean
}

const NAV: readonly NavItem[] = [
  { href: "/", label: "Dashboard", short: "Dashboard", icon: Icon.Grid },
  { href: "/studio", label: "Scenario Studio", short: "Studio", icon: Icon.Tune },
  ...(COST_MODEL_ENABLED ? [{ href: "/bulk", label: "Bulk check", short: "Bulk", icon: Icon.Rows }] : []),
  ...(LEGENDS_ENABLED
    ? [{ href: "/legends", label: "Market Legends", short: "Legends", icon: LegendsNavIcon, special: true }]
    : []),
  { href: "/analyses", label: "Saved analyses", short: "Saved", icon: Icon.Bookmark },
]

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

/**
 * The MarginX mark: an X woven from two strokes. The blue-violet stroke is the
 * market you buy in; the teal-green stroke rises to an arrow, the margin you
 * keep. Where they cross, the rising stroke passes over the other.
 */
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  const id = `mx${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cx("shrink-0", className)}>
      <defs>
        <linearGradient id={`${id}-a`} x1="6" y1="6" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7DA8FF" />
          <stop offset="1" stopColor="#8B6CF6" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="7" y1="25" x2="25" y2="7" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22C7B8" />
          <stop offset="1" stopColor="#4ADE80" />
        </linearGradient>
        {/* Cut a gap in the first stroke where the rising stroke crosses it. */}
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
          <rect width="32" height="32" fill="#fff" />
          <path d="M7.5 24.5L24.5 7.5" stroke="#000" strokeWidth="8.6" strokeLinecap="round" />
        </mask>
      </defs>
      <path d="M7.5 7.5L24.5 24.5" stroke={`url(#${id}-a)`} strokeWidth="4.6" strokeLinecap="round" mask={`url(#${id}-m)`} />
      <path
        d="M7.5 24.5L24.5 7.5M24.5 7.5H18M24.5 7.5V14"
        stroke={`url(#${id}-b)`}
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Logo({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={iconOnly ? "MarginX dashboard" : "MarginX"}
      className={cx(
        "group/logo flex items-center gap-2.5 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
    >
      <span className="relative grid place-items-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-gradient-to-br from-[#5b8def]/40 to-[#22c7b8]/30 blur-md transition-opacity duration-300 group-hover/logo:opacity-100 opacity-70"
        />
        <LogoMark className="relative transition-transform duration-300 group-hover/logo:rotate-[-6deg] group-hover/logo:scale-105 motion-reduce:transition-none" />
      </span>
      {!iconOnly && (
        <span aria-hidden="true" className="text-[20px] font-bold leading-none tracking-[-0.04em] text-ink">
          Margin
          <span className="bg-gradient-to-br from-[#8fb4ff] via-[#8b7cf6] to-[#4ade80] bg-clip-text text-transparent">X</span>
        </span>
      )}
    </Link>
  )
}

function EngineIndicator({ compact = false }: { compact?: boolean }) {
  const { status, recheck } = useEngineStatus()
  const text = ENGINE_STATUS_TEXT[status]
  return (
    <div role="status" title={compact ? text : undefined} className="flex items-center gap-2.5 text-[13px] text-ink-2">
      <span
        className={cx(
          "inline-block h-2 w-2 shrink-0 rounded-full",
          ENGINE_STATUS_DOT[status],
          status === "online" && "shadow-[0_0_0_4px_rgba(52,211,153,0.14),0_0_10px_rgba(52,211,153,0.6)]",
        )}
        aria-hidden="true"
      />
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

const GOLD = "#e9c877"

function NavLink({ item, active, collapsed }: { item: NavItem; active: boolean; collapsed: boolean }) {
  const { href, label, icon: NavIcon, special } = item
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={cx(
        "group relative flex items-center gap-3 rounded-[10px] py-1.5 text-sm font-medium transition-colors duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        collapsed ? "justify-center px-0" : "px-1.5",
        active
          ? special
            ? "bg-gradient-to-r from-[#e9c877]/[0.14] via-[#e9c877]/[0.05] to-transparent text-ink"
            : "bg-gradient-to-r from-accent/[0.18] via-accent/[0.06] to-transparent text-ink"
          : "text-ink-2 hover:bg-raised/70 hover:text-ink",
      )}
    >
      {active && (
        <span
          aria-hidden="true"
          className={cx(
            "absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full",
            special ? "bg-[#e9c877] shadow-[0_0_12px_rgba(233,200,119,0.8)]" : "bg-accent shadow-[0_0_12px_rgba(91,141,239,0.8)]",
          )}
        />
      )}
      <span
        className={cx(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150",
          special
            ? active
              ? "border-[#e9c877]/45 bg-[#2a2212] text-[#f3d98b] shadow-[0_0_16px_-4px_rgba(233,200,119,0.7)]"
              : "border-[#e9c877]/25 bg-gradient-to-br from-[#2a2212] to-raised text-[#e9c877] group-hover:border-[#e9c877]/50"
            : active
              ? "border-accent/35 bg-accent-tint text-accent shadow-[0_0_16px_-4px_rgba(91,141,239,0.7)]"
              : "border-line bg-raised/60 text-ink-3 group-hover:border-line-strong group-hover:text-ink-2",
        )}
      >
        <NavIcon className="h-[17px] w-[17px]" />
      </span>
      {!collapsed && <span className="whitespace-nowrap">{label}</span>}
      {!collapsed && special && (
        <span
          className="ml-auto mr-1 rounded-full border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.12em]"
          style={{ color: GOLD, borderColor: `${GOLD}4d`, background: `${GOLD}14` }}
        >
          Cards
        </span>
      )}
    </Link>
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
        "sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-line lg:flex",
        "bg-gradient-to-b from-[#121827] via-surface to-[#0d1118]",
        animate && "transition-[width] duration-200 ease-out",
        collapsed ? "w-[68px]" : "w-60",
      )}
    >
      {/* Soft light behind the logo. */}
      <span aria-hidden="true" className="pointer-events-none absolute -top-28 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
      {collapsed ? (
        <div className="relative flex flex-col items-center gap-3 pb-5 pt-5">
          <Logo iconOnly />
          {toggle}
        </div>
      ) : (
        <div className="relative px-5 pb-5 pt-5">
          <div className="flex items-center justify-between gap-2">
            <Logo />
            <span className="-mr-2">{toggle}</span>
          </div>
          <p className="mt-1.5 whitespace-nowrap pl-10 text-[10.5px] font-medium leading-4 tracking-[0.02em] text-ink-3">Cross-border financial intelligence</p>
        </div>
      )}
      <div className={cx("relative mx-4 mb-4 h-px bg-gradient-to-r from-transparent via-line-strong to-transparent", collapsed && "mx-3")} />
      <nav aria-label="Main" className="relative flex flex-col gap-1 px-3">
        {!collapsed && <p className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-3">Workspace</p>}
        {NAV.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} collapsed={collapsed} />
        ))}
      </nav>
      <div className={cx("relative mt-auto flex flex-col gap-3 py-4", collapsed ? "items-center px-0" : "px-4")}>
        {collapsed ? (
          <EngineIndicator compact />
        ) : (
          <>
            <div className="rounded-xl border border-line bg-raised/50 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <EngineIndicator />
            </div>
            <p className="px-1 text-[11px] leading-4 text-ink-3">Estimates from your inputs. Not financial, tax or legal advice.</p>
          </>
        )}
      </div>
    </aside>
  )
}

function MobileHeader({ pathname }: { pathname: string }) {
  return (
    <header className="flex flex-col gap-3 border-b border-line bg-gradient-to-b from-[#121827] to-surface px-4 pb-3 pt-3 lg:hidden">
      <div className="flex items-center justify-between">
        <Logo />
        <EngineIndicator compact />
      </div>
      <nav aria-label="Main" className="flex gap-1 rounded-xl border border-line bg-canvas/60 p-1">
        {/* Below 520 px the five links do not fit side by side with their icons: the icon goes on top. */}
        {NAV.map(({ href, short, icon: NavIcon, special }) => {
          const active = isActive(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-xs font-medium transition-colors duration-150",
                "min-[520px]:min-w-auto min-[520px]:flex-row min-[520px]:gap-1.5 min-[520px]:px-1.5 min-[520px]:py-2 min-[520px]:text-[13px]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active
                  ? special
                    ? "bg-[#2a2212] text-[#f3e2b4] shadow-[inset_0_0_0_1px_rgba(233,200,119,0.35)]"
                    : "bg-accent-tint text-ink shadow-[inset_0_0_0_1px_rgba(91,141,239,0.35)]"
                  : "text-ink-2 hover:bg-raised",
              )}
            >
              <NavIcon className={cx("h-4 w-4 shrink-0", special ? "text-[#e9c877]" : active ? "text-accent" : "text-ink-3")} />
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
