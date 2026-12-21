import type { AnyNode } from '@pascal-app/core'
import { type Boundary, type EaveEdits, previewEave } from './boundary-layout'
import { hasDrops } from './drop-path'
import { makeLayout, pathGaps } from './layout'
import type { roofRuns } from './roof-perimeter'
import type { LightSettings } from './schema'

type Scene = Readonly<Record<string, AnyNode>>
type Part = { length: number; intervals: [number, number][] }

// Ask the same elevated loop that "All edges" would install. A single-side
// draft alone cannot tell whether the far side is behind a partition.
export function eaveChoices(
  nodes: Scene,
  id: string,
  runs: ReturnType<typeof roofRuns>,
  settings: LightSettings,
  edits?: EaveEdits,
) {
  const boundary = settings.boundary!
  const loop = previewEave(nodes, id, { ...boundary, range: 'loop' }, settings, edits)
  const ring = { ...settings, ...loop.path, skippedSpans: loop.skippedSpans }
  const points = [...ring.points, ring.points[0]!]
  const cuts = pathGaps(ring, points, nodes)
  const parts: Part[] = runs.map(() => ({ length: 0, intervals: [] }))
  const byKey = new Map(runs.map((r, i) => [r.key, i]))
  const stations = [...loop.stations, loop.keys.length]
  for (let i = 0; i < points.length - 1; i++) {
    const start = stations[i]!,
      end = stations[i + 1]!
    const index = byKey.get(loop.keys[Math.floor(start)]!)
    if (index === undefined) continue
    const part = parts[index]!
    const a = points[i]!,
      b = points[i + 1]!
    part.length += Math.hypot(b[0] - a[0], b[2] - a[2])
    const at = (t: number) => start - Math.floor(start) + t * (end - start)
    const append = (lo: number, hi: number) => {
      if (hi - lo < 1e-6) return
      const last = part.intervals.at(-1)
      if (last && Math.abs(last[1] - at(lo)) < 1e-6) last[1] = at(hi)
      else part.intervals.push([at(lo), at(hi)])
    }
    let from = 0
    for (const [lo, hi] of cuts.get(i) ?? []) {
      append(from, lo)
      from = Math.max(from, hi)
    }
    append(from, 1)
  }
  // A sliver of exposed wire at a join may not fit even one lamp. Check
  // each fragment at its own interior point, not at the whole edge's centre.
  for (const [edge, part] of parts.entries()) {
    part.intervals = part.intervals.filter(([lo, hi]) => {
      const { path, skippedSpans } = previewEave(
        nodes,
        id,
        { ...boundary, range: 'edge', edge, contact: (lo + hi) / 2 },
        settings,
        edits,
      )
      if (path.boundary.edge !== edge) return false
      const layout = makeLayout({ ...settings, ...path, skippedSpans }, nodes)
      return layout.bulbs.length > 0 && !layout.bulbs.some((b) => b.clip?.issue)
    })
  }
  return parts
}

export function nextEave(parts: Part[], settings: LightSettings): Partial<Boundary> | undefined {
  const boundary = settings.boundary!
  const step = hasDrops(settings) ? settings.dropSpacing : settings.spacing
  for (let offset = 1; offset < parts.length; offset++) {
    const edge = (boundary.edge + offset) % parts.length
    const part = parts[edge]!
    const best = part.intervals.reduce<[number, number] | undefined>(
      (a, b) => (!a || b[1] - b[0] > a[1] - a[0] ? b : a),
      undefined,
    )
    if (!best) continue
    const [lo, hi] = best
    // Tiny corner remnants stay clickable, but cycling is for whole sides.
    if (hi - lo < 1 - 1e-6 && (hi - lo) * part.length < step) continue
    return { range: 'edge', edge, contact: (lo + hi) / 2 }
  }
}
