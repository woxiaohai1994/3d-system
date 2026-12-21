import {
  type AnyNode,
  interpolatePathPoint,
  levelBaseElevationAt,
  levelBaseNormalAt,
  locatePathDistance,
  type PlacementVolume,
  pathLengths,
  pathPointDistance,
  sampleBezierSpan,
  useScene,
} from '@pascal-app/core'
import { connectedPathCuts } from '@pascal-app/editor/surfaces'
import { Vector3 } from 'three'
import { formAllowed, formTraces, shapeCable } from './line-form'
import { spread } from './spread'
import { wrapRise } from './appearance'
import { guideAnchor } from './attachment'
import { bulbColor, seededRandom } from './bulb-colors'
import { layoutBounds, surfaceOffset } from './bulb-shape'
import { canopyRows } from './canopy'
import { type ClipMount, clipDirection, clipFittings } from './clip-mount'
import { dropFactor, dropQuery, hasDrops } from './drop-path'
import { eaveClearance } from './eave-clearance'
import { fencePostCheck, fenceTurnCheck, railSection } from './fence-guide'
import { layoutLevel } from './layout-level'
import { isBrokenSpan, pathHandles, spanKind } from './light-path'
import { exposedEaves } from './roof-perimeter'
import { type LightSettings, MAX_BULBS, parseLightSettings, type Vec3 } from './schema'
import { surfaceSocket } from './surface-socket'
import { partitionCheck, socketReach, wallGaps, wallStationFit } from './wall-gaps'
import { wallGuide } from './wall-guide'

export { bulbColor, seededRandom } from './bulb-colors'

export type Lamp = {
  /** Position in the unmasked light sequence, independent of the instance buffer. */
  station: number
  position: Vec3
  tangent: Vec3
  branch: Vec3
  axialRotation: number
  mount: Vec3
  color: string
  scale: number
  tilt: Vec3
  phase: number
  weight: number
  axis?: Vec3
  pin?: Vec3
  clip?: ClipMount
  clipNormal?: Vec3
}
export type LightLayout = {
  cable: Vec3[]
  runs: Vec3[][]
  wireRunCount?: number
  hem?: Vec3
  hemHeight?: number
  effectiveDropLength?: number
  skippedClips?: number
  roofColumns?: number
  shortenedColumns?: number
  coveredEave?: boolean
  skippedColumns: number
  visibleColumns?: number
  floorColumns?: number
  doorwayColumns?: number
  bulbs: Lamp[]
  length: number
  requested: number
  warnings: string[]
  blockedSpans?: number[]
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function levelXZ(n: LightSettings, p: Vec3) {
  const angle = n.rotation[1],
    c = Math.cos(angle),
    s = Math.sin(angle)
  return [p[0] * c + p[2] * s + n.position[0], p[2] * c - p[0] * s + n.position[2]] as const
}
function inAttachmentFrame([origin, x, y, z]: NonNullable<LightSettings['scatterFrame']>, p: Vec3) {
  return origin.map(
    (v, i) => v + (x[i]! - v) * p[0] + (y[i]! - v) * p[1] + (z[i]! - v) * p[2],
  ) as Vec3
}

export function buildCable(
  n: LightSettings,
  spanBySegment?: number[],
  nodes: Readonly<Record<string, AnyNode>> = useScene.getState().nodes,
): Vec3[] {
  if (n.mode === 'scatter' || n.foliage?.density) return []
  if (n.mode === 'wrap') {
    const steps = Math.min(8000, Math.max(64, Math.ceil(n.turns * 64)))
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps,
        a = n.phase + t * n.turns * Math.PI * 2
      const noise = n.cableJitter * Math.sin(Math.PI * t) * Math.sin(t * n.turns * 11 + n.seed)
      const rise = wrapRise(t, n.turns, n.wrapStyle === 'level')
      const r = lerp(n.radius, n.topRadius, rise) + noise
      const point: Vec3 = [Math.cos(a) * r, rise * n.height, Math.sin(a) * r]
      return n.scatterFrame ? inAttachmentFrame(n.scatterFrame, point) : point
    })
  }
  const shaped = !!n.lineForm && formAllowed(n)
  if (shaped && (n.curve === 'sag' || n.spanKinds?.includes('sag')))
    n = { ...n, sag: 0, spanSag: [], cableJitter: 0 }
  const terrain = n.fixture === 'stake' ? layoutLevel(n, nodes) : null
  const points = n.closed ? [...n.points, n.points[0]!] : n.points
  const result: Vec3[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!,
      b = points[i + 1]!,
      kind = spanKind(n, i)
    const handles = pathHandles(n, i)
    const length = pathPointDistance(a, b)
    if (length < 1e-7 && Math.hypot(...handles[0], ...handles[1]) < 1e-7) continue
    const guide = kind === 'straight' ? wallGuide(n, i, nodes) : undefined
    const steps = guide
      ? 40
      : kind === 'straight'
        ? terrain
          ? Math.max(1, Math.min(180, Math.ceil(length / 0.15)))
          : 1
        : kind === 'smooth' || kind === 'bezier'
          ? 40
          : Math.min(160, Math.max(16, Math.ceil(length * 6) * 2))
    const knots = guide?.points ?? [a, b]
    for (let k = 0; k < knots.length - 1; k++) {
      const span = sampleBezierSpan(
        knots[k]!,
        knots[k + 1]!,
        guide ? [guide.tangents[k]!.outgoing, guide.tangents[k + 1]!.incoming] : handles,
        steps,
      )
      for (let j = result.length ? 1 : 0; j < span.length; j++) {
        const u = j / steps
        const point = span[j]!
        if (terrain) {
          const [x, z] = levelXZ(n, point)
          point[1] = levelBaseElevationAt(nodes, terrain, x, z) + 0.014 - n.position[1]
        }
        if (kind === 'sag' && n.cableJitter && j && j < steps) {
          const envelope = Math.sin(Math.PI * u) * n.cableJitter
          point[1] += envelope * Math.sin(u * 6 + n.seed + i) * 0.35
        }
        if (spanBySegment && result.length) spanBySegment.push(i)
        result.push(point)
      }
    }
  }
  return shaped ? shapeCable(n, result, spanBySegment) : result
}
export function pathGaps(
  n: LightSettings,
  cable: Vec3[],
  nodes: Readonly<Record<string, AnyNode>>,
  nearby?: PlacementVolume[],
) {
  // One set of intervals drives preview, cable runs, stations and clearance.
  // A porch can cross a wall and another roof on the very same span.
  let gaps = wallGaps(n, cable, nodes, nearby)
  const trace = formTraces.get(cable)
  if (trace && (n.quickMount === 'rim' || n.quickMount === 'eave')) {
    const cuts = pathGaps(n, trace.base, nodes)
    for (let k = 1; k < trace.positions.length; k++) {
      const x = trace.positions[k - 1]!,
        y = trace.positions[k]!,
        i = Math.floor((x + y) / 2)
      if (y <= x) continue
      const ranges = gaps.get(k - 1) ?? []
      for (const [a, b] of cuts.get(i) ?? []) {
        const from = Math.max(0, (i + a - x) / (y - x)),
          to = Math.min(1, (i + b - x) / (y - x))
        if (to > from) ranges.push([from, to])
      }
      if (ranges.length)
        gaps.set(
          k - 1,
          ranges.sort((u, v) => u[0] - v[0]),
        )
    }
    return gaps
  }
  if (n.quickMount === 'rim' && n.curve === 'straight' && !n.spanKinds?.length) {
    for (const [i, from, to] of n.boundary?.rim?.cuts ?? []) {
      // A missing fastening surface does not cut a tensioned cable.
      // Trim any unsupported end exposed when the user slides a single side.
      if (
        n.boundary?.taut &&
        (n.closed || !((i === 0 && from <= 1e-7) || (i === cable.length - 2 && to >= 1 - 1e-7)))
      )
        continue
      const parts: [number, number][] = gaps.get(i) ?? []
      parts.push([from, to])
      gaps.set(
        i,
        parts.sort((a, b) => a[0] - b[0]),
      )
    }
  }
  if (n.quickMount !== 'eave' || !n.boundary || n.curve !== 'straight' || n.spanKinds?.length)
    return gaps
  if (gaps.size && n.boundary.contact !== undefined) {
    // The selected side starts the path. A gable may split it at the ridge.
    let hit = n.boundary.contact
    const [first, second] = n.anchors
    if (
      cable.length > 2 &&
      first?.normal &&
      second?.normal &&
      first.normal.every((value, i) => Math.abs(value - second.normal![i]!) < 1e-6)
    ) {
      const a = cable[0]!,
        b = cable[1]!,
        c = cable[2]!
      const total = Math.hypot(a[0] - c[0], a[2] - c[2])
      const split = Math.hypot(a[0] - b[0], a[2] - b[2]) / total
      if (split > 0 && split < 1) hit = hit < split ? hit / split : 1 + (hit - split) / (1 - split)
    }
    gaps = connectedPathCuts(gaps, cable.length - 1, hit, n.closed)
  }
  const outer = exposedEaves(
    nodes,
    n.surfaceTargets[0]!,
    n.boundary.distance,
    n.cableRadius,
    !!n.boundary.sections,
  )
  if (!outer) return gaps
  for (let i = 0; i + 1 < cable.length; i++) {
    const owner = n.anchors[i]?.nodeId
    if (!owner) continue
    const cuts: [number, number][] = gaps.get(i) ?? []
    let cursor = 0
    for (const [from, to] of outer(owner, cable[i]!, cable[i + 1]!)) {
      if (from > cursor + 1e-6) cuts.push([cursor, from])
      cursor = Math.max(cursor, to)
    }
    if (cursor < 1 - 1e-6) cuts.push([cursor, 1])
    if (cuts.length)
      gaps.set(
        i,
        cuts.sort((a, b) => a[0] - b[0]),
      )
  }
  return gaps
}

export function cableRuns(
  n: LightSettings,
  cable: Vec3[],
  spans?: number[],
  gaps = pathGaps(n, cable, useScene.getState().nodes),
  onCut?: (span: number, point: Vec3) => void,
) {
  if (cable.length < 2) return []
  if (!gaps.size && (!n.missingSupports?.length || !spans)) return [cable]
  const runs: Vec3[][] = []
  let current: Vec3[] | undefined
  for (let i = 0; i < cable.length - 1; i++) {
    if (spans && isBrokenSpan(n, spans[i]!)) {
      current = undefined
      continue
    }
    const a = cable[i]!,
      b = cable[i + 1]!
    const cut = (u: number) => {
      const p = interpolatePathPoint(a, b, u)
      onCut?.(i, p)
      return p
    }
    const append = (start: number, end: number) => {
      if (end - start < 1e-8) return
      if (!current) {
        current = [start ? cut(start) : a]
        runs.push(current)
      }
      current.push(end === 1 ? b : cut(end))
    }
    let start = 0
    for (const [from, to] of gaps.get(i) ?? []) {
      append(start, from)
      current = undefined
      start = Math.max(start, to)
    }
    append(start, 1)
  }
  return runs
}

// Hand over the exposed chain to the editor. An endpoint on a cut needs a
// fresh native attachment, not the coordinates of the old hidden corner.
export function releaseEaveGuide(n: LightSettings, nodes = useScene.getState().nodes) {
  if (
    n.quickMount !== 'eave' ||
    !n.boundary ||
    n.curve !== 'straight' ||
    n.spanKinds?.length ||
    n.points.length !== n.anchors.length
  )
    return n
  const cable = n.closed ? [...n.points, n.points[0]!] : n.points
  const gaps = pathGaps(n, cable, nodes)
  if (!gaps.size) return n
  const seam = eaveClearance(n, nodes)?.seam ?? n.bulbSize + n.cableRadius
  const lengths = pathLengths(cable, pathPointDistance)
  // Keep the first bulb on its existing station when this was a regularly
  // spaced open edge. A clip can't start flush against the crossing wire.
  for (const [i, cuts] of gaps) {
    const start = lengths[i]!
    const length = Math.max(1e-6, lengths[i + 1]! - start)
    for (const cut of cuts) {
      cut[0] = Math.max(0, cut[0] - seam / length)
      let end = cut[1] * length + seam
      if (!n.closed && n.fixture === 'clip' && n.distribution === 'spacing')
        end = Math.ceil((start + end) / n.spacing) * n.spacing - start
      cut[1] = Math.min(1, end / length)
    }
  }
  const anchors = new Map(n.anchors.map((a) => [n.points[a.index]!, a]))
  const sources = new Map(n.points.map((p, i) => [p, i]))
  const parts = cableRuns(n, cable, undefined, gaps, (i, p) => {
    const owner = n.anchors[i]!
    sources.set(p, i)
    anchors.set(p, guideAnchor(nodes, owner.nodeId, p, 0, owner.normal))
  })
  if (n.closed && parts.length > 1 && parts[0]![0] === parts.at(-1)!.at(-1)) {
    const tail = parts.pop()!
    parts[0] = [...tail, ...parts[0]!.slice(1)]
  }
  if (!parts.length) throw new Error('当前没有足够的外露檐边，请先调整安装范围。')
  if (parts.length > 1)
    throw new Error('檐边被分成了几处，请切到「单边」选一条连续的外露边再接画。')
  const points = parts[0]!
  const skipped = points
    .slice(0, -1)
    .flatMap((p, i) => (n.skippedSpans?.includes(sources.get(p)!) ? [i] : []))
  return {
    ...n,
    skippedSpans: skipped.length ? skipped : undefined,
    points,
    anchors: points.map((p, index) => ({ ...anchors.get(p)!, index })),
    closed: false,
    tangents: [],
    spanSag: [],
    spanKinds: [],
  }
}

export function lampSpacing(minimum: number) {
  const cells = new Map<string, Vec3[]>(),
    size = Math.max(0.005, minimum)
  const cell = (p: Vec3) => p.map((v) => Math.floor(v / size)) as Vec3
  const occupied = (p: Vec3) => {
    const [a, b, c] = cell(p)
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const bucket = cells.get([a + x, b + y, c + z].join(','))
          if (bucket?.some((v) => pathPointDistance(v, p) < minimum)) return true
        }
    return false
  }
  const reserve = (p: Vec3) => {
    const key = cell(p).join(','),
      bucket = cells.get(key) ?? []
    bucket.push(p)
    cells.set(key, bucket)
  }
  return {
    occupied,
    reserve,
    add(p: Vec3) {
      if (occupied(p)) return false
      reserve(p)
      return true
    },
  }
}

export function makeLayout(
  n: LightSettings,
  nodes: Readonly<Record<string, AnyNode>> = useScene.getState().nodes,
  checkFullPath = false,
): LightLayout {
  n = { ...n, ...parseLightSettings(n) }
  if (!n.canopy) return strandLayout(n, nodes, MAX_BULBS, checkFullPath)
  const rows = canopyRows(n)
  const result: LightLayout = {
    cable: [],
    runs: [],
    bulbs: [],
    length: 0,
    requested: 0,
    warnings: [],
    skippedColumns: 0,
  }
  const diameter = Math.max(0.01, n.bulbSize * 1.6)
  const headroom = n.canopy.pattern === 'fan' ? lampSpacing(diameter) : null
  const each = Math.floor(MAX_BULBS / n.canopy.rows)
  for (const [i, points] of rows.entries()) {
    const row = strandLayout(
      {
        ...n,
        canopy: undefined,
        anchors: [],
        points,
        closed: false,
        curve: 'sag',
        spanSag: [],
        spanKinds: [],
        tangents: [],
        seed: (n.seed + i * 379) % 2147483647,
      },
      nodes,
      each,
      checkFullPath,
    )
    for (const bulb of row.bulbs) bulb.station += result.requested
    result.requested += row.requested
    result.runs.push(...row.runs)
    result.length += row.length
    // At a fan's shared clamp only the cables meet. Avoid several heads
    // occupying the same space at the convergence point.
    if (headroom) {
      const keep = row.bulbs.filter(
        (b) =>
          pathPointDistance(b.mount, points[1]) >= diameter * 0.75 &&
          !headroom.occupied(b.position),
      )
      for (const bulb of keep) headroom.reserve(bulb.position)
      result.bulbs.push(...keep)
    } else result.bulbs.push(...row.bulbs)
    result.warnings.push(...row.warnings)
  }
  for (const bulb of result.bulbs) bulb.color = bulbColor(n, bulb.station, result.requested)
  result.warnings = [...new Set(result.warnings)]
  return result
}

function strandLayout(
  n: LightSettings,
  nodes: Readonly<Record<string, AnyNode>>,
  budget: number,
  checkFullPath: boolean,
): LightLayout {
  // A single cubic may contribute many line segments. Carry its source span
  // through sampling so mounting frames change at the actual corner.
  const spanBySegment = n.mode === 'path' ? ([] as number[]) : undefined
  const cable = buildCable(n, spanBySegment, nodes),
    warnings: string[] = [],
    rng = seededRandom(n.seed)
  const nearby: PlacementVolume[] = []
  const gaps =
    checkFullPath && n.quickMount !== 'eave'
      ? new Map<number, [number, number][]>()
      : pathGaps(n, cable, nodes, nearby)
  const joined = n.quickMount === 'eave' && gaps.size > 0
  const blocked = new Set<number>()
  if (!joined) for (const i of gaps.keys()) if (spanBySegment) blocked.add(spanBySegment[i]!)
  const drops = hasDrops(n) ? dropQuery(n, nodes) : null
  const blockedByWall = partitionCheck(n, nearby, nodes, !!(n.boundary?.taut && drops))
  const runs = cableRuns(n, cable, spanBySegment, gaps)
  let missingPlates = 0,
    skippedClips = 0
  const bulbs: Lamp[] = []
  // Generate all stations before masking them so that moving a door never
  // changes the seeded tilt, colour or wire rotation of later lamps.
  const masked = new Set<Lamp>()
  // Keep a hanging branch connected to its socket. Try the shortest
  // lead first, then keep the longest clear prefix if a ledge cuts it.
  const clearLamps = (first: number, axis: Vector3) => {
    const count = bulbs.length - first
    if (!blockedByWall) return count
    const station = bulbs.slice(first)
    const blockedAt = () => {
      const hit = station.findIndex(blockedByWall)
      if (hit < 0) return count
      return (rim || n.quickMount === 'wall') && n.boundary?.taut && drops ? hit : 0
    }
    let best = blockedAt()
    const socket = station[0]?.mount
    if (best === count || !rim || !socket || !contacts.has(socket) || n.fixture === 'clip')
      return best
    const points = new Set(station.flatMap((b) => [b.mount, b.position]))
    const step = Math.max(0.006, Math.min(0.014, layoutBounds(n).max.y * 0.36))
    const move = (delta: number) => {
      for (const point of points) {
        point[0] += axis.z * delta
        point[2] -= axis.x * delta
      }
    }
    let offset = 0
    for (let i = 1; i <= 3; i++) {
      move(step)
      const clear = blockedAt()
      if (clear === count) return count
      if (clear > best) {
        best = clear
        offset = i
      }
    }
    if (best) move((offset - 3) * step)
    return best
  }
  const lengths = pathLengths(cable, pathPointDistance)
  const normals = new Map(n.anchors.filter((a) => a.normal).map((a) => [a.index, a.normal!]))
  const length = lengths[lengths.length - 1] ?? 0
  const terrain = n.fixture === 'stake' ? layoutLevel(n, nodes) : null
  const ground = terrain ? { nodes, level: terrain } : null
  const fittings = n.fixture === 'clip' && !n.asset ? clipFittings(n, nodes) : null
  const host = n.quickMount === 'fence' && n.surfaceTargets[0] && nodes[n.surfaceTargets[0]]
  const rail =
    host && host.type === 'fence' && n.railSeat
      ? railSection(host, n.railSeat, n.cableRadius)
      : undefined
  const seatSocket = n.frameSeat ? surfaceSocket(n, nodes) : undefined
  const rim = n.quickMount === 'rim' ? n.boundary?.rim : undefined
  const winding = n.quickMount === 'column' && n.winding?.seated ? n.winding : undefined
  const clearance = winding ? surfaceOffset(n, new Vector3(0, 0, 1)) : 0
  const along = rail && n.railSeat?.run
  const atTurn = along
    ? fenceTurnCheck(nodes, n.surfaceTargets, n.bulbSize + n.cableRadius + 0.02)
    : undefined
  const postAt =
    rail && host && host.type === 'fence'
      ? fencePostCheck(nodes, host, n.bulbSize / 2 + 0.004)
      : undefined
  let blockedStations = 0,
    skippedCorners = 0
  const contacts = new Map<Vec3, Vec3>()
  const reach = socketReach(n)
  const wallSeat = spanBySegment && wallStationFit(n, nodes, cable, spanBySegment, gaps, reach)
  const roof = drops || n.fixture === 'clip' ? eaveClearance(n, nodes) : undefined
  let roofColumns = 0,
    shortenedColumns = 0,
    neighbouringClips = 0
  let hem: Vec3 | undefined,
    hemHeight = 0,
    effectiveDropLength = 0,
    hemRank = -Infinity,
    skippedJoints = 0,
    floorColumns = 0,
    visibleColumns = 0,
    doorwayColumns = 0,
    skippedColumns = 0
  const volume =
    n.region.reduce((a, b) => a * b, 1) * (n.regionShape === 'ellipsoid' ? Math.PI / 6 : 1)
  const wanted =
    n.mode === 'scatter'
      ? n.distribution === 'density'
        ? Math.round(volume * n.density)
        : n.count
      : n.distribution === 'count'
        ? n.count
        : Math.floor(length / n.spacing) + (n.closed ? 0 : 1)
  const requested = Math.max(1, Math.min(budget, wanted))
  if (wanted > budget) warnings.push('已达到密度上限，请增加间距或降低密度。')
  const add = (mount: Vec3, tangent: Vec3, position: Vec3, weight: number) => {
    const index = bulbs.length
    bulbs.push({
      station: index,
      mount,
      tangent,
      branch: new Vector3(...position)
        .sub(new Vector3(...mount))
        .normalize()
        .toArray() as Vec3,
      axialRotation: (seededRandom(n.seed + index * 11239 + 17)() * 2 - 1) * n.axialJitter,
      position,
      weight,
      color: drops ? '' : bulbColor(n, index, requested),
      scale: 1,
      tilt: [rng(), rng(), rng()].map((v) => (v * 2 - 1) * n.angleJitter) as Vec3,
      phase: rng() * Math.PI * 2,
    })
  }
  if (n.foliage?.density) {
    for (const anchor of n.anchors) {
      const point = n.points[anchor.index]
      if (!point || !anchor.normal || n.missingSupports?.includes(anchor.index)) continue
      add(point, [1, 0, 0], point, 0)
      const light = bulbs.at(-1)!
      light.axis = anchor.normal
      light.tilt = [0, 0, 0]
      light.color = bulbColor(n, light.station, n.points.length)
    }
    return {
      cable: [],
      runs: [],
      bulbs,
      length: 0,
      requested: n.points.length,
      warnings,
      skippedColumns: 0,
    }
  }
  if (n.mode === 'scatter') {
    const random = seededRandom(n.seed ^ 0x772901)
    const samples = spread(
      () => {
        const q: Vec3 = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1]
        const r = n.regionShape === 'ellipsoid' ? Math.hypot(...q) : Math.max(...q.map(Math.abs))
        if (r > 1 || r < 1 - n.depth) return
        const point: Vec3 = [
          (q[0] * n.region[0]) / 2,
          ((q[1] + 1) * n.region[1]) / 2,
          (q[2] * n.region[2]) / 2,
        ]
        return { point }
      },
      requested,
      n.minDistance,
      16,
    )
    for (const { point } of samples) add(point, [0, 1, 0], point, 1)
    if (bulbs.length < requested) warnings.push('当前区域已铺满，可扩大范围或降低密度。')
  } else if (length > 1e-7 && cable.length > 1) {
    // Gravity separates drop columns in plan. Along an arch, equal 3D arc
    // lengths would stack the outer columns on top of one another.
    const columnLengths = drops
      ? pathLengths(cable, (a, b) => {
          const delta = new Vector3(...a).sub(new Vector3(...b))
          return delta.addScaledVector(drops.down, -delta.dot(drops.down)).length()
        })
      : lengths
    const runLength = columnLengths.at(-1)!
    const style = n.hemStyle ?? (n.fixture === 'icicle' ? 'icicle' : 'even')
    const crown =
      drops && style === 'even'
        ? cable.reduce((max, p) => Math.max(max, -drops.down.dot(new Vector3(...p))), -Infinity)
        : null
    const stations = drops
      ? Math.min(
          MAX_BULBS,
          Math.max(1, Math.floor(runLength / n.dropSpacing + 1e-8) + (n.closed ? 0 : 1)),
        )
      : requested
    const step =
      drops || ((rim || along) && n.closed) || wanted > budget || n.distribution === 'count'
        ? runLength / Math.max(1, stations - (n.closed ? 0 : 1))
        : n.spacing
    const useMounts =
      !drops &&
      n.mountsAtPoints &&
      n.mode === 'path' &&
      !n.closed &&
      n.curve === 'straight' &&
      n.distribution === 'count' &&
      stations === cable.length
    // Opposite slider limits denote the same turn. Normalize before
    // multiplying so round-off cannot pick a different side of a corner.
    const shift =
      rim && n.closed
        ? (rim.shift < 0 ? rim.shift + 1 : rim.shift) * runLength
        : along?.phase
          ? along.shift
          : 0
    for (let i = 0; i < stations; i++) {
      const nominal = useMounts ? lengths[i]! : stations === 1 ? runLength / 2 : i * step
      let d = Math.min(runLength, Math.max(0, nominal))
      if (shift && n.closed) d = (nominal + (shift % runLength) + runLength) % runLength
      else if (shift && stations === 1) d = Math.max(0, Math.min(runLength, nominal + shift))
      else if (shift && step > 1e-7) {
        const offset = shift % step
        d = nominal + (offset < 0 ? step + offset : offset)
        if (d > runLength + 1e-7) continue
      }
      const { end: j, fraction: f } = locatePathDistance(columnLengths, d)
      if (spanBySegment && n.missingSupports?.length && isBrokenSpan(n, spanBySegment[j - 1]!))
        continue
      const margin = joined
        ? (roof?.seam ?? n.bulbSize + n.cableRadius) / Math.max(1e-6, lengths[j]! - lengths[j - 1]!)
        : 0
      const cut = gaps.get(j - 1)?.some(([a, b]) => f >= a - margin && f <= b + margin)
      const seat = !cut ? wallSeat?.(j - 1, f, step) : undefined
      const inGap = cut || (seat && seat.t === undefined)
      if (rim && inGap) continue
      if (
        rim?.turns?.some(([at, turn]) => {
          const delta = Math.abs(at * runLength - d)
          const distance = n.closed ? Math.min(delta, runLength - delta) : delta
          return distance < (n.bulbSize + n.cableRadius + 0.004) * turn
        })
      ) {
        skippedCorners++
        continue
      }
      let mount = interpolatePathPoint(cable[j - 1]!, cable[j]!, seat?.t ?? f)
      if (atTurn?.(mount)) {
        skippedCorners++
        continue
      }
      if (postAt?.(mount)) {
        blockedStations++
        continue
      }
      const direction = new Vector3(...cable[j]!).sub(new Vector3(...cable[j - 1]!)).normalize()
      const tangent = direction.toArray() as Vec3
      const deviation = seededRandom(n.seed + i * 8053 + 407)
      // Only the socket needs room to turn. Bridge to it from the seated
      // conductor, keeping both the contact line and the lead visible.
      if (n.boundary?.taut && (n.quickMount === 'eave' || n.quickMount === 'wall')) {
        const normal = seat?.normal ?? normals.get(spanBySegment?.[j - 1] ?? 0)
        if (normal && reach > 0) {
          const connection = new Vector3(...mount)
            .addScaledVector(new Vector3(...normal), reach)
            .toArray()
          if (!inGap && !fittings) contacts.set(connection, mount)
          mount = connection
        }
      } else if (seatSocket) {
        if (inGap || n.skippedSpans?.includes(spanBySegment?.[j - 1] ?? 0)) continue
        const connection = seatSocket(mount)
        if (connection) {
          contacts.set(connection, mount)
          mount = connection
        }
      } else if (winding) {
        const outward = new Vector3(direction.z, 0, -direction.x)
          .normalize()
          .multiplyScalar(winding.reverse ? -1 : 1)
        const connection = new Vector3(...mount).addScaledVector(outward, clearance).toArray()
        contacts.set(connection, mount)
        mount = connection
      } else if (rail || rim) {
        const face = rim?.open?.via && normals.get(spanBySegment?.[j - 1] ?? 0)
        const outward = face
          ? new Vector3(...face).normalize()
          : new Vector3(-direction.z, 0, direction.x)
              .normalize()
              .multiplyScalar(rail ? (n.fenceSide ?? 1) : -1)
        const radius =
          n.fixture === 'clip'
            ? Math.max(n.bulbSize / 2, layoutBounds(n).max.x) + 0.004
            : surfaceOffset(n, outward)
        const angle = (n.clipAngle * Math.PI) / 180
        const clip = n.fixture === 'clip'
        const axial = clip && !n.asset ? 0.012 : 0
        const offset = Math.max(
          0,
          radius +
            (rail ? rail.railDepth / 2 - Math.abs(rail.x) : 0) -
            (clip ? axial * Math.max(0, Math.sin(angle)) : 0),
        )
        const rise =
          rail && clip && Math.cos(angle) >= -1e-6
            ? Math.max(0, radius - rail.y - axial * Math.cos(angle))
            : Infinity
        const origin = new Vector3(...mount)
        const seat =
          rise < offset
            ? origin.addScaledVector(new Vector3(0, 1, 0), rise)
            : origin.addScaledVector(outward, offset)
        if (Math.min(offset, rise) > 0.00001) {
          const connection = seat.toArray()
          contacts.set(connection, mount)
          mount = connection
        }
      }
      if (drops) {
        if (n.skippedSpans?.includes(spanBySegment?.[j - 1] ?? 0)) continue
        const scale = dropFactor(style, i) * (1 + n.naturalness * 0.09 * (deviation() * 2 - 1))
        const below = crown === null ? 0 : crown + drops.down.dot(new Vector3(...mount))
        const depth = n.dropLength * scale - below
        if (depth <= 0.01) continue
        const available = drops.height(mount, depth, tangent)
        if (available === null) {
          doorwayColumns++
          skippedColumns++
          continue
        }
        let height = available
        if (!inGap && height <= 0.01) floorColumns++
        if (roof && !inGap && height > 0.01) {
          const clear = roof.height(spanBySegment?.[j - 1] ?? 0, mount, height)
          if (clear < height) roofColumns++
          height = clear
        }
        if (height <= 0.01) continue
        // Convert clearance back to the length control's units. Only shorten
        // the drag baseline if every visible column has hit a limit.
        const first = bulbs.length
        const count = Math.max(
          1,
          Math.min(Math.floor(MAX_BULBS / stations), Math.round(height / n.spacing)),
        )
        let previous = mount
        for (let k = 1; k <= count; k++) {
          const position: Vec3 = mount.map(
            (v, j) => v + (drops.down.getComponent(j) * height * k) / count,
          ) as Vec3
          add(previous, drops.down.toArray(), position, k / count)
          previous = position
        }
        const visibleCount = inGap ? 0 : clearLamps(first, direction)
        if (!visibleCount) {
          if (!joined && spanBySegment) blocked.add(spanBySegment[j - 1]!)
          for (let k = first; k < bulbs.length; k++) masked.add(bulbs[k]!)
          skippedColumns++
          continue
        }
        visibleColumns++
        if (visibleCount < count) {
          shortenedColumns++
          for (let k = first + visibleCount; k < bulbs.length; k++) masked.add(bulbs[k]!)
          previous = bulbs[first + visibleCount - 1]!.position
          height *= visibleCount / count
        }
        effectiveDropLength = Math.max(effectiveDropLength, (height + below) / scale)
        const rank = height / n.dropLength - Math.abs(d / Math.max(runLength, 1e-8) - 0.5) * 0.4
        if (rank > hemRank) {
          hemRank = rank
          hem = previous
          hemHeight = height
        }
        continue
      }
      if (n.fixture === 'stake') {
        const depth = Math.max(
          0,
          Math.min(0.24, n.stakeDepth + n.depthJitter * (2 * deviation() - 1)),
        )
        const normal = ground
          ? new Vector3(
              ...levelBaseNormalAt(ground.nodes, ground.level, ...levelXZ(n, mount)),
            ).applyAxisAngle(new Vector3(0, 1, 0), -n.rotation[1])
          : new Vector3(0, 1, 0)
        const axis = normal
          .applyAxisAngle(new Vector3(1, 0, 0), (2 * deviation() - 1) * n.angleJitter)
          .applyAxisAngle(new Vector3(0, 0, 1), (2 * deviation() - 1) * n.angleJitter)
          .normalize()
        const position = new Vector3(...mount).addScaledVector(axis, 0.28 - depth)
        add(mount, tangent, position.toArray(), 0)
        const lamp = bulbs.at(-1)!
        lamp.axis = axis.toArray()
        lamp.pin = position.clone().addScaledVector(axis, -0.28).toArray()
        lamp.tilt = [0, 0, 0]
        if (inGap || blockedByWall?.(lamp)) masked.add(lamp)
        continue
      }
      if (n.fixture === 'clip') {
        const angle = (n.clipAngle * Math.PI) / 180 + n.angleJitter * (2 * deviation() - 1)
        const source = spanBySegment?.[j - 1] ?? 0
        const face =
          seat?.normal ?? normals.get(source) ?? normals.get((source + 1) % n.points.length)
        const away = rim
          ? rim.open?.via && face && Math.hypot(face[0], face[2]) > 1e-5
            ? new Vector3(...face).setY(0)
            : new Vector3(direction.z, 0, -direction.x)
          : face
            ? new Vector3(...face).setY(0)
            : new Vector3(-direction.z, 0, direction.x).multiplyScalar(n.fenceSide ?? 1)
        if (away.lengthSq() < 1e-8) away.set(0, 0, 1)
        away.normalize()
        const fitting = fittings?.(source, mount, away, angle, direction)
        const axis = fitting?.axis ?? clipDirection(away, angle)
        // The GLB's calibrated connection already includes the socket.
        const socket = n.asset
          ? mount
          : new Vector3(...mount).addScaledVector(axis, 0.012).toArray()
        add(mount, tangent, socket, 0)
        const lamp = bulbs.at(-1)!
        lamp.clip = fitting?.clip
        if (n.asset) lamp.clipNormal = away.toArray()
        lamp.axis = axis.toArray()
        lamp.tilt = [0, 0, 0]
        if (
          rim?.cuts &&
          n.boundary?.taut &&
          n.curve === 'straight' &&
          !n.spanKinds?.length &&
          rim.cuts.some(([index, start, end]) => index === j - 1 && f >= start && f <= end)
        ) {
          masked.add(lamp)
          skippedJoints++
        } else if (!inGap && roof?.blocked(source, lamp)) {
          masked.add(lamp)
          neighbouringClips++
        } else if (lamp.clip?.support === 'flush') {
          masked.add(lamp)
          skippedClips++
        } else if (lamp.clip?.support === 'opening') {
          masked.add(lamp)
          missingPlates++
        } else if (inGap || blockedByWall?.(lamp)) {
          if (!joined && spanBySegment) blocked.add(spanBySegment[j - 1]!)
          masked.add(lamp)
        }
        continue
      }
      const weight =
        n.mode === 'wrap'
          ? 0.15
          : Math.min(1, ...n.points.map((p) => pathPointDistance(p, mount) / 0.4))
      if (bulbs.length >= requested) break
      const p = new Vector3(...mount)
      p.y -= n.drop
      add(mount, tangent, p.toArray(), weight)
      const lamp = bulbs.at(-1)!
      if (inGap || !clearLamps(bulbs.length - 1, direction)) {
        if (!joined && spanBySegment) blocked.add(spanBySegment[j - 1]!)
        masked.add(lamp)
      }
    }
  } else warnings.push('至少需要两个不同的挂点。')
  if (n.mode === 'scatter' && n.scatterFrame)
    bulbs.forEach((bulb) => {
      bulb.position = inAttachmentFrame(n.scatterFrame!, bulb.position)
      bulb.mount = [...bulb.position]
    })
  // At a concave turn two separate fixings can aim into the same space.
  // Keep the first station, leaving all other spacing and seeds intact.
  if (n.fixture === 'clip' && n.boundary?.taut && n.points.length > 2 && !n.asset) {
    const room = lampSpacing(n.bulbSize + 0.004)
    const reach = layoutBounds(n).max.y
    for (const bulb of bulbs) {
      if (masked.has(bulb) || !bulb.axis) continue
      const tip = new Vector3(...bulb.position)
        .addScaledVector(new Vector3(...bulb.axis), reach)
        .toArray()
      if (room.occupied(tip)) {
        masked.add(bulb)
        skippedCorners++
      } else room.reserve(tip)
    }
  }
  const cut =
    gaps.size > 0 || masked.size > missingPlates + skippedClips + neighbouringClips + skippedJoints
  const visible = masked.size ? bulbs.filter((b) => !masked.has(b)) : bulbs
  // Retain a connector only if its lamp survived the obstruction checks.
  // Paired bulbs share one socket.
  const leads: Vec3[][] = []
  if (contacts.size)
    for (const { mount } of visible) {
      const source = contacts.get(mount)
      if (source) {
        leads.push([source, mount])
        contacts.delete(mount)
      }
    }
  if (drops) for (const bulb of visible) bulb.color = bulbColor(n, bulb.station, bulbs.length)
  const interrupted = cut || !!n.missingSupports?.length
  if (skippedJoints) warnings.push('主线跨过接缝，已避开 ' + skippedJoints + ' 处无支撑的夹位。')
  else if (rim?.cuts?.length && !n.boundary?.taut) warnings.push('已略过物品外沿的接缝。')
  else if (cut && !joined)
    warnings.push(rim ? '已跳过被物品挡住的灯位。' : '被挡住的位置已留空，移开后自动接回。')
  if (neighbouringClips) warnings.push('已避开相邻屋面的 ' + neighbouringClips + ' 处夹位。')
  if (skippedClips) warnings.push(`斜檐有 ${skippedClips} 处夹不住，已留空。改用贴板可重新排满。`)
  if (missingPlates) warnings.push('门窗开口没有墙面可贴，已跳过对应的夹灯。')
  if (skippedCorners)
    warnings.push((along ? '已避开转角的 ' : '已避开内角的 ') + skippedCorners + ' 处灯位。')
  if (blockedStations) warnings.push('已避开立柱遮挡的 ' + blockedStations + ' 处灯位。')
  const activeLength = interrupted
    ? runs.reduce((s, run) => s + (pathLengths(run, pathPointDistance).at(-1) ?? 0), 0)
    : length
  return {
    cable,
    runs: leads.length ? [...runs, ...leads] : runs,
    ...(leads.length ? { wireRunCount: runs.length } : {}),
    hem,
    hemHeight: hem ? hemHeight : undefined,
    effectiveDropLength: hem ? effectiveDropLength : undefined,
    skippedColumns,
    ...(drops ? { visibleColumns } : {}),
    doorwayColumns,
    ...(floorColumns ? { floorColumns } : {}),
    skippedClips,
    ...(roofColumns ? { roofColumns } : {}),
    ...(shortenedColumns ? { shortenedColumns } : {}),
    ...(joined && gaps.size ? { coveredEave: true } : {}),
    blockedSpans: blocked.size ? [...blocked].sort((a, b) => a - b) : undefined,
    bulbs: visible,
    length: activeLength,
    requested: drops ? bulbs.length : requested,
    warnings,
  }
}
