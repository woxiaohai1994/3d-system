import {
  type AnyNode,
  type FenceNode,
  fenceSectionStations,
  getFenceCenterlineFrameAt,
  getFenceCenterlineLength,
  getFenceProfile,
  getFenceRun,
  getHorizontalFencePosts,
  interpolatePathPoint,
  levelBaseElevationAt,
  locatePathDistance,
  openSectionPoint,
  surfaceContactOffset,
  type PolygonPoint2D as P,
  type PlacementVolume,
  pointInPolygon2D,
  sampleFenceCenterline,
  segmentIntersectsVolume,
  segmentVolumeIntervals,
} from '@pascal-app/core'
import type { LightSettings, Vec3 } from './schema'

type Scene = Record<string, AnyNode>
const joins = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.025
const curved = (f: FenceNode) => !!f.curveOffset || !!f.path?.length
export function fenceNeighbours(nodes: Scene, host: FenceNode) {
  return Object.values(nodes).filter(
    (n): n is FenceNode =>
      n.type === 'fence' &&
      n.parentId === host.parentId &&
      n.visible !== false &&
      !n.metadata?.isGhostPreview &&
      n.id !== host.id,
  )
}

// The drawing order of adjacent rails need not agree. Only an unambiguous
// closed run has a meaningful inside, independent of the camera.
export function fenceInside(nodes: Scene, host: FenceNode) {
  const { parts, closed } = getFenceRun(host, fenceNeighbours(nodes, host), 0.025)
  if (!closed) return
  const polygon: P[] = []
  for (const { host: part, reverse } of parts) {
    const points = sampleFenceCenterline(part, curved(part) ? 48 : 1)
    if (reverse) points.reverse()
    for (const p of points.slice(0, -1)) polygon.push([p.x, p.y])
  }
  if (polygon.length < 3) return
  const { point, normal } = getFenceCenterlineFrameAt(host, 0.5)
  const inside = (d: number) =>
    pointInPolygon2D([point.x + normal.x * d, point.y + normal.y * d], polygon)
  const positive = inside(0.02)
  if (positive !== inside(-0.02)) return positive ? 1 : -1
}

function base(nodes: Scene, f: FenceNode) {
  const slab = f.supportSlabId ? nodes[f.supportSlabId] : null
  const lift =
    slab?.type === 'slab' && slab.parentId === f.parentId
      ? slab.elevation
      : levelBaseElevationAt(nodes, f.parentId ?? '', ...f.start)
  return lift + (f.supportOffset ?? 0) + (f.baseStyle === 'floating' ? f.groundClearance : 0)
}

export function fenceTop(nodes: Scene, host: FenceNode) {
  const { railTop, baseY } = getFenceProfile(host)
  return base(nodes, host) + railTop - baseY
}

export type RailSeat = NonNullable<LightSettings['railSeat']>

export function sideSeat(host: FenceNode, side: number): RailSeat {
  return {
    cross: Math.sign(side || 1) * (2 + Math.min(0.5, 0.005 / getFenceProfile(host).topRailHeight)),
    inset: 0,
  }
}

export function railSection(host: FenceNode, seat: RailSeat, radius: number) {
  const profile = getFenceProfile(host)
  const { railDepth, topRailHeight } = profile
  const point = openSectionPoint(
    railDepth,
    topRailHeight,
    seat.cross,
    surfaceContactOffset(radius,seat.inset),
  )
  return { ...profile, ...point }
}

export class RailRangeError extends Error {}

export function fenceGuide(
  nodes: Scene,
  host: FenceNode,
  seat: RailSeat,
  radius: number,
  clearance: number,
  connected?: ReadonlySet<string>,
) {
  const section = railSection(host, seat, radius)
  const y = fenceTop(nodes, host) + section.y
  const offset = section.x
  const at = (t: number): Vec3 => {
    const { point, normal } = getFenceCenterlineFrameAt(host, t)
    return [point.x + normal.x * offset, y, point.y + normal.y * offset]
  }
  const length = getFenceCenterlineLength(host)
  if (length < 0.01) throw new RailRangeError('栅栏太短，无法布灯。')
  // Remove only an end blocked by a neighbouring rail. Never mark a whole
  // fence as collision-free. The scene still checks each actual lamp and wire.
  let lo = section.railInset / length,
    hi = 1 - lo
  for (const other of fenceNeighbours(nodes, host)) {
    if (connected?.has(other.id)) continue
    const start = joins(other.start, host.start) || joins(other.end, host.start)
    const end = joins(other.start, host.end) || joins(other.end, host.end)
    if (!start && !end) continue
    const bottom = base(nodes, other)
    const radius = clearance + 0.008
    const profile = getFenceProfile(other)
    const height = profile.railTop - profile.baseY
    if (y > bottom + height + radius || y < bottom - radius) continue
    const rail = sampleFenceCenterline(other, curved(other) ? 48 : 1)
    for (const first of [true, false]) {
      if (!(first ? start : end)) continue
      const junction = first ? host.start : host.end
      if (joins([rail[0]!.x, rail[0]!.y], junction) === false) rail.reverse()
      const extent = Math.min(1, Math.max(1, 6 * (Math.abs(offset) + other.thickness)) / length)
      const count = curved(host) ? Math.max(3, Math.ceil(extent * 64)) : 1
      const param = (t: number) => (first ? t : 1 - t)
      let run = 0
      for (let j = 1; j < rail.length && run < extent * length; j++) {
        const a = rail[j - 1]!,
          b = rail[j]!
        const dx = b.x - a.x,
          dz = b.y - a.y,
          len = Math.hypot(dx, dz)
        if (len < 1e-6) continue
        run += len
        for (let i = 0; i < count; i++) {
          const from = at(param((extent * i) / count)),
            to = at(param((extent * (i + 1)) / count))
          const cuts = segmentVolumeIntervals(
            { from, to, radius },
            {
              position: [(a.x + b.x) / 2, bottom, (a.y + b.y) / 2],
              rotation: [0, -Math.atan2(dz, dx), 0],
              dimensions: [len, height, Math.max(profile.railDepth, profile.postWidth)],
            },
          )
          for (const [, stop] of cuts) {
            const cut = (extent * (i + stop)) / count + 0.003 / length
            if (first) lo = Math.max(lo, cut)
            else hi = Math.min(hi, 1 - cut)
          }
        }
      }
    }
  }
  if ((hi - lo) * length < 0.01) throw new RailRangeError('这一侧转角空间不足，请试另一侧。')
  // After clipping, retain the original mesh stations. Re-dividing the
  // remaining portion would shift the chords at every corner.
  const inset = section.railInset / length
  const stations = curved(host) ? fenceSectionStations(host, inset, 1 - inset) : undefined
  const edge = stations?.map(at)
  const rail = (t: number): Vec3 => {
    const u = lo + (hi - lo) * t
    if (!stations || !edge) return at(u)
    const { end, fraction } = locatePathDistance(stations, u)
    return interpolatePathPoint(edge[end - 1]!, edge[end]!, fraction)
  }
  const breaks = stations
    ? [
        0,
        ...stations
          .filter((t) => (t - lo) * length > 0.001 && (hi - t) * length > 0.001)
          .map((t) => (t - lo) / (hi - lo)),
        1,
      ]
    : undefined
  return {
    length: (hi - lo) * length,
    rail,
    breaks,
    curved: !!stations,
  }
}

export function fencePostCheck(nodes: Scene, host: FenceNode, radius: number) {
  if (host.style !== 'horizontal') return
  const { postCount, postHeight, capWidth, capHeight } = getHorizontalFencePosts(host)
  const bottom = base(nodes, host) - getFenceProfile(host).baseY
  const height = postHeight + capHeight
  const volumes = Array.from({ length: postCount }, (_, i): PlacementVolume => {
    const { point, tangent } = getFenceCenterlineFrameAt(host, i / (postCount - 1))
    return {
      position: [point.x, bottom + height / 2, point.y],
      rotation: [0, -Math.atan2(tangent.y, tangent.x), 0],
      dimensions: [capWidth, height, capWidth],
    }
  })
  return (point: Vec3) =>
    volumes.some((box) => segmentIntersectsVolume({ from: point, to: point, radius }, box))
}

export function fenceTurnCheck(nodes: Scene, owners: string[], clearance: number) {
  const turns: { point: P; limit: number }[] = []
  for (const id of owners) {
    const part = nodes[id]
    if (part?.type !== 'fence') continue
    const others = fenceNeighbours(nodes, part)
    for (const t of [0, 1]) {
      const point = t ? part.end : part.start
      for (const neighbour of others) {
        const u = joins(point, neighbour.start) ? 0 : joins(point, neighbour.end) ? 1 : null
        if (u === null) continue
        const a = getFenceCenterlineFrameAt(part, t).tangent
        const b = getFenceCenterlineFrameAt(neighbour, u).tangent
        if (Math.abs(a.x * b.y - b.x * a.y) < 0.05) continue
        // At acute junctions the available width grows more slowly along
        // either arm. Measure the angle between the two outgoing tangents.
        const cosine = (a.x * b.x + a.y * b.y) * (t === u ? 1 : -1)
        const halfSine = Math.sqrt(Math.max(0, (1 - cosine) / 2))
        const { railDepth, postWidth } = getFenceProfile(neighbour)
        turns.push({
          point,
          limit: (Math.max(railDepth, postWidth) / 2 + clearance) / Math.max(0.25, halfSine),
        })
      }
    }
  }
  return ([x, , z]: Vec3) =>
    turns.some(({ point, limit }) => Math.hypot(x - point[0], z - point[1]) < limit)
}
