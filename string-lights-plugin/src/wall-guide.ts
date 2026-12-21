import {
  type AnyNode,
  type BezierHandles,
  straightBezierHandles,
  fitBezierPath,
  getWallArcData,
  getWallCurveFrameAt,
  getWallCurveParameter,
  getWallThickness,
  interpolatePathPoint,
  useScene,
} from '@pascal-app/core'
import { guideAnchor } from './attachment'
import type { LightSettings, Vec3 } from './schema'

type Nodes = Readonly<Record<string, AnyNode>>

// The wall owns the circular profile. Fit short pieces with the common cubic
// kernel, keeping samples out of the list of editable room corners.
export function wallGuide(n: LightSettings, i: number, nodes: Nodes) {
  if (
    n.quickMount !== 'wall' ||
    !n.boundary ||
    n.position.some(Boolean) ||
    n.rotation.some(Boolean)
  )
    return
  const anchor = n.anchors[i]
  if (!anchor || anchor.index !== i) return
  const host = nodes[anchor.nodeId]
  if (host?.type !== 'wall') return
  const arc = getWallArcData(host)
  if (!arc) return
  const a = n.points[i]!,
    b = n.points[(i + 1) % n.points.length]!
  const start = getWallCurveParameter(host, a[0], a[2])
  const end = getWallCurveParameter(host, b[0], b[2])
  const sweep = Math.abs((end - start) * arc.delta)
  if (sweep < 1e-6) return
  const f = getWallCurveFrameAt(host, start)
  const side = Math.sign((a[0] - f.point.x) * f.normal.x + (a[2] - f.point.y) * f.normal.y) || 1
  const distance = side * (getWallThickness(host) / 2 + n.boundary.distance)
  const surface = (u: number): Vec3 => {
    const { point, normal } = getWallCurveFrameAt(host, start + (end - start) * u)
    return [point.x + normal.x * distance, 0, point.y + normal.y * distance]
  }
  // Convex mitres can run past the finite wall. Fit those short returns as
  // their own spans, otherwise endpoint offsets flatten the entire arc.
  const first = surface(0),
    last = surface(1)
  const extension = (a: Vec3, p: Vec3, t: number) => {
    if (t > 1e-7 && t < 1 - 1e-7) return 0
    const length = Math.hypot(a[0] - p[0], a[2] - p[2])
    return length > 1e-5 ? length : 0
  }
  const lead = extension(a, first, start),
    tail = extension(b, last, end)
  const segments = Math.ceil(sweep / (Math.PI / 8))
  const run = sweep * Math.hypot(first[0] - arc.center.x, first[2] - arc.center.y)
  if (run < 1e-6) return
  const total = lead + run + tail
  const knots = Array.from(
    { length: segments + 1 },
    (_, k) => (lead + run * (k / segments)) / total,
  )
  if (lead) knots.unshift(0)
  if (tail) knots.push(1)
  const residual = (p: Vec3, q: Vec3): Vec3 => [p[0] - q[0], 0, p[2] - q[2]]
  const from = residual(lead ? first : a, first)
  const to = residual(tail ? last : b, last)
  return fitBezierPath((u) => {
    if (u === 0) return a
    if (u === 1) return b
    const along = u * total - lead
    const t = Math.min(1, Math.max(0, along / run))
    const p =
      along < 0 && lead
        ? interpolatePathPoint(a, first, (u * total) / lead)
        : along > run && tail
          ? interpolatePathPoint(last, b, (along - run) / tail)
          : surface(t)
    const offset = interpolatePathPoint(from, to, t)
    return [p[0] + offset[0], a[1] + (b[1] - a[1]) * u, p[2] + offset[2]]
  }, knots)
}

// On explicit conversion, expose the same control points so the first
// manual edit cannot straighten an existing curved wall run.
export function releaseWallGuide(n: LightSettings, nodes: Nodes = useScene.getState().nodes) {
  if (n.quickMount !== 'wall' || n.curve !== 'straight' || n.spanKinds?.length ||
    n.anchors.length!==n.points.length || n.points.length<2) return n
  const spans = n.points.length-(n.closed?0:1)
  const runs=Array.from({length:spans},(_,i)=>wallGuide(n,i,nodes))
  if (!runs.some(Boolean)) return n
  const points:Vec3[]=[n.points[0]!]
  const anchors=[n.anchors[0]!]
  const tangents:BezierHandles[]=[{incoming:[0,0,0],outgoing:[0,0,0]}]
  const skippedSpans:number[]=[]
  for(const [i,run] of runs.entries()){
    const next=(i+1)%n.points.length
    const knots=run?.points??[n.points[i]!,n.points[next]!]
    for(let j=1;j<knots.length;j++){
      const last=j===knots.length-1
      const [outgoing,incoming]=run?[run.tangents[j-1]!.outgoing,run.tangents[j]!.incoming]:
        straightBezierHandles(knots[j-1]!,knots[j]!)
      if(n.skippedSpans?.includes(i)) skippedSpans.push(points.length-1)
      tangents.at(-1)!.outgoing=outgoing!
      if(last && next===0){
        tangents[0]!.incoming=incoming!
        continue
      }
      const index=points.length
      const owner=n.anchors[i]!
      const p=knots[j]!
      points.push(p)
      anchors.push(last ? {...n.anchors[next]!,index}:guideAnchor(nodes,owner.nodeId,p,index,owner.normal))
      tangents.push({incoming:incoming!,outgoing:[0,0,0]})
    }
  }
  return {...n,points,tangents,anchors,skippedSpans:skippedSpans.length?skippedSpans:undefined,
    spanKinds: Array.from({length:points.length-(n.closed?0:1)},()=>'bezier' as const)}
}
