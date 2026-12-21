import {
  type AnyNode,
  type FenceNode,
  fitBezierPath,
  getFenceProfile,
  getFenceRun,
  locatePathDistance,
  type PolygonPoint2D as P,
  pathPointDistance,
} from '@pascal-app/core'
import { Line3, Ray, Vector3 } from 'three'
import { fenceGuide, fenceNeighbours, fenceTop, RailRangeError, type RailSeat } from './fence-guide'
import { pathRange } from './path-range'
import { MAX_SUPPORTS, type Vec3 } from './schema'

type Scene = Readonly<Record<string, AnyNode>>
export type RailRun = NonNullable<RailSeat['run']>
export const singleRail: RailRun = { all: false, portion: 1, shift: 0 }

function chain(nodes: Scene, host: FenceNode) {
  const profile = getFenceProfile(host)
  const rails = profile.railInset ? [] : fenceNeighbours(nodes, host)
  const top = fenceTop(nodes, host)
  const run = getFenceRun(host, rails, 1e-5, (f) => {
    const q = getFenceProfile(f)
    return (
      !q.railInset &&
      Math.abs(q.railDepth - profile.railDepth) <= 1e-5 &&
      Math.abs(q.topRailHeight - profile.topRailHeight) <= 1e-5 &&
      Math.abs(fenceTop(nodes, f) - top) <= 1e-5
    )
  })
  if (run.parts.length > 100) throw new RailRangeError('相连栏杆过多，请分段布灯。')
  return run
}

function join(a: Vec3[], b: Vec3[], at: P) {
  const p = a.at(-1)!,
    q = b[0]!
  if (pathPointDistance(p, q) < 1e-6) {
    b[0] = p
    return
  }
  // Clip the inside at the first intersection of actual rail chords.
  // On the outside walk around both end faces, never cut across air.
  const ray = new Ray(),
    hit = new Vector3(),
    dir = new Vector3()
  const limit = Math.max(0.1, 4 * pathPointDistance(p, q))
  for (let i = a.length - 1; i > 0; i--) {
    const x = a[i - 1]!,
      y = a[i]!
    if (pathPointDistance(y, p) > limit) break
    ray.origin.fromArray(x)
    dir.fromArray(y).sub(ray.origin)
    ray.direction.copy(dir).normalize()
    for (let j = 1; j < b.length; j++) {
      if (pathPointDistance(b[j - 1]!, q) > limit) break
      if (
        ray.distanceSqToSegment(new Vector3(...b[j - 1]!), new Vector3(...b[j]!), hit) > 1e-12 ||
        hit.distanceTo(ray.origin) > dir.length() + 1e-6
      )
        continue
      const joint = hit.toArray()
      a.splice(i, a.length - i, joint)
      b.splice(0, j, joint)
      return
    }
  }
  const joint: Vec3 = [at[0], p[1], at[1]]
  a.push(joint)
  b.unshift(joint)
}

export function railTrack(
  nodes: Scene,
  host: FenceNode,
  seat: RailSeat,
  radius: number,
  clearance: number,
) {
  const { parts, closed } = chain(nodes, host)
  const connected = new Set(parts.map((p) => p.host.id))
  const spans = parts.map(({ host: f, reverse }) => {
    const guide = fenceGuide(
      nodes,
      f,
      reverse ? { ...seat, cross: -seat.cross } : seat,
      radius,
      clearance,
      connected,
    )
    const points = (guide.breaks ?? [0, 1]).map(guide.rail)
    return reverse ? points.reverse() : points
  })
  for (let i = 1; i < parts.length; i++) join(spans[i - 1]!, spans[i]!, parts[i]!.start)
  if (closed) join(spans.at(-1)!, spans[0]!, parts[0]!.start)
  const points: Vec3[] = [spans[0]![0]!],
    owners: string[] = []
  for (let i = 0; i < parts.length; i++) {
    for (const p of spans[i]!.slice(1)) {
      if (pathPointDistance(points.at(-1)!, p) < 1e-7) continue
      owners.push(parts[i]!.host.id)
      points.push(p)
    }
  }
  if (!owners.includes(host.id)) throw new RailRangeError('这段横杆在转角处没有可用长度。')
  const route = pathRange(points, closed)
  const { lengths, perimeter, wrap, stopsAt, pointAt } = route
  const original = fenceGuide(nodes, host, seat, radius, clearance)
  const project = (point: Vec3) => {
    let best = Infinity,
      at = 0
    const p = new Vector3(...point),
      nearest = new Vector3()
    for (let i = 0; i < owners.length; i++) {
      if (owners[i] !== host.id) continue
      const line = new Line3(new Vector3(...points[i]!), new Vector3(...points[i + 1]!))
      const f = line.closestPointToPointParameter(p, true)
      const d = line.at(f, nearest).distanceToSquared(p)
      if (d < best) {
        at = lengths[i]! + f * (lengths[i + 1]! - lengths[i]!)
        best = d
      }
    }
    return at
  }
  const left = parts.length === 1 ? 0 : project(original.rail(0))
  const right = parts.length === 1 ? perimeter : project(original.rail(1))
  const run = seat.run ?? singleRail
  const all = run.all && parts.length > 1
  const extent = (all ? perimeter : right - left) * run.portion
  if (extent < 0.01) throw new RailRangeError('请增加沿杆布灯的长度。')
  const origin = all ? (perimeter - extent) / 2 : (right + left - extent) / 2
  const phase = perimeter - extent < 1e-6
  const loop = phase && closed
  const min = closed ? -perimeter / 2 : -origin,
    max = closed ? perimeter / 2 : perimeter - origin - extent
  const shift =
    phase && !closed
      ? run.shift
      : closed
        ? run.shift - perimeter * Math.floor(run.shift / perimeter + 0.5)
        : Math.min(max, Math.max(min, run.shift))
  const from = phase ? 0 : origin + shift
  const stops = phase ? lengths : stopsAt(from, extent)
  const at = (d: number) => owners[locatePathDistance(lengths, wrap(d)).end - 1]!
  const normalized = { all, portion: run.portion, shift, phase }
  return {
    points,
    perimeter,
    closed,
    connected: parts.length > 1,
    extent,
    min,
    max,
    loop,
    run: normalized,
    from,
    stops,
    pointAt,
    at,
  }
}

export function layoutRailRun(
  nodes: Scene,
  host: FenceNode,
  seat: RailSeat,
  radius: number,
  clearance: number,
  taut: boolean,
) {
  const track = railTrack(nodes, host, seat, radius, clearance)
  const { loop, stops, pointAt, at } = track
  const knots = [stops[0]!]
  const ids: string[] = []
  let curved = false
  const targets = new Set<string>([host.id])
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!,
      b = stops[i]!
    const id = at((a + b) / 2)
    const part = nodes[id] as FenceNode
    const bend = !!part.curveOffset || !!part.path?.length
    curved ||= bend
    targets.add(id)
    const count = bend
      ? 1
      : Math.max(1, Math.floor((b - a) / Math.max(0.2, part.postSpacing, part.postSize * 1.4)))
    if (knots.length + count > MAX_SUPPORTS + (loop ? 1 : 0))
      throw new RailRangeError('这段栏杆转折太多，请缩小范围。')
    for (let j = 1; j <= count; j++) {
      knots.push(a + ((b - a) * j) / count)
      ids.push(id)
    }
  }
  if (loop) knots.pop()
  else ids.push(ids.at(-1)!)
  const points = knots.map(pointAt)
  const tangents = curved
    ? fitBezierPath(
        (t) => pointAt(track.from + t * track.extent),
        knots.map((k) => (k - track.from) / track.extent),
        loop,
      ).tangents
    : []
  const sag = !taut && Math.abs(seat.cross) >= 2
  return {
    points,
    tangents,
    closed: loop,
    surfaceTargets: [...targets],
    railSeat: { ...seat, run: track.run },
    curve: sag ? ('sag' as const) : curved ? ('bezier' as const) : ('straight' as const),
    sag: sag
      ? Math.min(0.45, (track.extent / (knots.length - (loop ? 0 : 1))) * 0.14, host.height * 0.34)
      : 0,
    anchors: points.map((p, index) => ({
      nodeId: ids[index]!,
      index,
      localPosition: p,
      referencePosition: p,
    })),
  }
}
