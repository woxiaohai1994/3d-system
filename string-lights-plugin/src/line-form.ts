import {
  interpolatePathPoint,
  locatePathDistance,
  pathLengths,
  pathPointDistance,
  sampleBezierSpan,
} from '@pascal-app/core'
import { Vector3 } from 'three'
import type { LightSettings, Vec3 } from './schema'

export type LineForm = NonNullable<LightSettings['lineForm']>
export type Knot = NonNullable<LineForm['knots']>[number]
export const straightForm: LineForm = {
  kind: 'straight',
  count: 4,
  depth: 0.15,
  snap: true,
  from: 0,
  to: 1,
}

export function formAllowed(n: LightSettings) {
  return (
    n.mode === 'path' &&
    !n.foliage &&
    !n.winding &&
    !n.canopy &&
    !n.mountsAtPoints &&
    !n.blend &&
    (n.fixture === 'strand' || n.fixture === 'clip')
  )
}

export function nearestStation(list: number[], t: number) {
  if (!list.length) return t
  const { end, fraction } = locatePathDistance(list, t)
  return list[fraction < 0.5 ? Math.max(0, end - 1) : end]!
}

export function lineRange(n: LightSettings, form: LineForm) {
  if (n.closed || n.points.length !== 2 || n.frameRange || n.railSeat || n.boundary)
    return { from: 0, to: 1, sites: [] as number[] }
  let { from, to } = form
  const stations = form.snap ? n.lineStations : undefined
  if (!stations) return { from, to, sites: [] as number[] }
  from = nearestStation(stations, from)
  to = nearestStation(stations, to)
  if (to <= from) {
    const index = Math.min(stations.length - 2, stations.indexOf(from))
    from = stations[index]!
    to = stations[index + 1]!
  }
  return {
    from,
    to,
    sites: stations.filter((v) => v >= from && v <= to).map((v) => (v - from) / (to - from)),
  }
}

export function maxRepeats(kind: LineForm['kind'], sites: number[]) {
  if (!sites.length) return 64
  const intervals = sites.length - 1
  const max = kind === 'wave' ? (intervals - 1) / 2 : kind === 'zigzag' ? intervals / 2 : intervals
  return Math.max(1, Math.min(64, Math.floor(max)))
}

export function profileKnots(form: LineForm, sites: number[]): Knot[] {
  const { kind, depth } = form
  const count = Math.min(form.count, maxRepeats(kind, sites))
  // Reserve at least one distinct station per remaining support. Nearest
  // distance alone can select the same post twice on an uneven row.
  const fixed = (i: number, divisions: number) =>
    sites.length > divisions
      ? sites[Math.round((i * (sites.length - 1)) / divisions)]!
      : i / divisions
  const start = { t: 0, y: 0 },
    end = { t: 1, y: 0 }
  if (kind === 'straight') return [start, end]
  if (form.knots) return form.knots
  if (kind === 'wave') {
    const knots = [start]
    for (let i = 0; i < count * 2; i++) {
      const ideal = (i + 0.5) / (2 * count)
      const t =
        sites.length >= count * 2 + 2
          ? sites[
              Math.max(
                i + 1,
                Math.min(
                  sites.length - 1 - (2 * count - i),
                  Math.round(ideal * (sites.length - 1)),
                ),
              )
            ]!
          : ideal
      knots.push({ t, y: i % 2 ? -depth : depth })
    }
    return [...knots, end]
  }
  const result = [start]
  const spans = kind === 'drape' ? 1 : count
  for (let i = 1; i <= spans; i++) {
    const x = result.at(-1)!.t
    const t = fixed(i, spans)
    const middle = (t + x) * 0.5
    const low = kind === 'zigzag' ? fixed(2 * i - 1, 2 * spans) : middle
    result.push({ t: low > x && low < t ? low : middle, y: -depth }, { t, y: 0 })
  }
  return result
}

export function customProfile(form: LineForm, sites: number[]): LineForm {
  const source = form.kind === 'straight' ? { ...form, kind: 'swag' as const, count: 2 } : form
  return { ...form, kind: 'custom', knots: profileKnots(source, sites) }
}

// Flatten the tangent only near the support. A soft fold retains the long
// straight sides of a zigzag and the parabolic belly of a hanging span.
function rise(x: number, kind: LineForm['kind']) {
  if (kind === 'zigzag') {
    const r = 0.16
    const edge = (t: number) => (t < r ? (t * t) / (2 * r) : t - r / 2)
    return x < 0.5 ? edge(x) / (1 - r) : 1 - edge(1 - x) / (1 - r)
  }
  if (kind === 'wave' || kind === 'custom') return (1 - Math.cos(x * Math.PI)) * 0.5
  const r = 0.18
  const u = x < r ? (x * x * (2 * r - x)) / (r * r) : x
  return 1 - (1 - u) ** 2
}

export function profileHeight(form: LineForm, a: Knot, b: Knot, x: number) {
  if (form.kind === 'straight') return 0
  if (form.kind === 'wave') {
    if (a.t === 0) return b.y * Math.sin(x * Math.PI * 0.5)
    if (b.t === 1) return a.y * Math.cos(x * Math.PI * 0.5)
  }
  const u = a.y > b.y ? rise(x, form.kind) : 1 - rise(1 - x, form.kind)
  return a.y + (b.y - a.y) * u
}

type Trace = { base: Vec3[]; positions: number[] }
// Structural openings are indexed on the original guide, before sampling.
export const formTraces = new WeakMap<Vec3[], Trace>()

export function shapeCable(n: LightSettings, base: Vec3[], spans?: number[]) {
  const form = n.lineForm
  if (!form || !formAllowed(n) || base.length < 2) return base
  const { from, to, sites } = lineRange(n, form)
  const lengths = pathLengths(base, pathPointDistance),
    total = lengths.at(-1)!
  if (total < 1e-7) return base
  const result: Vec3[] = [],
    positions: number[] = [],
    indices = spans?.splice(0)
  const emit = (d: number, dy: number) => {
    const { end, fraction } = locatePathDistance(lengths, d)
    const p = interpolatePathPoint(base[end - 1]!, base[end]!, fraction)
    p[1] += dy
    if (result.length) {
      if (pathPointDistance(result.at(-1)!, p) < 1e-7) return
      spans?.push(indices![end - 1]!)
    }
    result.push(p)
    positions.push(end - 1 + fraction)
  }
  // Restart on corners and vertical returns, never cut diagonally through a turn.
  // A hand-placed support pins the wire even if the two spans nearly align.
  // Samples along a fitted rail or outline are not separate supports.
  const pin = !n.quickMount && !n.boundary && !n.frameSeat && !n.modelPart && !n.lightZone
  let support = 1
  const breaks = [from * total]
  let lastVertical = false
  const prev = new Vector3(),
    dir = new Vector3()
  const vertical: boolean[] = []
  for (let i = 1; i < base.length; i++) {
    dir
      .set(...base[i]!)
      .sub(new Vector3(...base[i - 1]!))
      .normalize()
    const steep = Math.abs(dir.y) > 0.96
    const cut = lengths[i - 1]!
    const pinned =
      pin &&
      i > 1 &&
      support < n.points.length &&
      pathPointDistance(n.points[support]!, base[i - 1]!) < 1e-7
    if (pinned) support++
    if (
      i > 1 &&
      cut > breaks.at(-1)! + 1e-7 &&
      cut < to * total - 1e-7 &&
      (pinned || steep !== lastVertical || prev.dot(dir) < 0.91)
    ) {
      breaks.push(cut)
      vertical.push(lastVertical)
    }
    prev.copy(dir)
    lastVertical = steep
  }
  breaks.push(to * total)
  vertical.push(lastVertical)
  const knots = profileKnots(form, sites)
  const steps = Math.min(
    24,
    Math.max(4, Math.floor(12000 / Math.max(1, (breaks.length - 1) * (knots.length - 1)))),
  )
  let edge = 1
  emit(breaks[0]!, 0)
  for (let b = 1; b < breaks.length; b++) {
    const origin = breaks[b - 1]!,
      len = breaks[b]! - origin
    const keys = vertical[b - 1]
      ? [
          { t: 0, y: 0 },
          { t: 1, y: 0 },
        ]
      : knots
    for (let k = 1; k < keys.length; k++) {
      const a = keys[k - 1]!,
        z = keys[k]!,
        x = origin + a.t * len,
        w = (z.t - a.t) * len
      const samples = a.y === z.y ? 1 : steps
      for (let j = 1; j <= samples; j++) {
        const d = x + (w * j) / samples
        while (edge < base.length && lengths[edge]! <= d + 1e-8) {
          const knot = lengths[edge++]!
          if (knot > x && knot < d - 1e-8) emit(knot, profileHeight(form, a, z, (knot - x) / w))
        }
        emit(d, profileHeight(form, a, z, j / samples))
      }
    }
  }
  if (n.boundary) formTraces.set(result, { base, positions })
  return result
}

// Replace sharp joins by short tangent-matched cubics. Keep the bend small
// enough to stay seated on trim, even when the neighbouring span is short.
export function softenWire(points: Vec3[], radius: number) {
  if (points.length < 3) return points
  const loop = pathPointDistance(points[0]!, points.at(-1)!) < 1e-6
  const out: Vec3[] = []
  for (let i = 0; i < points.length - (loop ? 1 : 0); i++) {
    const p = points[i]!,
      a = points[i - 1] ?? (loop ? points.at(-2) : undefined),
      b = points[i + 1]
    if (!a || !b) {
      out.push(p)
      continue
    }
    const u = new Vector3(...a).sub(new Vector3(...p)),
      v = new Vector3(...b).sub(new Vector3(...p))
    const r = Math.min(radius, u.length() * 0.35, v.length() * 0.35)
    if (r < 1e-5 || u.normalize().dot(v.normalize()) < -0.994) {
      out.push(p)
      continue
    }
    const start = new Vector3(...p).addScaledVector(u, r).toArray(),
      end = new Vector3(...p).addScaledVector(v, r).toArray()
    out.push(
      ...sampleBezierSpan(
        start,
        end,
        [u.multiplyScalar((-r * 2) / 3).toArray(), v.multiplyScalar((-r * 2) / 3).toArray()],
        6,
      ),
    )
  }
  if (loop) out.push(out[0]!)
  return out
}

export function trimLine(
  form: LineForm,
  n: LightSettings,
  key: 'from' | 'to',
  t: number,
): LineForm {
  const { from, to } = lineRange(n, form)
  const sites = form.snap ? n.lineStations : undefined
  const gap = Math.min(0.1, 0.005 / Math.max(0.005, pathPointDistance(n.points[0]!, n.points[1]!)))
  const x = sites ? nearestStation(sites, t) : Math.min(1, Math.max(0, t))
  const next =
    key === 'from' ? { from: Math.min(to - gap, x), to } : { from, to: Math.max(from + gap, x) }
  if (sites && (key === 'from' ? x >= to : x <= from)) return form
  const resized = { ...form, ...next }
  if (!form.knots || !sites) return resized
  const range = lineRange(n, resized)
  // Preserve manual heights and free valleys as the range changes.
  return form.knots.reduce(
    (f, k, i) => (isValley(form, i) ? f : moveKnot(f, range.sites, i, k.t, k.y, true)),
    resized as LineForm,
  )
}

function isValley(form: LineForm, index: number) {
  return (form.kind === 'swag' || form.kind === 'drape') && index % 2 === 1
}

export function moveKnot(
  form: LineForm,
  sites: number[],
  index: number,
  t: number,
  y: number,
  resnap = false,
): LineForm {
  const knots = profileKnots(form, sites).slice()
  if (index <= 0 || index >= knots.length - 1) return form
  const lower = knots[index - 1]!.t,
    upper = knots[index + 1]!.t
  const snapped =
    isValley(form, index) || (!resnap && Math.abs(t - knots[index]!.t) < 1e-6)
      ? knots[index]!.t
      : nearestStation(
          sites.filter((x) => x > lower && x < upper),
          t,
        )
  const pad = Math.min(
    0.005,
    (upper - lower) * 0.2,
    knots[index]!.t - lower,
    upper - knots[index]!.t,
  )
  knots[index] = {
    t: Math.max(lower + pad, Math.min(upper - pad, snapped)),
    y: Math.max(-20, Math.min(20, y)),
  }
  return { ...form, knots }
}
