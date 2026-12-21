import {
  type AnyNode,
  getWallChordFrame,
  getWallCurveFrameAt,
  getWallCurveLength,
  getWallCurveParameter,
  getWallFaceLoops,
  getWallThickness,
  isLevelAtSiteDatum,
  levelBaseElevationAt,
  type WallNode,
  wallAttachmentHeights,
} from '@pascal-app/core'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import { Vector3 } from 'three'
import { guideAnchor } from './attachment'
import { eaveIntervals, eaveRun, roofIslands, roofRuns } from './roof-perimeter'
import type { LightSettings, Vec3 } from './schema'

type Scene = Record<string, AnyNode>
type P = [number, number]
export type Boundary = NonNullable<LightSettings['boundary']>
export const defaultBoundary: Boundary = {
  range: 'loop',
  side: 'both',
  distance: 0.12,
  edge: 0,
  reverse: false,
}
const delta = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]]
const unit = ([x, z]: P): P => {
  const len = Math.hypot(x, z) || 1
  return [x / len, z / len]
}
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1]
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0]
const shifted = (a: P, d: P, n: number): P => [a[0] + d[0] * n, a[1] + d[1] * n]
const left = ([x, z]: P): P => [-z, x]
function supports(
  nodes: Scene,
  source: { id: string; point: Vec3; normal?: Vec3 }[],
  closed: boolean,
  boundary: Boundary,
) {
  const points = source.map((p) => p.point)
  const anchors = source.map(({ id, point, normal }, index) =>
    guideAnchor(nodes, id, point, index, normal),
  )
  return {
    boundary,
    points,
    anchors,
    closed,
    surfaceTargets: [...new Set(source.map((p) => p.id))],
  }
}

// Preserve the elevation at each physical end of a wall. Interior and exterior
// loops visit the same corner in opposite directions.
export function carryWallEdits(
  nodes: Scene,
  before: LightSettings,
  after: ReturnType<typeof wallTop>,
) {
  const count = before.points.length
  const edges = new Map(
    before.anchors.slice(0, before.closed ? count : count - 1).map((a) => [a.nodeId, a.index]),
  )
  const heights = new Map<number, number>()
  const skippedSpans: number[] = []
  for (const a of after.anchors.slice(0, after.closed ? after.points.length : -1)) {
    const old = edges.get(a.nodeId)
    if (old === undefined) continue
    const start = before.points[old]!,
      end = before.points[(old + 1) % count]!
    const p = after.points[a.index]!
    const reverse =
      Math.hypot(start[0] - p[0], start[2] - p[2]) > Math.hypot(end[0] - p[0], end[2] - p[2])
    heights.set(a.index, (reverse ? end : start)[1])
    heights.set((a.index + 1) % after.points.length, (reverse ? start : end)[1])
    if (after.closed && before.skippedSpans?.includes(old)) skippedSpans.push(a.index)
  }
  const wall = nodes[before.anchors[0]!.nodeId]
  const lift =
    wall?.type === 'wall'
      ? before.points[0]![1] - (wallAttachmentHeights(wall, nodes).top - 0.14)
      : 0
  for (const a of after.anchors) {
    const point = after.points[a.index]!
    point[1] = heights.get(a.index) ?? point[1] + lift
    after.anchors[a.index] = guideAnchor(nodes, a.nodeId, point, a.index, a.normal)
  }
  return skippedSpans.length ? skippedSpans : undefined
}

export function wallTop(
  nodes: Scene,
  wall: WallNode,
  config: Boundary,
  normal?: Vec3,
  firstPick = false,
) {
  const walls = Object.values(nodes).filter(
    (w): w is WallNode => w.type === 'wall' && w.visible && w.parentId === wall.parentId,
  )
  const f = getWallChordFrame(wall)
  const facing = normal ? normal[0] * f.normal.x + normal[2] * f.normal.y : 0
  const back = Math.abs(facing) > 0.1 ? facing < 0 : config.reverse
  const loops = getWallFaceLoops(walls)
  const outer = loops.exterior.find((loop) => loop.some((part) => part.wallId === wall.id))
  const outward = outer?.find((part) => part.wallId === wall.id)?.face
  const face = back ? 'back' : 'front'
  // Older automatic paths always followed a room, even when their reverse
  // flag pointed outdoors. Only a new surface pick or explicit choice opts in.
  const exterior = outer
    ? Math.abs(facing) > 0.1
      ? outward === face
      : (config.exterior ??
        (firstPick && (wall.frontSide === 'exterior' || wall.backSide === 'exterior')))
    : undefined
  const room =
    loops.interior.find((loop) =>
      loop.some((part) => part.wallId === wall.id && part.face === face),
    ) ?? loops.interior.find((loop) => loop.some((part) => part.wallId === wall.id))
  const faces = (exterior ? outer : room) ?? []
  const edges: { wall: WallNode; a: P; b: P }[] = []
  for (const face of faces) {
    const a = face.points[0]!,
      b = face.points.at(-1)!
    const last = edges.at(-1)
    if (last?.wall.id === face.wallId) last.b = b
    else edges.push({ wall: nodes[face.wallId] as WallNode, a, b })
  }
  if (edges.length > 1 && edges.at(-1)!.wall.id === edges[0]!.wall.id) {
    edges[0]!.a = edges.pop()!.a
  }
  const first = edges.findIndex((e) => e.wall.id === wall.id)
  const single = first < 0
  const ordered = single
    ? [{ wall, a: wall.start, b: wall.end }]
    : [...edges.slice(first), ...edges.slice(0, first)]
  const closed = !single && config.range === 'loop' && !(firstPick && exterior)
  const side = single && back ? -1 : 1
  const segments = ordered.map(({ wall: w, a, b }) => {
    const direction = getWallCurveParameter(w, ...b) >= getWallCurveParameter(w, ...a) ? 1 : -1
    const distance = getWallThickness(w) / 2 + config.distance
    const y = wallAttachmentHeights(w, nodes).top - 0.14
    const at = (t: number) => {
      const { point, tangent, normal } = getWallCurveFrameAt(w, t)
      const norm: P = [normal.x * side * direction, normal.y * side * direction]
      return {
        point: shifted([point.x, point.y], norm, distance),
        dir: [tangent.x, tangent.y] as P,
        norm,
      }
    }
    return { a, id: w.id, y, at, near: (p: P) => at(getWallCurveParameter(w, ...p)) }
  })
  const source = segments.map((e, i) => {
    const prev = segments[(i + segments.length - 1) % segments.length]!
    let corner = e.a
    // Intersect offset tangents again at the new corner on curved faces.
    for (let pass = 0; pass < 8; pass++) {
      const u = e.near(corner),
        v = prev.near(corner)
      const d = cross(u.dir, v.dir)
      const t = Math.abs(d) < 1e-6 ? 0 : cross(delta(v.point, u.point), v.dir) / d
      const p = shifted(u.point, u.dir, Math.abs(t) < 1 ? t : 0)
      if (Math.hypot(...delta(p, e.a)) > Math.max(1, config.distance * 3)) break
      const converged = Math.hypot(...delta(corner, p)) < 1e-7
      corner = p
      if (converged) break
    }
    const { norm } = e.near(corner)
    return {
      id: e.id,
      point: [corner[0], e.y, corner[1]] as Vec3,
      normal: [norm[0], 0, norm[1]] as Vec3,
    }
  })
  if (single) {
    const e = segments[0]!
    const inset = Math.min(0.25, 0.08 / Math.max(0.01, getWallCurveLength(wall)))
    for (const [index, t] of [inset, 1 - inset].entries()) {
      const { point, norm } = e.at(t)
      source[index] = { id: e.id, point: [point[0], e.y, point[1]], normal: [norm[0], 0, norm[1]] }
    }
  } else if (!closed) {
    const i = config.edge % source.length
    const a = source[i]!,
      b = source[(i + 1) % source.length]!
    source.splice(0, source.length, a, { ...a, point: [b.point[0], a.point[1], b.point[2]] })
  }
  return supports(nodes, source, closed, {
    ...config,
    reverse: faces.find((part) => part.wallId === wall.id)?.face === 'back' || (single && back),
    exterior,
    range: closed ? 'loop' : 'edge',
  })
}

export function roofEdge(nodes: Scene, id: string, config: Boundary) {
  return roofOutline(nodes, id, config).path
}

export function roofOutline(
  nodes: Scene,
  id: string,
  config: Boundary,
  runs = roofRuns(nodes, id, roofIslands(nodes, id, config.sections)),
) {
  const closed = config.range === 'loop',
    first = config.edge % runs.length
  const source: { id: string; point: Vec3; normal: Vec3 }[] = []
  const stations: number[] = [],
    keys: string[] = [],
    labels: string[] = []
  const count = closed ? runs.length : 1
  const profiles = Array.from({ length: count }, (_, k) =>
    eaveRun(runs, (first + k) % runs.length, config.distance, config.taut),
  )
  for (let k = 0; k < count; k++) {
    const run = runs[(first + k) % runs.length]!
    const nextIndex = (first + k + 1) % runs.length
    const next = closed
      ? profiles[(k + 1) % count]![0]!
      : eaveRun(runs, nextIndex, config.distance, config.taut)[0]!
    const profile = profiles[k]!
    const station = keys.length
    keys.push(run.key)
    for (const [j, p] of profile.entries()) {
      if (closed && j === profile.length - 1) {
        if (Math.abs(p.point[1] - next.point[1]) < 0.005) continue
        // A change of roof height needs a wire return at the corner.
        // Keep the two ends attached to their own roof, without a fake jaw.
        stations.push(keys.length)
        keys.push(run.key + '/return')
      } else stations.push(station + p.t)
      labels.push(
        p.t === 0
          ? run.key
          : p.t !== 1
            ? run.key + '/ridge'
            : Math.abs(p.point[1] - next.point[1]) < 0.005
              ? runs[nextIndex]!.key
              : run.key + '/return',
      )
      source.push(p)
    }
  }
  const path = supports(nodes, source, closed, { ...config, edge: first })
  // Selection and the first clockwise corner may be on different segments.
  // If this island separates, follow the selected host, independent of rotation.
  const target = nodes[id]
  const preferred = target?.type === 'roof' ? target.children[0] : id
  if (closed && preferred && path.surfaceTargets.includes(preferred)) {
    path.surfaceTargets = [preferred, ...path.surfaceTargets.filter((key) => key !== preferred)]
  }
  return {
    path,
    stations,
    keys,
    labels,
  }
}

// Scope changes share physical corners. Keep hidden edges in this draft only,
// so switching back to the loop recovers prior lifts and intentionally empty spans.
export type EaveEdits = {
  corners: Map<string, { height: number; skip: boolean }>
  scopes: Map<string, { boundary: Boundary; loopEdge: number }>
}
export function previewEave(
  nodes: Scene,
  id: string,
  config: Boundary,
  current?: LightSettings,
  edits?: EaveEdits,
) {
  const islands = roofIslands(nodes, id, config.sections)
  const runs = roofRuns(nodes, id, islands)
  const keyOf = (r: typeof runs) => r[0]!.host.s.id
  const previous = current?.surfaceTargets[0]
  const oldRuns = previous && islands.find((group) => group.ids.includes(previous))?.runs
  const scopes = new Map(current ? edits?.scopes : undefined)
  const memory = new Map(current ? edits?.corners : undefined)
  if (current?.boundary && oldRuns && previous) {
    const old = roofOutline(nodes, previous, current.boundary, oldRuns)
    const key = keyOf(oldRuns)
    scopes.set(key, {
      boundary: current.boundary,
      loopEdge: current.closed
        ? current.boundary.edge
        : (scopes.get(key)?.loopEdge ?? current.boundary.edge),
    })
    for (const [i, key] of old.labels.entries()) {
      const point = current.points[i]
      if (!point) continue
      const last = !current.closed && i === current.points.length - 1
      const skip = last ? memory.get(key)?.skip : current.skippedSpans?.includes(i)
      memory.set(key, { height: point[1], skip: !!skip })
    }
  }
  // Switching tiers is reversible while previewing. Never apply the lower
  // tier's absolute heights or empty spans to a different roof.
  const saved = scopes.get(keyOf(runs))
  let scope: Boundary =
    oldRuns && oldRuns !== runs
      ? { ...(saved?.boundary ?? defaultBoundary), taut: config.taut, distance: config.distance }
      : config.range === 'loop' && saved && config.contact === undefined
        ? { ...config, edge: saved.loopEdge }
        : config
  if (scope.range === 'edge') {
    const parts = eaveIntervals(nodes, runs, scope.distance, current?.cableRadius, !!scope.sections)
    if (parts) {
      const next = runs
        .map((_, i) => (scope.edge + i) % runs.length)
        .find((i) => parts[i]!.intervals.length)
      if (next !== undefined) scope = { ...scope, edge: next }
    }
  }
  const { path, labels, stations, keys } = roofOutline(nodes, id, scope, runs)
  const skippedSpans: number[] = []
  for (const [i, key] of labels.entries()) {
    const edit = memory.get(key)
    if (!edit) continue
    const a = path.anchors[i]!,
      p = path.points[i]!
    a.localPosition[1] += edit.height - p[1]
    p[1] = edit.height
    if (edit.skip && (path.closed || i + 1 < labels.length)) skippedSpans.push(i)
  }
  return { path, stations, keys, memory: { corners: memory, scopes }, skippedSpans }
}

function walkEdges(ring: P[]) {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!,
      v = delta(b, a)
    return {
      a,
      b,
      length: Math.hypot(...v),
      dir: unit(v),
      points: [
        [a[0], 0, a[1]],
        [b[0], 0, b[1]],
      ] as Vec3[],
    }
  })
}

type WalkEdge = ReturnType<typeof walkEdges>[number]

// An opposite bank has to be reachable across the pavement in BOTH directions.
// Never skip over a notch, a cutout or a non-parallel boundary to find a match.
function oppositeBank(anchor: WalkEdge, sides: WalkEdge[], barriers: WalkEdge[], inside: number) {
  const across = (edge: WalkEdge) => {
    const mid = shifted(edge.a, edge.dir, edge.length / 2)
    let nearest: WalkEdge | undefined
    let distance = Infinity
    for (const other of barriers) {
      if (other === edge) continue
      const a = delta(other.a, mid)
      const along = dot(a, edge.dir),
        span = dot(delta(other.b, other.a), edge.dir)
      if (Math.abs(span) < 1e-8) continue
      const t = -along / span
      if (t < 0 || t > 1) continue
      const d = inside * cross(edge.dir, shifted(a, other.dir, t * other.length))
      if (d > 1e-8 && d < distance) {
        distance = d
        nearest = other
      }
    }
    return nearest
  }
  const bank = across(anchor)
  if (
    !bank ||
    !sides.includes(bank) ||
    dot(bank.dir, anchor.dir) >= -0.85 ||
    Math.hypot(...delta(bank.a, anchor.b)) < 1e-8 ||
    Math.hypot(...delta(bank.b, anchor.a)) < 1e-8 ||
    across(bank) !== anchor
  )
    return
  // A narrow indentation can miss both midpoints. Reject intrusions anywhere
  // in the common projected run, without discarding a valid L-shaped arm.
  const axis = unit(delta(anchor.dir, bank.dir))
  const start = Math.max(dot(anchor.a, axis), dot(bank.b, axis))
  const end = Math.min(dot(anchor.b, axis), dot(bank.a, axis))
  for (const { a } of barriers) {
    const along = dot(a, axis)
    if (along <= start + 1e-8 || along >= end - 1e-8) continue
    if (
      inside * cross(anchor.dir, delta(a, anchor.a)) > 1e-8 &&
      inside * cross(bank.dir, delta(a, bank.a)) > 1e-8
    )
      return
  }
  return bank
}

function stakeSelection(nodes: Scene, id: string, config: Boundary, hit?: Vec3) {
  const slab = nodes[id]
  if (slab?.type !== 'slab' || !slab.parentId || slab.polygon.length < 3)
    throw new Error('请选择有边界的铺装或切到贝塞尔。')
  if (!isLevelAtSiteDatum(nodes, slab.parentId)) throw new Error('请在地面楼层选择室外铺装。')
  const ring = walkEdges(slab.polygon)
  const sides = ring.filter((edge) => edge.length > 0.08)
  if (!sides.length) throw new Error('这段边界太短。')
  // Preserve existing saved edge numbers (offsets from the longest usable edge).
  const first = sides.indexOf(sides.reduce((a, b) => (a.length >= b.length ? a : b)))
  const clicked = hit && nearestSurfaceEdges(sides, new Vector3(...hit), true)[0]
  const anchor = clicked?.edge ?? sides[(first + config.edge) % sides.length]!
  const edge = (sides.indexOf(anchor) - first + sides.length) % sides.length
  const inside = Math.sign(ring.reduce((sum, e) => sum + cross(e.a, e.b), 0))
  const bank = oppositeBank(anchor, sides, [...ring, ...slab.holes.flatMap(walkEdges)], inside)
  // Use one travel direction for either bank, independent of polygon winding.
  const axis = bank ? delta(anchor.dir, bank.dir) : anchor.dir
  const dominant = Math.abs(axis[0]) > Math.abs(axis[1]) ? axis[0] : axis[1]
  const forward = dominant >= 0
  const edgeSide: 'left' | 'right' = inside * dominant > 0 ? 'left' : 'right'
  let side = bank ? config.side : edgeSide
  if (hit && clicked && bank) {
    // The central fifth keeps one-click dual rows. Else choose the actual pick.
    const other = nearestSurfaceEdges([bank], new Vector3(...hit), true)[0]!
    side = clicked.distance * 1.5 >= other.distance ? 'both' : edgeSide
  }
  return {
    boundary: { ...config, edge, side },
    paired: !!bank,
    edgeSide,
    anchor,
    bank,
    forward,
    inside,
    level: slab.parentId,
  }
}

export function stakeBoundary(nodes: Scene, id: string, config: Boundary, hit?: Vec3) {
  const { boundary, paired, edgeSide } = stakeSelection(nodes, id, config, hit)
  return { boundary, paired, edgeSide }
}

export function stakePaths(nodes: Scene, id: string, config: Boundary, spacing: number) {
  const { boundary, edgeSide, anchor, bank, forward, inside, level } = stakeSelection(
    nodes,
    id,
    config,
  )
  const chosen = boundary.side === 'both' ? (['left', 'right'] as const) : [boundary.side]
  return chosen.map((side) => {
    const edge = side === edgeSide ? anchor : bank!
    const along = side === edgeSide ? forward : !forward
    const a = along ? edge.a : edge.b
    const direction = along ? edge.dir : (edge.dir.map((v) => -v) as P)
    const offset = shifted(a, left(edge.dir), -inside * boundary.distance)
    // Centre the end stakes within their share of the walk. Placing
    // them exactly on the endpoint puts them in the crossing path or wall.
    // Interior obstructions still go through the full placement check.
    const inset = Math.min(spacing / 2, edge.length / 4)
    const samples = [inset, edge.length - inset].map((distance) => {
      const [x, z] = shifted(offset, direction, distance)
      const y = levelBaseElevationAt(nodes, level, x, z)
      return { id, point: [x, y + 0.014, z] as Vec3 }
    })
    return supports(nodes, samples, false, { ...boundary, side })
  })
}
