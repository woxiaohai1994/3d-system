import {
  type AnyNode,
  getWallCurveFrameAt,
  getWallCurveParameter,
  isCurvedWall,
  levelRoofSurfaces,
  type PlacementVolume,
  resolveLevelId,
  sceneRegistry,
  segmentIntersectsVolume,
  segmentVolumeIntervals,
} from '@pascal-app/core'
import {
  createPlacementClearance,
  createSceneSurfaceProximityQuery,
} from '@pascal-app/editor/surfaces'
import {
  createRoofSurfaceProximityQuery,
  modelledWallVolumes,
  mountedParts,
  surfaceIntervals,
} from '@pascal-app/viewer'
import { Box3, Euler, Line3, Matrix4, Sphere, Vector3 } from 'three'
import { builtinCapsule, layoutBounds, surfaceOffset } from './bulb-shape'
import { createLampEnvelope } from './lamp-envelope'
import type { Lamp } from './layout'
import { layoutLevel } from './layout-level'
import type { LightSettings, Vec3 } from './schema'

function levelTransform(n: LightSettings) {
  return new Matrix4().makeRotationFromEuler(new Euler(...n.rotation)).setPosition(...n.position)
}

// Reserve room for the fitting against the other faces of the same support.
// Its own wall carries the wire. Rejecting an entire span here would turn
// contact at a single corner into a gap along the whole wall.
export function wallStationFit(
  n: LightSettings,
  nodes: Readonly<Record<string, AnyNode>>,
  cable: Vec3[],
  spans: number[],
  gaps: Map<number, [number, number][]>,
  reach: number,
) {
  if (n.quickMount !== 'wall' || !n.boundary?.taut) return
  const world = levelTransform(n)
  const local = world.clone().invert()
  const walls = new Map<string, PlacementVolume[]>()
  for (const id of n.surfaceTargets) {
    const wall = nodes[id]
    if (wall?.type === 'wall') {
      walls.set(
        id,
        modelledWallVolumes(wall, nodes).filter((part) => !part.sourceId),
      )
    }
  }
  if (!walls.size) return
  const capsule = builtinCapsule(n)
  const radius = capsule
    ? capsule.radius +
      (n.orientation === 'tangent' && n.fixture !== 'clip'
        ? Math.max(capsule.a.length(), capsule.b.length())
        : 0)
    : layoutBounds(n).getBoundingSphere(new Sphere()).radius
  const margin = Math.max(radius, n.fixture === 'clip' ? 0.021 : n.cableRadius) + 0.0015
  const segments = spans.map((span, i) => {
    const owner = n.anchors[span]
    if (!owner?.normal) return
    const wall = nodes[owner.nodeId]
    const a = new Vector3(...cable[i]!).applyMatrix4(world)
    const b = new Vector3(...cable[i + 1]!).applyMatrix4(world)
    const length = a.distanceTo(b)
    if (length < 1e-7) return
    let normal = owner.normal
    if (wall?.type === 'wall' && isCurvedWall(wall)) {
      const mid = a.clone().lerp(b, 0.5)
      const { point, normal: axis } = getWallCurveFrameAt(
        wall,
        getWallCurveParameter(wall, mid.x, mid.z),
      )
      const sign = (mid.x - point.x) * axis.x + (mid.z - point.y) * axis.y < 0 ? -1 : 1
      normal = new Vector3(sign * axis.x, 0, sign * axis.y).transformDirection(local).toArray()
    }
    const cuts: [number, number][] = []
    const offset = new Vector3(...normal).transformDirection(world).multiplyScalar(reach)
    const part = { from: a.add(offset).toArray(), to: b.add(offset).toArray(), radius: margin }
    for (const [id, volumes] of walls) {
      if (id === owner.nodeId) continue
      for (const v of volumes) cuts.push(...segmentVolumeIntervals(part, v))
    }
    return { normal, cuts, length }
  })
  return (i: number, t: number, spacing: number) => {
    const segment = segments[i]
    if (!segment) return
    const { normal, cuts, length } = segment
    if (!cuts.some(([lo, hi]) => t >= lo && t <= hi)) return { normal, t }
    // Stay on this span, on the same side of any cut, and inside the
    // station's share of the available space. Other bulbs keep their phase.
    const room = Math.min(spacing * 0.4, (spacing - 2 * margin) / 2) / length
    let best: number | undefined
    for (const edge of cuts) {
      for (const candidate of [edge[0] - 1e-6, edge[1] + 1e-6]) {
        if (candidate < 0 || candidate > 1 || Math.abs(t - candidate) > room) continue
        if (best !== undefined && Math.abs(t - best) <= Math.abs(t - candidate)) continue
        if (cuts.some(([lo, hi]) => candidate >= lo && candidate <= hi)) continue
        if (
          gaps
            .get(i)
            ?.some(([lo, hi]) => Math.max(t, candidate) >= lo && Math.min(t, candidate) <= hi)
        )
          continue
        best = candidate
      }
    }
    return { normal, t: best }
  }
}

export function socketReach(n: LightSettings) {
  const radius = n.bulbSize / 2
  const reach = n.fixture === 'clip' ? Math.max(0.05, radius + 0.015) : radius + 0.004
  return Math.max(0, reach - (n.boundary?.distance ?? 0))
}

// A roof can leave a narrow strip between its underside and a window head.
// Probe the wire and its socket separately. These heights only propose trials,
// the complete light still goes through the scene's native placement checks.
export function wallClearanceSteps(
  n: LightSettings,
  nodes: Readonly<Record<string, AnyNode>>,
  cable: Vec3[],
  spans: number[],
) {
  const matrix = levelTransform(n)
  const path = cable.map((p) => new Vector3(...p).applyMatrix4(matrix))
  const limit = Math.min(...path.map((p) => p.y)) / 4
  if (!Number.isFinite(limit) || limit < 0.01) return []
  const roof = roofProbe(n, nodes)
  const level = layoutLevel(n, nodes)
  const obstacles = [...mountedParts(level, nodes)]
  for (const id of n.surfaceTargets) {
    const host = nodes[id]
    if (host?.type === 'wall') obstacles.push(...modelledWallVolumes(host, nodes, true))
  }
  const reach = socketReach(n)
  const head =
    Math.max(
      n.fixture === 'clip' ? 0.033 : 0,
      builtinCapsule(n)?.radius ?? layoutBounds(n).getBoundingSphere(new Sphere()).radius,
    ) + 0.003
  const boundaries = new Set<number>()
  const add = (depth: number) => {
    const cm = Math.ceil(depth * 100)
    if (cm > 0 && cm <= limit * 100) boundaries.add(cm)
  }
  const probe = (a: Vector3, radius: number) => {
    const b = a.clone()
    b.y -= limit
    const part = { from: a.toArray(), to: b.toArray(), radius }
    const region = ([lo, hi]: [number, number]) => {
      add(lo * limit - 0.01)
      add(hi * limit + 0.002)
    }
    for (const box of obstacles) segmentVolumeIntervals(part, box).forEach(region)
    if (roof) surfaceIntervals(a, b, radius, roof).forEach(region)
  }
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]!
    const anchor = n.anchors[span]
    if (!anchor?.normal || n.skippedSpans?.includes(span)) continue
    const a = path[i]!,
      b = path[i + 1]!
    const wall = nodes[anchor.nodeId]
    const dir = new Vector3(...anchor.normal).transformDirection(matrix)
    const count = Math.min(5, Math.ceil(a.distanceTo(b)))
    for (let j = 0; j < count; j++) {
      const p = a.clone().lerp(b, (j + 0.5) / count)
      if (wall?.type === 'wall' && isCurvedWall(wall)) {
        const { point, normal } = getWallCurveFrameAt(wall, getWallCurveParameter(wall, p.x, p.z))
        const sign = (p.x - point.x) * normal.x + (p.z - point.y) * normal.y < 0 ? -1 : 1
        dir.set(normal.x * sign, 0, normal.y * sign)
      }
      probe(p, n.cableRadius + 0.002)
      probe(p.addScaledVector(dir, reach), head)
    }
  }
  // Other props may only exist in the live scene, outside the wall/roof profile.
  const steps = [...boundaries].sort((a, b) => a - b)
  const suggestions = new Set<number>()
  let previous = 0
  for (const height of steps) {
    if (height - previous < 2) continue
    if (height - previous > 3) {
      suggestions.add(previous + 2)
      if (height - previous > 6) suggestions.add(Math.round((height + previous) / 2))
    }
    suggestions.add(height)
    previous = height
    if (suggestions.size >= 14) break
  }
  for (const h of [head * 2, limit / 4, limit / 2, limit * 0.75]) {
    const cm = Math.ceil(100 * h)
    if (cm <= limit * 100) suggestions.add(cm)
  }
  return [...suggestions].sort((a, b) => a - b)
}

export function followsPartitions(n: LightSettings) {
  return (
    n.mode === 'path' &&
    (n.fixture !== 'stake' || n.quickMount === 'path') &&
    !n.foliage &&
    (!n.quickMount ||
      n.quickMount === 'path' ||
      n.quickMount === 'window' ||
      n.quickMount === 'door' ||
      ((n.quickMount === 'wall' || n.quickMount === 'eave') && !!n.boundary))
  )
}

// Partition cuts are derived, never saved as a user-deleted support. The
// original arc length still determines the station of every surviving lamp.
export function wallGaps(
  n: LightSettings,
  cable: Vec3[],
  nodes: Readonly<Record<string, AnyNode>>,
  nearby?: PlacementVolume[],
) {
  const gaps = new Map<number, [number, number][]>()
  if (!followsPartitions(n) || cable.length < 2) return gaps
  const levelId = layoutLevel(n, nodes)
  const level = levelId && nodes[levelId]
  if (!level || level.type !== 'level') return gaps
  const hosts = new Set(n.anchors.map((a) => a.nodeId))
  for (const id of hosts) {
    const node = nodes[id]
    if ((node?.type === 'window' || node?.type === 'door') && node.parentId)
      hosts.add(node.parentId)
  }
  const world = levelTransform(n)
  const path = cable.map((p) => new Vector3(...p).applyMatrix4(world).toArray())
  const seated = n.frameSeat || n.boundary?.taut || n.quickMount === 'path'
  const radius = seated
    ? n.cableRadius + 0.002
    : n.quickMount
      ? surfaceOffset(n, new Vector3(0, 0, 1))
      : n.cableRadius + 0.003
  const extent = layoutBounds(n).getBoundingSphere(new Sphere())
  const reach =
    (n.boundary?.distance ?? 0) +
    2 * radius +
    extent.radius +
    extent.center.length() +
    (n.fixture === 'curtain' || n.fixture === 'icicle' ? n.dropLength * 1.2 : n.drop)
  const region = new Box3()
  for (const p of path) region.expandByPoint(new Vector3(...p))
  region.expandByScalar(reach)
  const obstacles: PlacementVolume[] = []
  if (seated) {
    for (const part of mountedParts(levelId, nodes)) {
      const point = new Vector3(...part.position)
      if (
        !hosts.has(part.sourceId!) &&
        region.distanceToPoint(point) <= Math.hypot(...part.dimensions)
      )
        obstacles.push(part)
    }
  }
  if (n.quickMount === 'wall') {
    const roofs = levelRoofSurfaces(levelId, nodes)
    if (roofs.length) {
      const probe = createRoofSurfaceProximityQuery(roofs, nodes)
      const thickness = Math.max(
        ...roofs.map(
          ({ segment }) =>
            (segment.deckThickness + segment.shingleThickness) /
            Math.max(0.25, Math.cos((segment.pitch * Math.PI) / 180)),
        ),
      )
      for (let i = 1; i < path.length; i++) {
        const cuts = roofShellCuts(
          new Vector3(...path[i - 1]!),
          new Vector3(...path[i]!),
          radius,
          probe,
          thickness,
        )
        if (cuts.length) gaps.set(i - 1, cuts)
      }
    }
  }
  for (const id of level.children) {
    const wall = nodes[id]
    if (wall?.type !== 'wall' || !wall.visible || wall.metadata?.isGhostPreview) continue
    // Contact with the support itself is intentional. A leaf swinging out of
    // this same wall is an independent obstacle, even for an anchored light.
    const supporting = hosts.has(id)
    if (supporting && !wall.children.length) continue
    if (!isCurvedWall(wall)) {
      let extra = wall.thickness ?? 0.2
      for (const child of wall.children) {
        const node = nodes[child]
        if (node?.type === 'door' || node?.type === 'window')
          extra = Math.max(extra, node.width, node.height)
      }
      const [x, z] = wall.start,
        [u, v] = wall.end
      if (
        Math.max(x, u) + extra < region.min.x ||
        Math.min(x, u) - extra > region.max.x ||
        Math.max(z, v) + extra < region.min.z ||
        Math.min(z, v) - extra > region.max.z
      )
        continue
    }
    for (const box of modelledWallVolumes(wall, nodes, supporting)) {
      // Exclude the exact supporting component from the coarse path mask.
      // Its actual triangles still participate in the fine contact check.
      if (box.sourceId && n.frameSeat && n.surfaceTargets.includes(box.sourceId)) continue
      obstacles.push(box)
    }
  }
  for (const box of obstacles) {
    let close = false
    for (let i = 0; i < path.length - 1; i++) {
      const from = path[i]!,
        to = path[i + 1]!
      const intervals = segmentVolumeIntervals({ from, to, radius }, box)
      if (
        nearby &&
        !close &&
        (intervals.length || segmentIntersectsVolume({ from, to, radius: reach }, box))
      )
        close = true
      for (const interval of intervals) {
        if (interval[1] - interval[0] < 1e-8) continue
        const cuts = gaps.get(i)
        if (cuts) cuts.push(interval)
        else gaps.set(i, [interval])
      }
    }
    if (close) nearby!.push(box)
  }
  for (const cuts of gaps.values()) cuts.sort((a, b) => a[0] - b[0])
  return gaps
}

// Triangle clearance alone leaves a false slot between the upper face
// and soffit of a roof. Between two surface crossings, one test tells
// which side of the shell the wire occupies. Separate roofs never pair.
function roofShellCuts(
  a: Vector3,
  b: Vector3,
  radius: number,
  probe: ReturnType<typeof createRoofSurfaceProximityQuery>,
  thickness: number,
) {
  const hits = surfaceIntervals(a, b, radius, probe)
  const cuts: [number, number][] = []
  const section = (lo: number, hi: number) => {
    if (hi <= lo) return
    const p = a.clone().lerp(b, (lo + hi) / 2)
    const above = probe(new Line3(p, p.clone().setY(p.y + thickness)), 0.0001)
    if (!above) return
    const below = probe(new Line3(p, p.clone().setY(p.y - thickness)), 0.0001)
    if (below?.targetId === above.targetId) cuts.push([lo, hi])
  }
  let start = 0
  for (const hit of hits) {
    section(start, hit[0])
    cuts.push(hit)
    start = hit[1]
  }
  section(start, 1)
  return cuts
}

function roofProbe(n: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  const level = layoutLevel(n, nodes)
  if (!level) return
  const surfaces = levelRoofSurfaces(level, nodes)
  if (surfaces.length) return createRoofSurfaceProximityQuery(surfaces, nodes)
}

// At a glancing junction the wire can clear the partition while the back
// plate or bulb on the other side of the pivot still enters the wall.
export function partitionCheck(
  n: LightSettings,
  nearby: PlacementVolume[],
  nodes: Readonly<Record<string, AnyNode>>,
  checkBranches: boolean,
) {
  const matrix = levelTransform(n)
  const rim = n.quickMount === 'rim' && n.boundary?.rim
  const support = rim && n.surfaceTargets[0] && nodes[n.surfaceTargets[0]]
  const level = support && resolveLevelId(support, nodes)
  const group = level && sceneRegistry.nodes.get(level)
  const probe =
    support && group && sceneRegistry.nodes.has(support.id)
      ? createSceneSurfaceProximityQuery({ targetIds: [support.id] })
      : n.quickMount === 'wall'
        ? roofProbe(n, nodes)
        : undefined
  if (!nearby.length && !probe) return
  if (group) matrix.premultiply(group.matrixWorld)
  const precise = probe && createPlacementClearance(probe)
  let blocked = false
  const test: ReturnType<typeof createPlacementClearance>['check'] = (a, b, r, motion) => {
    if (blocked) return
    if (nearby.length) {
      const part = { from: a.toArray(), to: b.toArray(), radius: r + 0.002 }
      blocked = nearby.some((box) => segmentIntersectsVolume(part, box))
    }
    if (!blocked && precise) {
      precise.check(a, b, r, motion)
      blocked = precise.result.collisions > 0
    }
  }
  // Only the main wire and socket are seated. A vertical branch can
  // cross a thin ledge even when the bulbs on either side both clear it.
  const seated = rim && !checkBranches
  const envelope = createLampEnvelope(n, matrix, layoutBounds(n), test, seated ? () => {} : test)
  return (lamp: Lamp) => {
    blocked = false
    if (precise) precise.result.collisions = 0
    envelope.lamp(lamp)
    return blocked
  }
}
