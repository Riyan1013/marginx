import type { ReactNode, Ref } from "react"

/**
 * The sidebar's icons, drawn like the shared ones but in loose parts, so each
 * can make one small movement of its own on hover.
 */

export type SidebarIconName = "dashboard" | "studio" | "bulk" | "legends" | "analyses"

type Move = { part: string; to: Keyframe[]; ms: number }

const there = (transform: string): Keyframe[] => [{ transform: "none" }, { transform, offset: 0.45 }, { transform: "none" }]

const ICONS: Record<SidebarIconName, { draw: ReactNode; moves: Move[] }> = {
  // Each tile takes the place of the next one.
  dashboard: {
    draw: (
      <>
        <rect data-part="a" x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect data-part="b" x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect data-part="d" x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect data-part="c" x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </>
    ),
    moves: [
      { part: "a", to: [{ transform: "none" }, { transform: "translate(9.5px, 0)" }], ms: 420 },
      { part: "b", to: [{ transform: "none" }, { transform: "translate(0, 9.5px)" }], ms: 420 },
      { part: "c", to: [{ transform: "none" }, { transform: "translate(-9.5px, 0)" }], ms: 420 },
      { part: "d", to: [{ transform: "none" }, { transform: "translate(0, -9.5px)" }], ms: 420 },
    ],
  },
  // The knobs slide towards each other and back; the lines follow them.
  studio: {
    draw: (
      <>
        <path data-part="top-line" d="M4 7h10" style={{ transformOrigin: "4px 7px" }} />
        <path d="M18 7h2" />
        <path data-part="top" d="M18 7h2" />
        <circle data-part="top" cx="16" cy="7" r="2" />
        <path d="M4 17h4" />
        <path data-part="bottom" d="M4 17h4" />
        <path data-part="bottom-line" d="M12 17h8" style={{ transformOrigin: "20px 17px" }} />
        <circle data-part="bottom" cx="10" cy="17" r="2" />
      </>
    ),
    moves: [
      { part: "top", to: there("translate(-4px, 0)"), ms: 520 },
      { part: "top-line", to: there("scale(0.6, 1)"), ms: 520 },
      { part: "bottom", to: there("translate(4px, 0)"), ms: 520 },
      { part: "bottom-line", to: there("scale(0.5, 1)"), ms: 520 },
    ],
  },
  // The rows move on by one.
  bulk: {
    draw: (
      <>
        <rect x="4" y="4.5" width="16" height="15" rx="2" />
        <path d="M10 9.5v10" />
        <path data-part="new" d="M4 4.5h16" opacity="0" />
        <path data-part="row" d="M4 9.5h16" />
        <path data-part="last" d="M4 14.5h16" />
      </>
    ),
    moves: [
      { part: "new", to: [{ transform: "none", opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "translate(0, 5px)", opacity: 1 }], ms: 440 },
      { part: "row", to: [{ transform: "none" }, { transform: "translate(0, 5px)" }], ms: 440 },
      { part: "last", to: [{ transform: "none", opacity: 1 }, { opacity: 1, offset: 0.5 }, { transform: "translate(0, 5px)", opacity: 0 }], ms: 440 },
    ],
  },
  // The card turns a little, as if held up to the light.
  legends: {
    draw: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2.5" />
        <path d="M12 8.2l1.1 2.4 2.6.3-1.9 1.8.5 2.6L12 14l-2.3 1.3.5-2.6-1.9-1.8 2.6-.3z" />
      </>
    ),
    moves: [{ part: "icon", to: there("perspective(60px) rotateY(-32deg) rotate(-7deg)"), ms: 560 }],
  },
  analyses: {
    draw: <path data-part="mark" d="M7 4h10v16l-5-3.5L7 20V4Z" />,
    moves: [{ part: "mark", to: there("translate(0, 2.5px)"), ms: 400 }],
  },
}

export function SidebarIcon({ name, ref }: { name: SidebarIconName; ref: Ref<SVGSVGElement> }) {
  return (
    <svg
      ref={ref}
      data-part="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="relative h-[17px] w-[17px] shrink-0"
    >
      {ICONS[name].draw}
    </svg>
  )
}

/** Plays the icon's movement once. One that is still playing is left to finish. */
export function playIcon(name: SidebarIconName, icon: SVGSVGElement | null) {
  if (!icon || icon.getAnimations({ subtree: true }).length > 0) return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const { part, to, ms } of ICONS[name].moves) {
    const parts = part === "icon" ? [icon] : icon.querySelectorAll(`[data-part="${part}"]`)
    parts.forEach((element) => element.animate(to, { duration: ms, easing: "cubic-bezier(0.4, 0, 0.2, 1)" }))
  }
}
