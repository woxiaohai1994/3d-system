import type { LightSettings, Vec3 } from './schema'

export type HeightScope = 'all' | 'edge' | 'range'
export function heightIndices(
  count: number,
  scope: HeightScope,
  start: number,
  end: number,
  closed: boolean,
) {
  if (scope === 'all') return Array.from({ length: count }, (_, i) => i)
  const a = Math.min(start, scope === 'edge' && !closed ? count - 2 : count - 1),
    b = Math.min(end, count - 1)
  if (scope === 'edge') return [a, (a + 1) % count]
  const length = closed ? (b - a + count) % count : Math.abs(a - b)
  return Array.from({ length: length + 1 }, (_, i) => (a + (!closed && b < a ? -i : i)) % count)
}

// Boundary anchors use wall/roof frames (Y up). Rebase both co-ordinates in
// the same operation so resolving a binding cannot apply the lift twice.
export function changeElevation(
  n: LightSettings,
  indices: number[],
  height: number,
  flatten = false,
) {
  const first = n.points[indices[0]!]!
  const dy = height - n.position[1] - first[1]
  const selected = new Set(indices)
  const offsets = n.points.map((p, i) =>
    !selected.has(i) ? 0 : flatten ? height - n.position[1] - p[1] : dy,
  )
  const shift = (p: Vec3, i: number): Vec3 => [p[0], p[1] + (offsets[i] ?? 0), p[2]]
  return {
    ...(n.boundary?.detached && selected.size === n.points.length && !flatten
      ? {
          boundary: {
            ...n.boundary,
            detached: n.boundary.detached.map((e) => ({ ...e, lift: e.lift + dy })),
          },
        }
      : {}),
    points: n.points.map(shift),
    anchors: n.anchors.map((a) =>
      !offsets[a.index]
        ? a
        : {
            ...a,
            attachment: undefined,
            localPosition: shift(a.localPosition, a.index),
            referencePosition: shift(a.referencePosition, a.index),
          },
    ),
  }
}
