/** A continuous strip on a physical support. Across is normalized so
 * resizing or replacing the support doesn't lose the chosen side. */
export function surfaceBand(width: number, radius: number, across = 0.5, inset = 0) {
  const edge = Math.min(width / 2, radius + 0.003)
  const travel = Math.max(0, width - 2 * edge)
  return {
    width,
    edge,
    travel,
    offset: edge + travel * Math.min(1, Math.max(0, across)),
    skin: surfaceContactOffset(radius, inset),
  }
}

/** Offset from real contact to centreline. Never lift the whole path for
 * a wider attachment and never bury its centre inside the host. */
export function surfaceContactOffset(radius: number, inset: number) {
  return Math.max(0, radius - Math.max(0, inset))
}

/** Signed position across a rectangular support with its underside excluded.
 * 0 is top centre. 1 is the upper edge, 1..2 travels around the corner,
 * 2..3 descends the side. Fractions survive changes to the host dimensions. */
export function openSectionPoint(width: number, height: number, position: number, radius: number) {
  const d = Math.min(3, Math.abs(position))
  const side = position < 0 ? -1 : 1
  const angle = (Math.min(1, Math.max(0, d - 1)) * Math.PI) / 2
  const nx = side * Math.sin(angle),
    ny = Math.cos(angle)
  const u = side * width * 0.5 * Math.min(d, 1)
  const v = -height * Math.max(0, d - 2)
  return { x: u + nx * radius, y: v + ny * radius, nx, ny, u, v }
}
