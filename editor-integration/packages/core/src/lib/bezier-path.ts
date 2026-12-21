export type BezierPoint = [number, number, number]
type P = BezierPoint
export type BezierHandles = { incoming: P; outgoing: P }
export type BezierKnot = BezierHandles & { position: P }

const difference = (a: P, b: P, scale = 1): P => [
  (a[0] - b[0]) * scale,
  (a[1] - b[1]) * scale,
  (a[2] - b[2]) * scale,
]
const plus = (a: P, b: P, scale = 1): P => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
]
export const interpolatePathPoint = (a: P, b: P, u: number): P => [
  a[0] + (b[0] - a[0]) * u,
  a[1] + (b[1] - a[1]) * u,
  a[2] + (b[2] - a[2]) * u,
]
export const pathPointDistance = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const zero: P = [0, 0, 0]

export function bezierCoordinate(a: number, c: number, d: number, b: number, u: number) {
  const v = 1 - u
  return v * v * v * a + 3 * v * v * u * c + 3 * v * u * u * d + u * u * u * b
}

export function straightBezierHandles(a: P, b: P): [P, P] {
  return [difference(b, a, 1 / 3), difference(a, b, 1 / 3)]
}

export function drawnBezierHandles(a: P, b: P, from?: P, to?: P): [P, P] {
  const [outgoing] = straightBezierHandles(a, b)
  const end = to && Math.hypot(...to) > 1e-5 ? to : outgoing
  return [from && Math.hypot(...from) > 1e-5 ? from : outgoing, [-end[0], -end[1], -end[2]]]
}

export function smoothBezierHandles(
  prev: P | undefined,
  point: P,
  next: P | undefined,
  symmetric = false,
): BezierHandles {
  const left = prev ?? point,
    right = next ?? point
  const length = pathPointDistance(left, right),
    before = pathPointDistance(left, point),
    after = pathPointDistance(point, right)
  const shorter = Math.min(before || after, after || before)
  if (length < 1e-6 || (symmetric && shorter / 3 < 1e-6))
    return { incoming: [0, 0, 0], outgoing: [0, 0, 0] }
  return {
    incoming: difference(left, right, (symmetric ? shorter : before) / (3 * length)),
    outgoing: difference(right, left, (symmetric ? shorter : after) / (3 * length)),
  }
}

// Imported centripetal paths use non-uniform knot intervals. Convert the
// endpoint derivatives to relative handles so existing saves keep their shape.
export function centripetalBezierHandle(previous: P | undefined, point: P, next: P): P {
  if (!previous) return straightBezierHandles(point, next)[0]
  const left = Math.sqrt(pathPointDistance(previous, point)),
    right = Math.sqrt(pathPointDistance(point, next))
  const r = right < 1e-4 ? 1 : right,
    l = left < 1e-4 ? r : left
  return plus(
    difference(point, previous, (r * r) / (3 * l * (l + r))),
    difference(next, point),
    l / (3 * (l + r)),
  )
}

export function mirroredBezierHandle(original: P, opposite: P, adjusted: P): P {
  const a = Math.hypot(...original),
    b = Math.hypot(...opposite),
    c = Math.hypot(...adjusted)
  if (
    Math.min(a, b, c) < 1e-5 ||
    (original[0] * opposite[0] + original[1] * opposite[1] + original[2] * opposite[2]) / (a * b) >
      -0.9999
  )
    return opposite
  return difference(zero, adjusted, b / c)
}

// Both interior controls contribute 3/8 at u = 1/2.
export function bendBezierHandles(handles: [P, P], delta: P): [P, P] {
  return [plus(handles[0], delta, 4 / 3), plus(handles[1], delta, 4 / 3)]
}

export function fitBezierHandles(at: (u: number) => P): [P, P] {
  const a = at(0),
    b = at(1)
  const u = plus(plus(difference(at(1 / 3), zero, 27), a, -8), b, -1)
  const v = plus(plus(difference(at(2 / 3), zero, 27), a, -1), b, -8)
  return [
    difference(plus(difference(u, zero, 1 / 9), v, -1 / 18), a),
    difference(plus(difference(v, zero, 1 / 9), u, -1 / 18), b),
  ]
}

export function bezierPoint(a: P, b: P, handles: readonly [P, P], u: number): P {
  const [outgoing, incoming] = handles
  const axis = (i: 0 | 1 | 2) =>
    bezierCoordinate(a[i], a[i] + outgoing[i], b[i] + incoming[i], b[i], u)
  return [axis(0), axis(1), axis(2)]
}

export function sampleBezierSpan(a: P, b: P, handles: readonly [P, P], segments: number): P[] {
  const count = Math.max(1, Math.floor(segments))
  return Array.from({ length: count + 1 }, (_, i) => bezierPoint(a, b, handles, i / count))
}

export function splitBezierSpan(a: P, b: P, handles: readonly [P, P], u: number) {
  const c = plus(a, handles[0]),
    d = plus(b, handles[1])
  const ac = interpolatePathPoint(a, c, u),
    cd = interpolatePathPoint(c, d, u),
    db = interpolatePathPoint(d, b, u)
  const left = interpolatePathPoint(ac, cd, u),
    right = interpolatePathPoint(cd, db, u),
    position = interpolatePathPoint(left, right, u)
  const knot: BezierKnot = {
    position,
    incoming: difference(left, position),
    outgoing: difference(right, position),
  }
  return { outgoing: difference(ac, a), knot, incoming: difference(db, b) }
}

// Use one arc-length lookup for travelling at uniform speed, spacing fixtures
// and splitting paths at a measured distance. Samples include both endpoints.
export function pathLengths<T>(points: readonly T[], measure: (a: T, b: T) => number) {
  const lengths = [0]
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1]! + measure(points[i - 1]!, points[i]!))
  return lengths
}

export function locatePathDistance(lengths: readonly number[], d: number) {
  const last = lengths.length - 1
  if (last < 1) return { end: 0, fraction: 0, u: 0 }
  let low = 1,
    high = last
  const clamped = Math.max(0, Math.min(d, lengths[last]!))
  while (low < high) {
    const middle = (low + high) >> 1
    if (lengths[middle]! < clamped) low = middle + 1
    else high = middle
  }
  const interval = lengths[low]! - lengths[low - 1]!
  const fraction = interval > 1e-10 ? (clamped - lengths[low - 1]!) / interval : 0
  return { end: low, fraction, u: (low - 1 + fraction) / last }
}

// Use this only for uniform parameters. Along a sampled route a given
// fraction of its length is generally a different point (locatePathDistance).
export function locatePathParameter(spanCount: number, u: number) {
  if (spanCount < 1) return { start: 0, end: 0, fraction: 0 }
  const position = Math.min(1, Math.max(0, u)) * spanCount
  const start = Math.min(spanCount - 1, Math.floor(position))
  return { start, end: start + 1, fraction: position - start }
}

// The inverse of locatePathDistance for an evenly sampled parametric curve.
export function pathDistanceAt(lengths: readonly number[], u: number) {
  if (lengths.length < 2) return 0
  const { start, end, fraction } = locatePathParameter(lengths.length - 1, u)
  return lengths[start]! + (lengths[end]! - lengths[start]!) * fraction
}

// Fit a guide at its actual attachment points. A closed guide includes the
// final return to zero without duplicating the first knot in the document.
export function fitBezierPath(at: (t: number) => P, knots: readonly number[], closed = false) {
  const points = knots.map((t) => at(t))
  const tangents: BezierHandles[] = points.map(() => ({ incoming: [0, 0, 0], outgoing: [0, 0, 0] }))
  const spans = points.length - (closed ? 0 : 1)
  for (let i = 0; i < spans; i++) {
    const start = knots[i]!,
      end = knots[i + 1] ?? 1
    const [outgoing, incoming] = fitBezierHandles((t) => at(start + (end - start) * t))
    tangents[i]!.outgoing = outgoing
    tangents[(i + 1) % points.length]!.incoming = incoming
  }
  return { points, tangents }
}
