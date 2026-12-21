import {
  type AnyNode,
  collectRoofSurfaces,
  convexHull2D,
  type PolygonPoint2D as P,
  pointOnSegment,
  polygonsOverlap,
  roofOverlapEntry,
  roofPlanOverlapEntryOwns,
  segmentVolumeIntervals,
  unionPolygons,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import {
  getRoofSegmentSurfaceY,
  getRoofSegmentVisibleTopBounds,
  normalizeRoofSegmentTrim,
  type RoofSegmentNode,
} from '@pascal-app/core/schema'
import {
  createSurfaceProximityQuery,
  createSurfaceQuery,
  roofSegmentSurface,
  roofSurfaceMatrix,
  surfacesIntersect,
  tautSurfaceProfile,
} from '@pascal-app/viewer'
import { Line3, type Matrix4, Ray, Vector3 } from 'three'
import { facingEaves } from './eave-clearance'
import { LightSettings, type Vec3 } from './schema'

type Scene = Readonly<Record<string, AnyNode>>
type Edge = { a: P; b: P; normal: P }
const length = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])
const outlines = new WeakMap<RoofSegmentNode, Edge[]>()

export function roofProbe(s: RoofSegmentNode) {
  const targets = [{ id: s.id, object: roofSegmentSurface(s) }]
  const cast = createSurfaceQuery()
  const proximity = createSurfaceProximityQuery()
  return {
    cast: (origin: Vector3, direction: Vector3, far: number) =>
      cast(new Ray(origin, direction), targets, { far }),
    clear: (a: Vector3, b: Vector3, radius: number, inverse: Matrix4) => {
      const line = new Line3(a.clone().applyMatrix4(inverse), b.clone().applyMatrix4(inverse))
      return !proximity(line, radius + 0.001, targets)
    },
  }
}
function footprint(s: RoofSegmentNode): P[] {
  const trim = normalizeRoofSegmentTrim(s)
  if (!trim.frontLeftX && !trim.frontRightX && !trim.backLeftX && !trim.backRightX) {
    const b = getRoofSegmentVisibleTopBounds(s)
    return [
      [b.minX, b.maxZ],
      [b.maxX, b.maxZ],
      [b.maxX, b.minZ],
      [b.minX, b.minZ],
    ]
  }
  // The four standard shells are convex before union. Cut planes intersect
  // the overhang beyond the wall footprint, so use the actual cut mesh.
  const g = roofSegmentSurface(s).geometry,
    pos = g.getAttribute('position'),
    points: P[] = []
  for (let i = 0; i < (g.index?.count ?? pos.count); i++) {
    const j = g.index?.getX(i) ?? i
    points.push([pos.getX(j), pos.getZ(j)])
  }
  const p = convexHull2D(points).reverse()
  // Collapse CSG slivers smaller than the placement skin.
  for (let i = p.length - 1; i >= 0 && p.length > 3; i--) {
    const a = p[(i + p.length - 1) % p.length]!,
      b = p[i]!,
      c = p[(i + 1) % p.length]!
    const area = Math.abs((a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]))
    if (area < 0.0005 * length(a, c)) p.splice(i, 1)
  }
  return p
}

function edges(ring: P[]) {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!,
      d = length(a, b)
    const normal: P = [(a[1] - b[1]) / d, (b[0] - a[0]) / d]
    return { a, b, normal }
  })
}

// Intersect the original support line with the actual external runs, keeping
// the original station distances and the seed on both sides of a hidden seam.
export function exposedEaves(
  nodes: Scene,
  id: string,
  distance: number,
  cableRadius = LightSettings.shape.cableRadius.parse(undefined),
  scoped = false,
) {
  const clearance = cableRadius + 0.002
  const host = nodes[id]
  const roof = host?.parentId && nodes[host.parentId]
  if (host?.type !== 'roof-segment' || !roof || roof.type !== 'roof' || !host.visible) return
  const entries = collectRoofSurfaces(roof, nodes)
  if (entries.length < 2) return
  const plans = entries.map((e) => plan(e.segment, nodes, e.elevationOffset))
  const seed = plans.find((p) => p.s.id === id)
  if (!seed) return
  const group = takeConnected(seed, new Set(plans))
  // Other roofs can occlude the edited perimeter but never acquire its
  // attachments. Only split a shared parent when both rings existed first.
  const reserved = facingEaves(nodes, entries, distance, new Set(group.map((p) => p.s.id)))
  const crop = scoped || group.some((p) => p.s.parentId !== roof.id)
  if (!crop && !reserved.length) return
  const runs = crop ? roofRuns(nodes, id, projectedOutlines(group)) : []
  const outline = runs.map((run, i) => {
    const edge = eaveRun(runs, i, distance)
    const a = edge[0]!.point,
      b = edge.at(-1)!.point
    const setback = (other: Run) => {
      if (other.host.s.id === run.host.s.id) return 0
      const cos = run.normal[0] * other.normal[0] + run.normal[1] * other.normal[1]
      return clearance / Math.sqrt(Math.max(0.01, (1 + cos) / 2))
    }
    return {
      owner: run.host.s.id,
      a,
      b,
      start: setback(runs[(i + runs.length - 1) % runs.length]!),
      end: setback(runs[(i + 1) % runs.length]!),
    }
  })
  return (owner: string, a: Vec3, b: Vec3) => {
    const dx = b[0] - a[0],
      dz = b[2] - a[2]
    const scale = Math.hypot(dx, dz)
    let visible: [number, number][] = crop ? [] : [[0, 1]]
    for (const edge of outline) {
      if (edge.owner !== owner) continue
      if (scale < 1e-7) {
        if (Math.hypot(edge.b[0] - a[0], edge.b[2] - a[2]) < 1e-5) visible.push([0, 1])
        continue
      }
      const onLine = (p: Vec3) => Math.abs((p[0] - a[0]) * dz - (p[2] - a[2]) * dx) < scale * 1e-5
      if (!onLine(edge.a) || !onLine(edge.b)) continue
      const along = (p: Vec3) => ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / (scale * scale)
      const from = Math.max(0, along(edge.a) + edge.start / scale),
        to = Math.min(1, along(edge.b) - edge.end / scale)
      if (to - from > 1e-7) visible.push([from, to])
    }
    for (const obstacle of reserved) {
      for (const [lo, hi] of segmentVolumeIntervals(
        { from: a, to: b, radius: clearance },
        obstacle,
      )) {
        if (hi - lo < 1e-7) continue
        const next: [number, number][] = []
        for (const [start, end] of visible) {
          if (start < lo) next.push([start, Math.min(end, lo)])
          if (end > hi) next.push([Math.max(start, hi), end])
        }
        visible = next
      }
    }
    return visible.sort((a, b) => a[0] - b[0])
  }
}
export function eaveIntervals(
  nodes: Scene,
  runs: Run[],
  distance: number,
  cableRadius?: number,
  scoped = false,
) {
  const outer = exposedEaves(nodes, runs[0]!.host.s.id, distance, cableRadius, scoped)
  if (!outer) return
  const parts = runs.map((run, i) => {
    const edge = eaveRun(runs, i, distance)
    const a = edge[0]!.point,
      b = edge.at(-1)!.point
    return { intervals: outer(run.host.s.id, a, b), length: Math.hypot(b[0] - a[0], b[2] - a[2]) }
  })
  return parts.some(
    (p) => p.intervals.length !== 1 || p.intervals[0]![0] > 1e-6 || p.intervals[0]![1] < 1 - 1e-6,
  )
    ? parts
    : undefined
}

export function roofFaces(s: RoofSegmentNode) {
  let faces = outlines.get(s)
  if (!faces) {
    faces = edges(footprint(s))
    outlines.set(s, faces)
  }
  return faces
}

function plan(s: RoofSegmentNode, nodes: Scene, offset = 0) {
  const roof = s.parentId && nodes[s.parentId]
  const frame = nodeLevelFrame(s.id, nodes)
  const ring = roofFaces(s).map(({ a }) => {
    const p = transformPoint(frame, [a[0], 0, a[1]])
    return [p[0], p[2]] as P
  })
  const local = ([x, z]: P): P =>
    [0, 2].map((i) => {
      const a = frame.axes[i]!
      return (x - frame.position[0]) * a[0] + (z - frame.position[2]) * a[2]
    }) as P
  return {
    s,
    ring,
    faces: edges(ring),
    local,
    base: frame.position[1] + offset,
    matrix: roofSurfaceMatrix(frame, offset),
    identity:
      roof && roof.type === 'roof'
        ? roofOverlapEntry(roof, s, nodes)
        : { roofId: s.parentId!, segmentId: s.id, width: s.width, depth: s.depth },
  }
}
type Plan = ReturnType<typeof plan>
type Run = Edge & { host: Plan; face: number; key: string }

function owner(edge: Edge, plans: Plan[]): Run {
  const { a, b } = edge
  const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let selected: Run | undefined
  for (const host of plans) {
    const face = host.faces.findIndex((f) => pointOnSegment(mid, f.a, f.b, 1e-5))
    if (face < 0) continue
    if (!selected || roofPlanOverlapEntryOwns(host.identity, selected.host.identity)) {
      const n = roofFaces(host.s)[face]!.normal
      const key =
        host.s.id +
        '@' +
        [Math.sign(Math.round(n[0] * 1000)), Math.sign(Math.round(n[1] * 1000))].join()
      selected = { ...edge, host, face, key }
    }
  }
  if (!selected) throw new Error('这处屋檐没有稳定的支撑面，请选择相邻实边。')
  return selected
}

function connected(a: Plan, b: Plan) {
  return (
    polygonsOverlap(a.ring, b.ring) &&
    surfacesIntersect(
      roofSegmentSurface(a.s).geometry,
      roofSegmentSurface(b.s).geometry,
      a.matrix.clone().invert().multiply(b.matrix),
    )
  )
}

// Plan projection alone can join an upper storey to a lower one. Only union
// connected shells, including transitive contacts through a third segment.
export function roofIslands(nodes: Scene, id: string, sections?: readonly string[]) {
  const node = nodes[id]
  const roof = node?.type === 'roof' ? node : node?.parentId ? nodes[node.parentId] : null
  if (roof?.type !== 'roof') throw new Error('请点选具体的屋檐。')
  const ids = new Set<string>(roof.children)
  if (node?.type === 'roof-segment') ids.add(id)
  const plans: Plan[] = []
  for (const key of ids) {
    const s = nodes[key]
    if (sections && !sections.includes(key)) continue
    if (s?.type === 'roof-segment' && s.visible && !s.metadata?.isGhostPreview)
      plans.push(plan(s, nodes))
  }
  const pending = new Set(plans)
  return plans.flatMap((seed) =>
    pending.has(seed) ? projectedOutlines(takeConnected(seed, pending)) : [],
  )
}

function takeConnected(seed: Plan, pending: Set<Plan>) {
  pending.delete(seed)
  const group = [seed]
  for (const member of group) {
    for (const candidate of pending) {
      if (!connected(member, candidate)) continue
      pending.delete(candidate)
      group.push(candidate)
    }
  }
  return group
}

function projectedOutlines(group: Plan[]): { ids: string[]; runs: Run[] }[] {
  const rings = unionPolygons(group.map((p) => p.ring))
  return rings.map((ring) => {
    const runs = edges(ring.reverse()).map((edge) => owner(edge, group))
    return {
      ids:
        rings.length === 1 ? group.map((p) => p.s.id) : [...new Set(runs.map((r) => r.host.s.id))],
      runs: orderRuns(runs),
    }
  })
}

// Recognize a saved outline authored before tier separation. Only for matching
// existing anchors, never for generating a new installation.
export function previousRoofProjection(nodes: Scene, ids: string[]) {
  const group = ids.flatMap((id) => {
    const s = nodes[id]
    return s?.type === 'roof-segment' && s.visible ? [plan(s, nodes)] : []
  })
  if (group.length !== ids.length || new Set(group.map((p) => p.s.parentId)).size !== 1) return
  const rings = projectedOutlines(group)
  return rings.length === 1 ? rings[0]!.runs : undefined
}

export function roofRuns(nodes: Scene, id: string, islands = roofIslands(nodes, id)) {
  const selected =
    nodes[id]?.type === 'roof-segment'
      ? islands.find((group) => group.ids.includes(id))
      : islands[0]
  if (!selected) throw new Error('这里没有可见的屋檐。')
  return selected.runs
}

function orderRuns(runs: Run[]) {
  // The first facade faces the front of the scene. All following edges,
  // including diagonal cuts and the returns of an L, follow clockwise.
  let start = 0
  for (let i = 1; i < runs.length; i++) {
    const a = runs[i]!,
      b = runs[start]!
    if (
      a.normal[1] > b.normal[1] + 1e-6 ||
      (Math.abs(a.normal[1] - b.normal[1]) < 1e-6 &&
        (a.a[1] > b.a[1] + 1e-6 || (Math.abs(a.a[1] - b.a[1]) < 1e-6 && a.a[0] < b.a[0])))
    )
      start = i
  }
  const ordered = runs.slice(start).concat(runs.slice(0, start))
  const seen = new Map<string, number>()
  for (const run of ordered) {
    const copy = seen.get(run.key) ?? 0
    seen.set(run.key, copy + 1)
    run.key += '#' + copy
  }
  return ordered
}

export function offsetCorner(p: P, a: P, b: P, d: number): P {
  const scale = d / Math.max(0.04, 1 + a[0] * b[0] + a[1] * b[1])
  return [p[0] + (a[0] + b[0]) * scale, p[1] + (a[1] + b[1]) * scale]
}
export function roofStops(s: RoofSegmentNode, u: P, v: P) {
  const stops = [0, 1]
  if (s.roofType === 'gable' && u[1] * v[1] < -1e-8) stops.splice(1, 0, u[1] / (u[1] - v[1]))
  return stops.map((t) => {
    const x = u[0] + (v[0] - u[0]) * t,
      z = u[1] + (v[1] - u[1]) * t
    return { x, z, y: getRoofSegmentSurfaceY(s, x, z), t }
  })
}
export function eaveRun(runs: Run[], i: number, d: number, taut = false) {
  const run = runs[i]!,
    s = run.host.s
  const before = runs[(i + runs.length - 1) % runs.length]!,
    after = runs[(i + 1) % runs.length]!
  const a = offsetCorner(run.a, before.normal, run.normal, d),
    b = offsetCorner(run.b, run.normal, after.normal, d)
  const u = run.host.local(run.a),
    v = run.host.local(run.b)
  if (taut) {
    const profile = tautSurfaceProfile(
      [{ id: s.id, object: roofSegmentSurface(s) }],
      run.host.matrix,
      new Vector3(run.a[0], 0, run.a[1]),
      new Vector3(run.b[0], 0, run.b[1]),
      new Vector3(0, 1, 0),
    )
    if (profile)
      return profile.map(({ t, height }) => ({
        id: s.id,
        t,
        point: [a[0] + (b[0] - a[0]) * t, height, a[1] + (b[1] - a[1]) * t] as Vec3,
        normal: [run.normal[0], 0, run.normal[1]] as Vec3,
      }))
  }
  return roofStops(s, u, v).map(({ t, y: surfaceY }) => {
    const y = run.host.base + surfaceY - 0.04
    const point: Vec3 = [a[0] + (b[0] - a[0]) * t, y, a[1] + (b[1] - a[1]) * t]
    const normal: Vec3 = [run.normal[0], 0, run.normal[1]]
    return { id: s.id, point, normal, t }
  })
}

// Only the chosen roof can be edited. Include neighbours under the same
// footprint for the comparison camera, even when their shells never touch.
export function comparisonEaves(nodes: Scene, id: string) {
  const host = nodes[id]
  const roof = host?.type === 'roof' ? host : host?.parentId && nodes[host.parentId]
  if (!roof || roof.type !== 'roof') return []
  const entries = collectRoofSurfaces(roof, nodes)
  const own = entries.filter((e) => e.roof.id === roof.id).map((e) => plan(e.segment, nodes))
  return entries.flatMap((e) => {
    if (e.roof.id === roof.id) return []
    const candidate = plan(e.segment, nodes, e.elevationOffset)
    return own.some((p) => polygonsOverlap(candidate.ring, p.ring)) ? [candidate] : []
  })
}
