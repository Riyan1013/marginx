"use client"

/**
 * MarginX application frame: a sidebar on large screens, a compact top bar
 * with the same links on small screens, and the engine status in both.
 * The sidebar can be collapsed to an icon rail; the choice is remembered in
 * this browser (localStorage), and it starts expanded.
 */

import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"
import { type PointerEvent, type ReactNode, type SVGProps, useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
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
import { SidebarIcon, type SidebarIconName, playIcon } from "./sidebar-icons"
import { SidebarLight, Tones } from "./sidebar-light"
import { type TipTarget, useSidebarTip } from "./sidebar-tip"
import styles from "./sidebar.module.css"

type NavItem = {
  href: string
  label: string
  short: string
  icon: (props: SVGProps<SVGSVGElement>) => ReactNode
  /** The same icon for the sidebar, where it can move. */
  sidebarIcon: SidebarIconName
  /** Market Legends is a separate card world: it gets the gold treatment. */
  special?: boolean
}

const NAV: readonly NavItem[] = [
  { href: "/", label: "Dashboard", short: "Dashboard", icon: Icon.Grid, sidebarIcon: "dashboard" },
  { href: "/studio", label: "Scenario Studio", short: "Studio", icon: Icon.Tune, sidebarIcon: "studio" },
  ...(COST_MODEL_ENABLED ? [{ href: "/bulk", label: "Bulk check", short: "Bulk", icon: Icon.Rows, sidebarIcon: "bulk" } as const] : []),
  ...(LEGENDS_ENABLED
    ? [{ href: "/legends", label: "Market Legends", short: "Legends", icon: LegendsNavIcon, sidebarIcon: "legends", special: true } as const]
    : []),
  { href: "/analyses", label: "Saved analyses", short: "Saved", icon: Icon.Bookmark, sidebarIcon: "analyses" },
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

export function Logo({
  className,
  iconOnly = false,
  foldClassName,
  onOpening,
}: {
  className?: string
  iconOnly?: boolean
  /** For the sidebar: keeps the name in place with icon only, so it can fade while the sidebar folds. */
  foldClassName?: string
  onOpening?: (href: string, opening: boolean) => void
}) {
  return (
    <Link
      href="/"
      aria-label={iconOnly ? "MarginX dashboard" : "MarginX"}
      className={cx(
        "group/logo flex items-center gap-2.5 rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
    >
      {onOpening && <Opening href="/" onOpening={onOpening} />}
      <span className="relative grid place-items-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-gradient-to-br from-[#5b8def]/40 to-[#22c7b8]/30 blur-md transition-opacity duration-300 group-hover/logo:opacity-100 opacity-70"
        />
        <LogoMark className="relative transition-transform duration-300 group-hover/logo:rotate-[-6deg] group-hover/logo:scale-105 motion-reduce:transition-none" />
      </span>
      {(!iconOnly || foldClassName) && (
        <span
          aria-hidden="true"
          data-hidden={(foldClassName && iconOnly) || undefined}
          className={cx("text-[20px] font-bold leading-none tracking-[-0.04em] text-ink", foldClassName)}
        >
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

/** Tells the sidebar that this link is opening its page, so the light can leave at once. */
function Opening({ href, onOpening }: { href: string; onOpening: (href: string, opening: boolean) => void }) {
  const { pending } = useLinkStatus()
  useLayoutEffect(() => {
    if (!pending) return
    onOpening(href, true)
    return () => onOpening(href, false)
  }, [pending, href, onOpening])
  return null
}

function NavLink({
  item,
  active,
  lit,
  collapsed,
  tip,
  onOpening,
}: {
  item: NavItem
  /** This is the page being shown. */
  active: boolean
  /** The light is here, or on its way. */
  lit: boolean
  collapsed: boolean
  tip?: TipTarget
  onOpening: (href: string, opening: boolean) => void
}) {
  const { href, label, sidebarIcon, special } = item
  const icon = useRef<SVGSVGElement>(null)
  const spot = useRef<HTMLSpanElement>(null)
  const corner = useRef({ x: 0, y: 0 })

  const follow = (event: PointerEvent) => {
    if (!spot.current) return
    spot.current.style.transform = `translate(${event.clientX - corner.current.x}px, ${event.clientY - corner.current.y}px)`
  }

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      data-lit={lit || undefined}
      data-tone={special ? "gold" : "blue"}
      {...tip}
      onPointerEnter={(event) => {
        tip?.onPointerEnter(event)
        if (event.pointerType === "touch") return
        corner.current = event.currentTarget.getBoundingClientRect()
        follow(event)
        playIcon(sidebarIcon, icon.current)
      }}
      onPointerMove={follow}
      className={cx("group relative block h-11 rounded-[10px] text-sm font-medium", styles.item)}
    >
      <Opening href={href} onOpening={onOpening} />
      <span aria-hidden="true" className={styles.near}>
        <span ref={spot} className={styles.spot}>
          <Tones />
        </span>
      </span>
      <span className={styles.body}>
        <span
          className={cx(
            "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
            styles.tile,
            special
              ? cx("bg-gradient-to-br from-[#2a2212] to-raised", lit ? "border-transparent text-[#f3d98b]" : "border-[#e9c877]/25 text-[#e9c877] group-hover:border-[#e9c877]/50")
              : cx("bg-raised/60", lit ? "border-transparent text-[#8fb4ff]" : "border-line text-ink-3 group-hover:border-line-strong group-hover:text-ink-2"),
          )}
        >
          <span
            aria-hidden="true"
            className={cx("border", styles.lit, special ? "border-[#e9c877]/45 bg-[#2a2212]" : "border-accent/40 bg-accent-tint")}
          />
          <SidebarIcon name={sidebarIcon} ref={icon} />
        </span>
        <span
          data-hidden={collapsed || undefined}
          className={cx(
            "absolute left-[50px] flex items-center gap-[5px] whitespace-nowrap transition-colors",
            lit ? "text-ink" : "text-ink-2 group-hover:text-ink",
            styles.fades,
          )}
        >
          {label}
          {special && (
            <span
              className="rounded-full border px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.12em]"
              style={{ color: GOLD, borderColor: `${GOLD}4d`, background: `${GOLD}14` }}
            >
              Cards
            </span>
          )}
        </span>
      </span>
    </Link>
  )
}

const indexOf = (pathname: string | null) => (pathname === null ? -1 : NAV.findIndex((item) => isActive(pathname, item.href)))

function Sidebar({ pathname, cameFrom }: { pathname: string; cameFrom: string | null }) {
  const collapsed = useSidebarCollapsed()
  // Animate only a click, not the jump to a remembered state after a page load.
  const [animate, setAnimate] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const tip = useSidebarTip(sidebar, collapsed)
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar"

  // The light follows the click, before the page is there. It returns if the page never comes.
  const [opening, setOpening] = useState<string | null>(null)
  const onOpening = useCallback(
    (href: string, start: boolean) => setOpening((current) => (start ? href : current === href ? null : current)),
    [],
  )
  const lit = indexOf(opening ?? pathname)
  // Back from Market Legends, which hides the sidebar: the light returns from there.
  const [entry, setEntry] = useState(() => indexOf(cameFrom))
  if (lit < 0 && entry >= 0) setEntry(-1)
  const start = entry >= 0 ? entry : lit

  return (
    <aside
      ref={sidebar}
      id="app-sidebar"
      data-collapsed={collapsed || undefined}
      data-animate={animate || undefined}
      data-returning={entry >= 0 || undefined}
      className={cx(
        // Above the page, for the tooltips; below its full-screen layers.
        "sticky top-0 z-40 hidden h-screen shrink-0 flex-col border-r border-line lg:flex",
        "bg-gradient-to-b from-[#121827] via-surface to-[#0d1118]",
        styles.sidebar,
        collapsed ? "w-[68px]" : "w-60",
      )}
    >
      {/* Scrolls only when the window is too short for it. */}
      <div onScroll={tip.onScroll} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="relative flex min-h-full flex-col overflow-clip">
          {/* Soft light behind the logo. */}
          <span aria-hidden="true" className="pointer-events-none absolute -top-28 left-1/2 h-56 w-56 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
          <div className="relative h-[134px] shrink-0">
            <Logo
              iconOnly={collapsed}
              onOpening={onOpening}
              foldClassName={cx("whitespace-nowrap", styles.fades)}
              className={cx("absolute left-5 top-[21px]", styles.shift, collapsed && "w-[30px] -translate-x-[1.5px] -translate-y-px")}
            />
            <button
              type="button"
              {...tip.target(toggleLabel)}
              onClick={(event) => {
                setAnimate(true)
                setCollapsed(!collapsed)
                tip.hide()
                // Pressed with the keyboard: the focus stays here, so its tooltip appears.
                if (!collapsed && event.detail === 0) tip.show(event.currentTarget, "Expand sidebar")
                if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                  event.currentTarget.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], 260)
                }
              }}
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
              aria-controls="app-sidebar"
              title={collapsed ? undefined : toggleLabel}
              className={cx(
                "absolute flex h-8 w-8 items-center justify-center rounded-input text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink",
                collapsed ? "left-[17.5px] top-[62px]" : "right-3 top-5",
                styles.toggle,
              )}
            >
              <PanelIcon collapsed={collapsed} />
            </button>
            <p data-hidden={collapsed || undefined} className={cx("absolute left-[60px] top-[58px] whitespace-nowrap text-[10.5px] font-medium leading-4 tracking-[0.02em] text-ink-3", styles.fades)}>
              Cross-border financial intelligence
            </p>
            <div className={cx("absolute inset-x-4 top-[94px] h-px bg-gradient-to-r from-transparent via-line-strong to-transparent", styles.shift, collapsed && "translate-y-5")} />
            <p data-hidden={collapsed || undefined} className={cx("absolute left-[18px] top-[111px] text-[10px] font-semibold uppercase leading-[15px] tracking-[0.16em] text-ink-3", styles.fades)}>
              Workspace
            </p>
          </div>
          <nav aria-label="Main" className={cx("relative mx-3 flex shrink-0 flex-col gap-1", styles.shift, collapsed && "-translate-y-[3px]")}>
            {lit >= 0 && (
              <SidebarLight index={lit} from={start} gold={Boolean(NAV[lit].special)} fromGold={Boolean(NAV[start].special)} />
            )}
            {NAV.map((item, index) => (
              <NavLink
                key={item.href}
                item={item}
                active={isActive(pathname, item.href)}
                lit={index === lit}
                collapsed={collapsed}
                tip={tip.target(item.label)}
                onOpening={onOpening}
              />
            ))}
          </nav>
          <div className="relative mt-auto">
            <div data-hidden={collapsed || undefined} className={cx("bottom-0 left-0 flex w-[239px] flex-col gap-3 px-4 py-4", collapsed ? "absolute" : "relative", styles.fades)}>
              <div className="rounded-xl border border-line bg-raised/50 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
                <EngineIndicator />
              </div>
              <p className="px-1 text-[11px] leading-4 text-ink-3">Estimates from your inputs. Not financial, tax or legal advice.</p>
            </div>
            <div data-hidden={!collapsed || undefined} className={cx("bottom-0 left-0 py-4 pl-[29.5px]", collapsed ? "relative" : "absolute", styles.fades)}>
              <EngineIndicator compact />
            </div>
          </div>
        </div>
      </div>
      {tip.element}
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
  const [visit, setVisit] = useState<{ now: string; before: string | null }>({ now: pathname, before: null })
  if (visit.now !== pathname) setVisit({ now: pathname, before: visit.now })
  // Market Legends is a full-screen world with its own exit: no app frame there.
  if (LEGENDS_ENABLED && (pathname === "/legends" || pathname.startsWith("/legends/"))) {
    return <EngineStatusProvider>{children}</EngineStatusProvider>
  }
  return (
    <EngineStatusProvider>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <Sidebar pathname={pathname} cameFrom={visit.before} />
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
