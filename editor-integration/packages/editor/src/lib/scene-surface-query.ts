import {
  type AnyNodeId,
  NON_PHYSICAL_HOST_KINDS,
  sceneRegistry,
  spatialGridManager,
  useScene,
} from '@pascal-app/core'
import {
  createBoundedSurfaceProximityQuery,
  createSurfaceQuery,
  getSurfaceBounds,
  type ModelSurfaceHit,
  type SurfaceQueryOptions,
  type SurfaceQueryTarget,
  surfaceIntervals,
  sweepContact,
} from '@pascal-app/viewer'
import {
  type Camera,
  Line3,
  type Matrix4,
  type Object3D,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import { createRimQuery, type RimSegment } from './horizontal-rims'

export type SceneSurfaceQueryOptions = {
  targetIds?: readonly string[]
  excludeIds?: readonly string[]
  levelId?: string | null
  far?: number
  accept?: (object: Object3D) => boolean
}
const query = createSurfaceQuery()

export function sceneSurfaceTargets(options: SceneSurfaceQueryOptions = {}): SurfaceQueryTarget[] {
  const nodes = useScene.getState().nodes
  const excluded = new Set(options.excludeIds)
  const allowed = options.targetIds === undefined ? null : new Set(options.targetIds)
  const targets: SurfaceQueryTarget[] = []
  for (const [id, object] of sceneRegistry.nodes) {
    const node = nodes[id as AnyNodeId]
    if (!node || NON_PHYSICAL_HOST_KINDS.includes(node.type)) continue
    let current: typeof node | undefined = node
    let inScope = allowed === null
    let inLevel = !options.levelId
    let rejected = false
    const visited = new Set<string>()
    while (current && !visited.has(current.id)) {
      visited.add(current.id)
      if (
        current.visible === false ||
        current.metadata?.isGhostPreview === true ||
        excluded.has(current.id)
      ) {
        rejected = true
        break
      }
      if (allowed?.has(current.id)) inScope = true
      if (current.id === options.levelId) inLevel = true
      current = current.parentId ? nodes[current.parentId as AnyNodeId] : undefined
    }
    if (!rejected && inScope && inLevel) targets.push({ id, object })
  }
  return targets
}

export function createSceneSurfaceQuery(
  options: SceneSurfaceQueryOptions & Pick<SurfaceQueryOptions, 'batch'> = {},
) {
  const { targets, excluded } = surfaceQueryScope(options)
  return (ray: Ray, far = options.far, onSurface?: SurfaceQueryOptions['onSurface']) =>
    query(ray, targets, {
      exclude: excluded,
      far,
      accept: options.accept,
      onSurface,
      batch: options.batch,
    })
}

function surfaceQueryScope(options: SceneSurfaceQueryOptions) {
  const nodes = useScene.getState().nodes
  const excluded = new Set<Object3D>()
  for (const [id, object] of sceneRegistry.nodes) {
    if (
      options.excludeIds?.includes(id) ||
      nodes[id as AnyNodeId]?.visible === false ||
      nodes[id as AnyNodeId]?.metadata?.isGhostPreview === true
    )
      excluded.add(object)
  }
  const targets = sceneSurfaceTargets(options)
  return { targets, excluded }
}

export function createSceneSurfaceProximityQuery(
  options: SceneSurfaceQueryOptions & { includeMotion?: boolean } = {},
) {
  const { targets, excluded } = surfaceQueryScope(options)
  return createBoundedSurfaceProximityQuery(targets, {
    exclude: excluded,
    accept: options.accept,
    includeMotion: options.includeMotion,
  })
}

export function querySceneSurface(
  ray: Ray,
  options: SceneSurfaceQueryOptions = {},
): ModelSurfaceHit | null {
  return createSceneSurfaceQuery(options)(ray)
}

export function projectSceneSurfacePoint(
  point: readonly [number, number, number],
  distance: number,
  options: SceneSurfaceQueryOptions,
): ModelSurfaceHit | null {
  if (!Number.isFinite(distance) || distance <= 0) return null
  const center = new Vector3(...point)
  let nearest: ModelSurfaceHit | null = null
  let bestDistance = distance
  const cast = createSceneSurfaceQuery(options)
  for (const axis of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]) {
    for (const sign of [-1, 1]) {
      const direction = axis.clone().multiplyScalar(sign)
      const hit = cast(
        new Ray(center.clone().addScaledVector(direction, distance), direction.negate()),
        distance * 2,
      )
      if (!hit) continue
      const delta = center.distanceTo(new Vector3(...hit.point))
      if (delta <= bestDistance) {
        nearest = hit
        bestDistance = delta
      }
    }
  }
  return nearest
}

export function sceneSurfaceBounds(options: SceneSurfaceQueryOptions = {}, worldToFrame?: Matrix4,visitTriangle?:Parameters<typeof getSurfaceBounds>[3]) {
  const excluded = new Set<Object3D>()
  for (const [id, object] of sceneRegistry.nodes) {
    const node = useScene.getState().nodes[id as AnyNodeId]
    if (
      options.excludeIds?.includes(id) ||
      node?.visible === false ||
      node?.metadata?.isGhostPreview === true
    )
      excluded.add(object)
  }
  return getSurfaceBounds(
    sceneSurfaceTargets(options),
    { exclude: excluded, accept: options.accept },
    worldToFrame,visitTriangle,
  )
}

export function createPlacementClearance(
  proximity: ReturnType<typeof createSceneSurfaceProximityQuery>,
  margin = 0.001,
) {
  const segment = new Line3()
  const result = {
    collisions: 0,
    depth: 0,
    conflictIds: new Set<string>(),
    movingIds: new Set<string>(),
  }
  const check = (
    from: Vector3,
    to: Vector3,
    radius: number,
    motion?: {
      travel: number
      radius: number
      at: (phase: number, segment: Line3) => void
    },
  ) => {
    segment.set(from, to)
    function probe(phase: number, padding: number, refine: boolean) {
      motion?.at(phase, segment)
      const limit = (motion?.radius ?? radius) + margin
      const hit = proximity(segment, limit + padding)
      if (!hit || hit.distance >= limit + padding - 1e-6) return false
      if (refine && hit.distance >= limit - 1e-6) return 'refine'
      result.collisions++
      result.depth = Math.max(result.depth, limit + (refine ? 0 : padding) - hit.distance)
      result.conflictIds.add(hit.targetId)
      if (hit.moving || motion) result.movingIds.add(hit.targetId)
      return true
    }
    if (motion) sweepContact(motion.travel, probe)
    else probe(0, 0, false)
  }
  return { check, result }
}

export function validateSurfaceSupport(
  levelId: string,
  targetId: string,
  local: readonly [number, number, number],
  radius: number,
  ignoreIds: string[] = [],
) {
  const node = useScene.getState().nodes[targetId as AnyNodeId]
  const dimensions: [number, number, number] = [2 * radius, 2 * radius, 2 * radius]
  if (node?.type === 'wall') {
    const verdict = spatialGridManager.canPlaceOnWall(
      levelId,
      node.id,
      local[0],
      local[1] - radius,
      dimensions,
      'wall-side',
      local[2] >= 0 ? 'front' : 'back',
      ignoreIds,
    )
    return {
      ...verdict,
      valid:
        verdict.valid &&
        'adjustedY' in verdict &&
        Math.abs(verdict.adjustedY + radius - local[1]) <= 0.001,
    }
  }
  if (node?.type === 'ceiling')
    return spatialGridManager.canPlaceOnCeiling(
      node.id,
      [...local],
      dimensions,
      [0, 0, 0],
      ignoreIds,
    )
  return { valid: !!node, conflictIds: [] }
}

function pointerProbe<T>(
  pointer: Vector2,
  camera: Camera,
  viewport: { width: number; height: number },
  cast: (ray: Ray) => T | null,
) {
  const caster = new Raycaster()
  const sample = new Vector2()
  return (radius = 0, step = 0) => {
    const angle = (step * Math.PI) / 4
    sample.set(
      pointer.x + (Math.cos(angle) * radius * 2) / viewport.width,
      pointer.y + (Math.sin(angle) * radius * 2) / viewport.height,
    )
    caster.setFromCamera(sample, camera)
    return cast(caster.ray)
  }
}

// Probe adjacent pixels with the full scene present. Filtering a ray's targets
// first would make an occluded object selectable through the foreground.
export function visiblePointerSurfaces(
  pointer: Vector2,
  camera: Camera,
  viewport: { width: number; height: number },
  cast: (ray: Ray) => ModelSurfaceHit | null,
  radius = 9,
) {
  const sample = pointerProbe(pointer, camera, viewport, cast)
  const hits = new Map<string, ModelSurfaceHit>()
  for (let step = -1; step < 8; step++) {
    const hit = step < 0 ? sample() : sample(radius, step)
    if (hit && !hits.has(hit.targetId)) hits.set(hit.targetId, hit)
  }
  return Array.from(hits.values())
}

export function pickSurfaceNearPointer<T>(
  pointer: Vector2,
  camera: Camera,
  viewport: { width: number; height: number },
  cast: (ray: Ray) => T | null,
  preferAdjacentPart?: (center: ModelSurfaceHit, nearby: ModelSurfaceHit) => boolean,
) {
  const sample = pointerProbe(pointer, camera, viewport, cast)
  const exact = sample()
  const info = (hit: T | null) =>
    hit && typeof hit === 'object' && 'distance' in hit && 'targetId' in hit
      ? (hit as unknown as ModelSurfaceHit)
      : null
  const center = info(exact)
  if (exact && !center) return exact
  for (const radius of [3, 6]) {
    let best: T | null = null
    for (let step = 0; step < 8; step++) {
      const hit = sample(radius, step)
      if (!hit) continue
      if (!exact) return hit
      const nearby = info(hit)
      if (
        center &&
        nearby &&
        (nearby.targetId === center.targetId
          ? nearby.distance <= center.distance + 0.001 && preferAdjacentPart?.(center, nearby)
          : nearby.distance + Math.max(0.025, (center.distance * radius) / viewport.height) <
            center.distance) &&
        nearby.distance < (info(best)?.distance ?? Infinity)
      )
        best = hit
    }
    if (best) return best
  }
  return exact
}

export { groundHeightAt, resolveTerrainGroundHit, siteTerrainField } from './ground-surface'

/** Shared by perspective picking, plan snaps and projected outline controls.
 * The tie distance is measured in the caller's units. */
export function nearestSurfaceEdges<
  T extends { points: readonly (readonly [number, number, number])[] },
>(edges: readonly T[], point: Vector3, plan = false, tolerance = 0) {
  const p = point.clone()
  if (plan) p.y = 0
  const probe = new Vector3(),
    line = new Line3()
  const ranked = edges
    .filter((edge) => edge.points.length > 1)
    .map((edge) => {
      let distance = Infinity
      const nearest = new Vector3()
      for (let i = 1; i < edge.points.length; i++) {
        line.start.fromArray(edge.points[i - 1]!)
        line.end.fromArray(edge.points[i]!)
        if (plan) {
          line.start.y = 0
          line.end.y = 0
        }
        const d = line.closestPointToPoint(p, true, probe).distanceTo(p)
        if (d < distance) {
          distance = d
          nearest.copy(probe)
        }
      }
      return { edge, distance, nearest }
    })
    .sort((a, b) => a.distance - b.distance)
  return ranked.filter((r) => r.distance <= ranked[0]!.distance + tolerance)
}

/** Keep only the chain reachable from the pointer without crossing a solid.
 * Coordinates are segment index + local fraction, so no resampling is needed. */
export function connectedPathCuts(
  cuts: Map<number, [number, number][]>,
  count: number,
  at: number,
  closed: boolean,
) {
  if (!cuts.size || !count) return cuts
  let start = closed ? at - count : 0,
    end = closed ? at + count : count
  for (const [i, parts] of cuts) {
    for (const [lo, hi] of parts) {
      const a = i + lo,
        b = i + hi
      if (at >= a && at <= b) {
        start = end = at
        break
      }
      if (b < at) {
        start = Math.max(start, b)
        if (closed) end = Math.min(end, a + count)
      } else {
        end = Math.min(end, a)
        if (closed) start = Math.max(start, b - count)
      }
    }
  }
  // The complement of a contiguous interval on a ring can wrap at station 0.
  const hidden = new Map<number, [number, number][]>()
  const hide = (a: number, b: number) => {
    for (let i = Math.floor(a); i < b; i++) {
      const part: [number, number] = [Math.max(0, a - i), Math.min(1, b - i)]
      if (part[1] - part[0] < 1e-8) continue
      const row = hidden.get(i) ?? []
      row.push(part)
      hidden.set(i, row)
    }
  }
  if (start < 0) hide(end, start + count)
  else if (end > count) hide(end - count, start)
  else {
    hide(0, start)
    hide(end, count)
  }
  return hidden
}

const readRim = createRimQuery()

export function sceneSurfaceRim(
  options: SceneSurfaceQueryOptions,
  worldToFrame: Matrix4,
  taut = false,
) {
  const result = sceneSurfaceOutline(options, worldToFrame, taut)
  return result?.hull ? result : undefined
}

// Preserve the ring-only API for callers that cannot store a free endpoint.
// The optional probe is the actual pointer hit and face normal in world space.
export function sceneSurfaceOutline(
  options: SceneSurfaceQueryOptions,
  worldToFrame: Matrix4,
  taut: boolean,
  probe?: { point: Vector3; normal: Vector3; radius: number },
) {
  // Work in the support's horizontal frame. Rotating a thin board in a
  // level-aligned box otherwise changes its apparent width and depth.
  const id = options.targetIds?.length === 1 && options.targetIds[0]
  const host = id && sceneRegistry.nodes.get(id)
  const local = worldToFrame.clone().identity()
  if (host) {
    host.updateWorldMatrix(true, false)
    const pose = worldToFrame.clone().multiply(host.matrixWorld)
    const e = pose.elements
    local.makeRotationY(Math.atan2(-e[2], e[0])).copyPosition(pose)
  }
  const toLocal = local.clone().invert().multiply(worldToFrame)
  const result = readRim((visit) => sceneSurfaceBounds(options, toLocal, visit), taut, !!probe)
  if (!result) return
  const { edge, segments } = result
  if (!edge) {
    if (!probe || !segments) return
    const open = exposedSegment(options, segments, probe, toLocal)
    if (open) return { open: open.applyMatrix4(local) }
    if(!result.face || !probe.normal.lengthSq())return
    const point = probe.point.clone().applyMatrix4(toLocal)
    const normal = probe.normal.clone().transformDirection(toLocal)
    const plane = result.face(point, normal)
    const inPlane = point.applyMatrix4(plane.frame.clone().invert())
    const arc = faceArc(plane.segments, inPlane)
    if(!arc) return
    const world = toLocal.clone().invert().multiply(plane.frame)
    const contact = exposedPart(options, arc.lines, arc.at, new Vector3(0,1,0), probe.radius, world)
    if (!contact) return
    const toFrame = local.multiply(plane.frame)
    for (const p of contact) p.applyMatrix4(toFrame)
    return {
      open: new Line3(contact[0]!,contact.at(-1)!),
      face: {via:contact.slice(1,-1),normal:new Vector3(0,1,0).transformDirection(toFrame)},
    }
  }
  const point = new Vector3()
  const hull = edge.hull.map(([x, z]): [number, number] => {
    point.set(x, edge.height, z).applyMatrix4(local)
    return [point.x, point.z]
  })
  const cuts = edge.cuts?.map((cut): [number, number, number] => [...cut])
  return { hull, height: edge.height + local.elements[13], cuts }
}

function exposedSegment(
  options: SceneSurfaceQueryOptions,
  segments: RimSegment[],
  probe: { point: Vector3; normal: Vector3; radius: number },
  toLocal: Matrix4,
) {
  const hit = probe.point.clone().applyMatrix4(toLocal)
  const face = probe.normal.clone().transformDirection(toLocal)
  const offset = new Vector3()
  const outward = new Vector3()
  const normal = new Vector3()
  let closest: Line3 | undefined
  let best = 0.1 ** 2
  for (const { line, pieces } of segments) {
    line.closestPointToPoint(hit, true, offset).sub(hit)
    const d = offset.lengthSq()
    if (d > best || Math.abs(offset.dot(face)) > 0.0005) continue
    // A hit near an end must belong to this span, not across a gap.
    const t = line.closestPointToPointParameter(hit, false)
    if (t < -0.00001 || t > 1.00001) continue
    const { start: a, end: b } = line
    outward.set(b.z - a.z, 0, a.x - b.x).normalize()
    const lateral = face.dot(outward)
    const inward = offset.dot(outward)
    if (lateral < -0.02 || inward < -0.0005 || Math.hypot(lateral, face.y) < 0.9999) continue
    // Check the actual incident half-plane at the hit. A sloping bevel
    // can support a wire, while a nearby parallel sheet cannot claim it.
    if (
      !pieces.some(({ line: piece, faces }) => {
        const u = piece.closestPointToPointParameter(hit, false)
        if (u < -0.00001 || u > 1.00001) return false
        return faces.some(
          ([x, y]) =>
            Math.abs(x * lateral - y * face.y) < 0.002 && inward * x - offset.y * y >= -0.00005,
        )
      })
    )
      continue
    if (closest && d === best && line.distanceSq() <= closest.distanceSq()) continue
    normal.copy(outward)
    best = d
    closest = line
  }
  // Reject a short or covered rim under the pointer instead of picking
  // another, more distant one behind it.
  if (!closest || closest.distance() < 0.06) return
  const at = closest.closestPointToPointParameter(hit, true)
  const points=exposedPart(options,[closest],at,normal,probe.radius,toLocal.clone().invert())
  return points && new Line3(points[0],points[1])
}

// Follow only welded, consistently oriented edges of the picked face.
// Stop at a corner, a fork or the far side of a curved object. A local
// arc must never turn into a self-closing perimeter.
function faceArc(segments: RimSegment[], hit: Vector3) {
  const incident = new Map<Vector3, Line3[]>()
  let picked: Line3 | undefined
  let best=0.1 ** 2
  const offset=new Vector3()
  for(const {line} of segments) {
    const {start:a,end:b}=line
    for(const p of [a,b]) {
      const row=incident.get(p)??[]
      row.push(line)
      incident.set(p,row)
    }
    const t=line.closestPointToPointParameter(hit,false)
    if(t< -0.00001 || t>1.00001) continue
    line.at(t,offset).sub(hit)
    if(offset.x*(b.z-a.z)-offset.z*(b.x-a.x)<-1e-5*line.distance())continue
    const d=offset.lengthSq()
    if(d>best || (picked && d===best && line.distanceSq()<=picked.distanceSq())) continue
    best=d
    picked=line
  }
  if(!picked) return
  const used=new Set([picked])
  const extend=(line:Line3,forward:boolean)=>{
    const run:Line3[]=[]
    let bend=0
    while(true){
      const p=forward?line.end:line.start
      const choices=incident.get(p)!
      if(choices.length!==2)break
      const next=choices.find(s=>!used.has(s))
      if(!next || (forward?next.start:next.end)!==p)break
      const angle=next.delta(new Vector3()).angleTo(line.delta(new Vector3()))
      bend+=angle
      if(angle>Math.PI/6+0.001 || bend>Math.PI/2+0.001)break
      used.add(next)
      run.push(next)
      line=next
    }
    return run
  }
  const before=extend(picked,false)
  const after=extend(picked,true)
  const lines=[...before.reverse(),picked,...after]
  if(lines[0]!.start===lines.at(-1)!.end) return
  return {lines,at:before.length+picked.closestPointToPointParameter(hit,true)}
}

function exposedPart(
  options:SceneSurfaceQueryOptions, lines:Line3[], at:number,
  normal:Vector3, thickness:number, world:Matrix4,
) {
  const radius = Math.max(0.001, thickness)
  const outside = (p: Vector3) => p.clone().addScaledVector(normal, radius).applyMatrix4(world)
  const proximity = createSceneSurfaceProximityQuery(options)
  let start = 0,
    end = lines.length
  for(const [i,line] of lines.entries()){
    for(const [a,b] of surfaceIntervals(outside(line.start),outside(line.end),radius-0.0001,proximity)){
      if(i+b<at)start=Math.max(start,i+b)
      else if(i+a>at)end=Math.min(end,i+a)
      else return
    }
  }
  const path:Vector3[]=[]
  let length=0
  for(let i=Math.floor(start);i<end;i++){
    const line=lines[i]!
    if(!path.length)path.push(line.at(start-i,new Vector3()))
    const stop=line.at(Math.min(1,end-i),new Vector3())
    length+=path.at(-1)!.distanceTo(stop)
    path.push(stop)
  }
  if(length>=0.06)return path
}
