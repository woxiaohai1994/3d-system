import type { Vec3 } from '../procedural-items/recipe'
import { nodeRegistry } from '../registry/registry'
import type { WallNode } from '../schema/nodes/wall'
import type { AnyNode } from '../schema/types'
import { isCurvedWall, sampleWallCenterline } from '../systems/wall/wall-curve'
import { getWallThickness } from '../systems/wall/wall-footprint'
import { wallAttachmentHeights } from './point-attachment'

export const PLACEMENT_OBSTACLE_EXTENSION = 'pascal:placement-obstacle'
type Interval = [number, number]
export type PlacementVolume = {
  /** Child which supplied this part in an assembled support. */
  sourceId?: string
  position: Vec3
  dimensions: Vec3
  rotation: Vec3
  /** Optional convex outline of a projecting part in local XZ, relative to the box centre. */
  footprint?: readonly [number, number][]
  /** Counterclockwise convex profiles in the box's local XY plane, relative to the base. */
  cutouts?: readonly (readonly [number, number][])[]
}
export type ObstacleSegment = { from: Vec3; to: Vec3; radius: number }
export type PlacementObstacle<N = AnyNode> = (
  node: N,
  nodes: Readonly<Record<string, AnyNode>>,
  ignored: ReadonlySet<string>,
) => readonly ObstacleSegment[]

export function wallPlacementVolumes(wall: WallNode, nodes: Readonly<Record<string, AnyNode>>) {
  const { base, height } = wallAttachmentHeights(wall, nodes)
  const points = sampleWallCenterline(wall, isCurvedWall(wall) ? undefined : 1)
  const volumes: PlacementVolume[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!
    const dx = b.x - a.x,
      dz = b.y - a.y,
      length = Math.hypot(dx, dz)
    if (length < 1e-6) continue
    volumes.push({
      position: [(a.x + b.x) / 2, base, (a.y + b.y) / 2],
      dimensions: [length, height, getWallThickness(wall)],
      rotation: [0, -Math.atan2(dz, dx), 0],
    })
  }
  return volumes
}

function volumeEntry(
  { from, to, radius }: ObstacleSegment,
  box: PlacementVolume,
): { start: number; end: number; a: Vec3; b: Vec3 } | undefined {
  const [x, y, z] = box.position,
    [width, height, depth] = box.dimensions
  if (Math.max(from[1], to[1]) + radius < y || Math.min(from[1], to[1]) - radius > y + height)
    return
  const c = Math.cos(box.rotation[1]),
    s = Math.sin(box.rotation[1])
  const local = (p: Vec3): Vec3 => [
    (p[0] - x) * c - (p[2] - z) * s,
    p[1] - y - height / 2,
    (p[0] - x) * s + (p[2] - z) * c,
  ]
  const a = local(from),
    b = local(to)
  const half = [width / 2, height / 2, depth / 2]
  let start = 0,
    end = 1
  for (let i = 0; i < 3; i++) {
    const limit = half[i]! + radius,
      offset = a[i]!,
      delta = b[i]! - offset
    if (Math.abs(delta) < 1e-10) {
      if (Math.abs(offset) > limit) return
      continue
    }
    const u = (-limit - offset) / delta,
      v = (limit - offset) / delta
    start = Math.max(start, Math.min(u, v))
    end = Math.min(end, Math.max(u, v))
    if (start > end) return
  }
  if (box.footprint?.length) {
    const limits = clipConvexInterval(box.footprint, [a[0], a[2], 0], [b[0], b[2], 0], 0, -radius)
    if (!limits) return
    start = Math.max(start, limits[0])
    end = Math.min(end, limits[1])
    if (start > end) return
  }
  return { start, end, a, b }
}

/** Inset a passage by the wire radius or expand a solid by the same distance. */
function clipConvexInterval(
  polygon: readonly [number, number][],
  a: Vec3,
  b: Vec3,
  halfHeight: number,
  radius: number,
): Interval | undefined {
  let start = 0,
    end = 1
  if (polygon.length < 3) return
  for (let i = 0; i < polygon.length; i++) {
    const [x, y] = polygon[i]!,
      q = polygon[(i + 1) % polygon.length]!
    const dx = q[0] - x,
      dy = q[1] - y
    const length = Math.hypot(dx, dy)
    if (length < 1e-10) continue
    const room = dx * (a[1] + halfHeight - y) - dy * (a[0] - x) - length * radius
    const slope = dx * (b[1] - a[1]) - dy * (b[0] - a[0])
    if (Math.abs(slope) < 1e-12) {
      if (room <= 0) return
    } else if (slope > 0) start = Math.max(start, -room / slope)
    else end = Math.min(end, -room / slope)
    if (start >= end) return
  }
  return [start, end]
}

/** A mounting pad needs solid backing over its entire footprint. Coordinates
 * are relative to the wall midpoint in X and its base in Y, as for cutouts. */
export function overlapsPlacementCutout(
  box: PlacementVolume,
  x: number,
  y: number,
  radius: number,
) {
  const p: Vec3 = [x, y, 0]
  return box.cutouts?.some((profile) => !!clipConvexInterval(profile, p, p, 0, -radius)) ?? false
}

export function segmentVolumeIntervals(part: ObstacleSegment, box: PlacementVolume): Interval[] {
  const hit = volumeEntry(part, box)
  if (!hit) return []
  let solid: Interval[] = [[hit.start, hit.end]]
  if (!box.cutouts?.length) return solid
  for (const profile of box.cutouts) {
    const free = clipConvexInterval(profile, hit.a, hit.b, box.dimensions[1] / 2, part.radius)
    if (!free) continue
    const next: Interval[] = []
    for (const [lo, hi] of solid) {
      if (lo < free[0]) next.push([lo, Math.min(hi, free[0])])
      if (hi > free[1]) next.push([Math.max(lo, free[1]), hi])
    }
    solid = next
    if (!solid.length) break
  }
  return solid
}

/** Distance needed to seat an upright attachment against its host. Test
 * the section of the body that actually overlaps each solid. Only the
 * attachment moves along the normal, the contact point stays fixed. */
export function supportClearance(
  volumes: readonly PlacementVolume[],
  normal: Vec3,
  origin: Vec3,
  radius: number,
  below: number,
  above: number,
) {
  let reach = 0
  for (const volume of volumes) {
    const low = Math.max(origin[1] - below, volume.position[1] - radius)
    const high = Math.min(origin[1] + above, volume.position[1] + volume.dimensions[1] + radius)
    if (low > high) continue
    const length =
      Math.hypot(volume.position[0] - origin[0], volume.position[2] - origin[2]) +
      Math.hypot(volume.dimensions[0], volume.dimensions[2]) +
      radius * 2
    // Convex cutouts and yaw-only solids have their smallest clearance at
    // an endpoint of the overlapping vertical interval.
    for (const y of low === high ? [low] : [low, high]) {
      const from: Vec3 = [origin[0], y, origin[2]]
      const to: Vec3 = [origin[0] + normal[0] * length, y, origin[2] + normal[2] * length]
      for (const [, end] of segmentVolumeIntervals({ from, to, radius }, volume))
        reach = Math.max(reach, length * end)
    }
  }
  return reach
}

export function segmentIntersectsVolume(part: ObstacleSegment, box: PlacementVolume) {
  return box.cutouts?.length
    ? segmentVolumeIntervals(part, box).length > 0
    : !!volumeEntry(part, box)
}

// Slender attachments have real height and gaps. Their 2D bounds alone would
// block the entire room underneath them.
export function blocksPlacement(
  node: AnyNode,
  nodes: Readonly<Record<string, AnyNode>>,
  levelId: string,
  ignored: ReadonlySet<string>,
  volumes: readonly PlacementVolume[],
) {
  if (ignored.has(node.id) || node.visible === false || node.metadata?.isGhostPreview) return false
  const provider = nodeRegistry.get(node.type)?.extensions?.[PLACEMENT_OBSTACLE_EXTENSION] as
    | PlacementObstacle
    | undefined
  if (!provider) return false
  let parent = node.parentId
  for (let depth = 0; parent && parent !== levelId && depth < 64; depth++) {
    const host = nodes[parent]
    if (!host || host.visible === false || ignored.has(parent)) return false
    parent = host.parentId
  }
  if (parent !== levelId) return false
  return provider(node, nodes, ignored).some((part) =>
    volumes.some((volume) => segmentIntersectsVolume(part, volume)),
  )
}

// A winding or band needs one continuous length of support. Probe the
// horizontal footprint separately from vertical clearance so that a
// wide support does not lose a full radius at the top of every plinth.
export function exposedHeightRange(
  origin: [number, number, number],
  low: number,
  high: number,
  radius: number,
  pad: number,
  volumes: readonly PlacementVolume[],
) {
  const [x, y, z] = origin
  const cuts: Interval[] = []
  for (const box of volumes) {
    const from = box.position[1] - y - pad,
      to = box.position[1] - y + box.dimensions[1] + pad
    if (to <= low || from >= high) continue
    const mid = box.position[1] + box.dimensions[1] / 2
    if (segmentIntersectsVolume({ from: [x, mid, z], to: [x, mid, z], radius }, box))
      cuts.push([from, to])
  }
  let start = low
  let best: Interval = [low, low]
  for (const [a, b] of cuts.sort(([a], [b]) => a - b)) {
    if (a - start > best[1] - best[0]) best = [start, a]
    start = Math.max(start, b)
  }
  return high - start > best[1] - best[0] ? ([start, high] as Interval) : best
}
