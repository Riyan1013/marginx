/** Small SVG geometry helpers shared by the card art and the emblems. */

export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  // Rounded so server and browser render identical attributes (no hydration drift).
  return [Math.round((cx + r * Math.cos(a)) * 100) / 100, Math.round((cy + r * Math.sin(a)) * 100) / 100]
}

export const pt = ([x, y]: [number, number]) => `${x.toFixed(2)},${y.toFixed(2)}`

export function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
}

/** Light comes from the top left: 1 = facing the light, 0 = facing away. */
export function lightAt(deg: number): number {
  return (Math.cos(((deg - 225) * Math.PI) / 180) + 1) / 2
}

export function star(cx: number, cy: number, ro: number, ri: number, n: number, rot: number): string {
  const pts: string[] = []
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 === 0 ? ro : ri
    pts.push(pt(polar(cx, cy, r, rot - 90 + (k * 180) / n)))
  }
  return `M${pts.join(" L")} Z`
}

/** Rotate local points (x along the radius) about a centre. */
export function rotated(points: [number, number][], cx: number, cy: number, deg: number): [number, number][] {
  const a = (deg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return points.map(([x, y]) => [
    Math.round((cx + x * cos - y * sin) * 100) / 100,
    Math.round((cy + x * sin + y * cos) * 100) / 100,
  ])
}
