import { pathPointDistance, sceneRegistry, surfaceContactOffset } from '@pascal-app/core'
import { nearestSurfaceEdges, sceneSurfaceOutline } from '@pascal-app/editor/surfaces'
import { Line3, Matrix3, Vector3 } from 'three'
import type { Boundary } from './boundary-layout'
import { pathRange } from './path-range'
import { MAX_SUPPORTS, type StringLightNode, type Vec3 } from './schema'

export type RimSeat = NonNullable<Boundary['rim']>

export function readItemRim(id: string, levelId: string, taut = false) {
  const result = readOutline(id, levelId, taut)
  if (result.open) throw new Error('这里只有一条可用边，请直接点选。')
  return result
}

function readOutline(
  id: string,
  levelId: string,
  taut = false,
  probe?: Parameters<typeof sceneSurfaceOutline>[3],
  saved?: RimSeat['open'],
) {
  const host = sceneRegistry.nodes.get(id),
    level = sceneRegistry.nodes.get(levelId)
  if (!host || !level) throw new Error('请等物品载入后再选外沿。')
  level.updateWorldMatrix(true, false)
  host.updateWorldMatrix(true, true)
  const toLevel = level.matrixWorld.clone().invert()
  const local = host.matrixWorld.clone().invert().multiply(level.matrixWorld)
  if (saved) {
    const toFrame = local.clone().invert()
    const a = new Vector3(...saved.a).applyMatrix4(toFrame)
    const b = new Vector3(...saved.b).applyMatrix4(toFrame)
    // A mirrored host reverses the tangent's handedness. Preserve the
    // chosen side so the bulbs are still outside the surface.
    const outward = new Vector3(...saved.normal).applyNormalMatrix(
      new Matrix3().getNormalMatrix(toFrame),
    )
    if(saved.via) {
      const via=saved.via.map(p=>new Vector3(...p).applyMatrix4(toFrame))
      return {local,open:new Line3(a,b),face:{normal:outward,via}}
    }
    const mirror = outward.dot(new Vector3(b.z - a.z, 0, a.x - b.x)) < 0
    return { local, open: mirror ? new Line3(b, a) : new Line3(a, b) }
  }
  const rim = sceneSurfaceOutline({ targetIds: [id], levelId }, toLevel, taut, probe)
  if (rim?.open) return { local, open: rim.open,face:rim.face }
  if (!rim || rim.hull.length > MAX_SUPPORTS)
    throw new Error('这里没有连续的水平外沿，请靠近边缘点选或用贝塞尔路径布灯。')
  const { height, hull } = rim
  const vertices = hull.map(([x, z]): Vec3 => [x, height, z])
  const normals = vertices.map((p, i) => {
    const q = vertices[(i + 1) % vertices.length]!
    return new Vector3(q[2] - p[2], 0, p[0] - q[0]).normalize()
  })
  return { vertices, normals, toLevel, local, cuts: rim.cuts }
}

export function rimPath(surface: ReturnType<typeof readItemRim>, edge: number, clearance: number) {
  const { vertices, normals } = surface
  const count = vertices.length
  const points = Array.from({ length: count }, (_, i) => {
    const j = (edge + i) % count
    // Limit the corner offset to one conductor radius. Intersecting two
    // offset lines here would make the wire float away from sharp corners.
    const bisector = normals[j]!.clone()
      .add(normals[(j + count - 1) % count]!)
      .normalize()
    return new Vector3(...vertices[j]!).addScaledVector(bisector, clearance).toArray()
  })
  points.push(points[0]!)
  const { lengths, perimeter, pointAt, stopsAt } = pathRange(points, true)
  function route(shift: number, closed: boolean) {
    const stops = closed ? lengths : stopsAt(shift * perimeter, lengths[1]!)
    const turns: NonNullable<RimSeat['turns']> = []
    for (let i = 0; i < count; i++) {
      const j = (edge + i) % count
      const a = normals[(j + count - 1) % count]!,
        b = normals[j]!
      const bend = a.z * b.x - a.x * b.z
      if (bend <= 1e-6) continue
      const at = lengths[i]! - stops[0]!,
        run = stops.at(-1)! - stops[0]!
      const nearest = closed ? at : at - perimeter * Math.round((at - run / 2) / perimeter)
      turns.push([nearest / run, Math.min(10, bend / Math.max(1e-7, 1 + a.dot(b)))])
    }
    const cuts: NonNullable<RimSeat['cuts']> = []
    for (const [index, from, to] of surface.cuts ?? []) {
      const i = (index - edge + count) % count
      const l = lengths[i]!,
        width = lengths[i + 1]! - l
      // The outside corner offset extends the cable past the physical
      // board end. Project joints in real length instead of scaling them.
      const p = vertices[index]!,
        q = vertices[(index + 1) % count]!
      const axis = new Vector3(...q).sub(new Vector3(...p))
      const span = axis.length()
      axis.normalize()
      const overhang = axis.dot(new Vector3(...p).sub(new Vector3(...points[i]!)))
      const projection = axis.dot(new Vector3(...points[i + 1]!).sub(new Vector3(...points[i]!)))
      const distance = (s: number) => l + (width * (overhang + span * s)) / projection
      for (const lap of [-perimeter, 0, perimeter]) {
        const a = lap + distance(from),
          b = lap + distance(to)
        if (b <= stops[0]! || a >= stops.at(-1)!) continue
        for (let j = 0; j < stops.length - 1; j++) {
          const u = stops[j]!,
            v = stops[j + 1]!
          if (a >= v || b <= u) continue
          cuts.push([j, Math.max(0, (a - u) / (v - u)), Math.min(1, (b - u) / (v - u))])
        }
      }
    }
    return {
      points: closed ? points.slice(0, -1) : stops.map(pointAt),
      cuts: cuts.length ? cuts : undefined,
      turns: turns.length ? turns : undefined,
    }
  }
  return { points, lengths, perimeter, pointAt, route }
}

export function itemRim(
  id: string,
  levelId: string,
  config: Boundary,
  radius: number,
  hit?: Vec3,
  surface?: ReturnType<typeof readItemRim>,
  worldNormal?: Vec3,
) {
  const outline =
    surface ??
    readOutline(
      id,
      levelId,
      config.taut,
      hit && worldNormal
        ? { point: new Vector3(...hit), normal: new Vector3(...worldNormal), radius }
        : undefined,
      hit ? undefined : config.rim?.open,
    )
  // Keep the requested inset when temporarily trying a thinner product.
  const rim: RimSeat = { shift: config.rim?.shift ?? 0, inset: config.rim?.inset ?? 0 }
  const distance = surfaceContactOffset(radius, rim.inset)
  const { local } = outline
  let points: Vec3[]
  let start = 0
  const closed = !outline.open && config.range === 'loop'
  if (outline.open) {
    const { start: a, end: b } = outline.open
    const face=outline.face
    const normal = face?.normal ?? new Vector3(b.z - a.z, 0, a.x - b.x).normalize()
    if (!normal.lengthSq() || (!face && Math.abs(a.y - b.y) > 0.0001))
      throw new Error('这条边的方向已改变，请重新选边。')
    rim.shift = 0
    rim.open = {
      a: a.clone().applyMatrix4(local).toArray(),
      b: b.clone().applyMatrix4(local).toArray(),
      normal: normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(local)).toArray(),
      via:face?.via.map(p=>p.clone().applyMatrix4(local).toArray()),
    }
    points = [a,...(face?.via??[]),b].map((p) => p.clone().addScaledVector(normal, distance).toArray())
  } else {
    const { vertices, toLevel } = outline
    const edges = vertices.map((p, i) => ({ i, points: [p, vertices[(i + 1) % vertices.length]!] }))
    start = hit
      ? nearestSurfaceEdges(edges, new Vector3(...hit).applyMatrix4(toLevel), true)[0]!.edge.i
      : config.edge % vertices.length
    const path = rimPath(outline, start, distance)
    // A closed strand changes only its first lamp, so the existing anchors
    // and per-span settings stay at exactly the same corners.
    const route = path.route(rim.shift, closed)
    points = route.points
    rim.cuts = route.cuts
    rim.turns = route.turns
  }
  if (points.length > MAX_SUPPORTS) throw new Error('这段外沿转角过多，请选择更短的一边。')
  const anchors = points.map((p, index) => {
    const i = closed ? index : Math.min(index, points.length - 2)
    const from = points[i]!,
      to = points[(i + 1) % points.length]!
    return {
      index,
      nodeId: id,
      normal: outline.face?.normal.toArray() ?? new Vector3(to[2] - from[2], 0, from[0] - to[0]).normalize().toArray(),
      referencePosition: p,
      localPosition: new Vector3(...p).applyMatrix4(local).toArray(),
    }
  })
  return {
    closed,
    anchors,
    points,
    boundary: {
      ...config,
      range: outline.open ? ('edge' as const) : config.range,
      distance,
      edge: start,
      rim,
    },
    surfaceTargets: [id],
  }
}

// Width edits can move a cable centre by several millimetres. An edited
// support, on the other hand, must never be snapped back by a product change.
export function refitRimRadius(n: StringLightNode, radius: number) {
  const id = n.surfaceTargets[0],
    level = n.parentId
  if (
    !id ||
    !level ||
    !n.boundary?.rim ||
    n.quickMount !== 'rim' ||
    n.curve !== 'straight' ||
    n.spanKinds?.length ||
    n.missingSupports?.length ||
    n.position.some(Boolean) ||
    n.rotation.some(Boolean) ||
    n.anchors.length !== n.points.length ||
    n.anchors.some((a) => a.nodeId !== id)
  )
    return
  let surface: ReturnType<typeof readItemRim> | undefined
  let before: ReturnType<typeof itemRim>
  try {
    if (!n.boundary.rim.open) surface = readItemRim(id, level, n.boundary.taut)
    before = itemRim(id, level, n.boundary, n.cableRadius, undefined, surface)
  } catch {
    return
  }
  if (
    before.points.length !== n.points.length ||
    before.closed !== n.closed ||
    before.points.some((p, i) => pathPointDistance(p, n.points[i]!) > 0.0001)
  )
    return
  return itemRim(id, level, n.boundary, radius, undefined, surface)
}
