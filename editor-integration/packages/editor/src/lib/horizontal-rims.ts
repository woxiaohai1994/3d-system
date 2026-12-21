import { convexHull2D, type PolygonPoint2D as Point } from '@pascal-app/core'
import { type Box3, Line3, Matrix4, Vector3 } from 'three'
import { type FaceEdge, surfaceEdges } from './surface-edges'

type Rim = { height: number; hull: Point[]; cuts?: [number, number, number][] }
type Vertex = { point: Vector3; adjacent: Vertex[] }
type RimPiece = { line: Line3; faces: [number, number][] }
export type RimSegment = { line: Line3; pieces: RimPiece[] }
type Visit = ReturnType<typeof horizontalRims>['triangle']
type RimResult = {
  taut: boolean
  edge?: Rim
  segments?: RimSegment[]
  face?: ReturnType<typeof createFaceQuery>
}

// Repeated pointer hits usually differ in position only. Compare the actual
// drawn triangles, including instance and visibility changes, so no scene
// objects or stale registration handles have to survive between queries.
export function createRimQuery() {
  const points: number[] = []
  let last: RimResult | undefined
  return (read: (visit: Visit) => Box3 | null, taut: boolean, open = false) => {
    const previous = last
    last = undefined
    let i = 0,
      changed = previous?.taut !== taut
    function append(p: Vector3) {
      if (!changed && (points[i] !== p.x || points[i + 1] !== p.y || points[i + 2] !== p.z))
        changed = true
      if (changed) p.toArray(points, i)
      i += 3
    }
    const box = read((a, b, c) => {
      append(a)
      append(b)
      append(c)
    })
    if (!box) {
      points.length = 0
      return
    }
    if (!changed && i === points.length && (!open || previous?.edge || previous?.segments)) {
      last = previous
      return last
    }
    points.length = i
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3()
    function replay(visit: Visit) {
      for (let k = 0; k < points.length; k += 9)
        visit(a.fromArray(points, k), b.fromArray(points, k + 3), c.fromArray(points, k + 6))
    }
    const rims = horizontalRims()
    replay(rims.triangle)
    let edge = rims.outer(box, true, taut)
    if (!edge && box.max.y - box.min.y >= 0.01) {
      const slices = horizontalRims()
      replay(slices.section(box))
      edge = slices.outer(box, false)
    }
    last = !edge && open
      ? { taut, segments: rims.segments(), face: createFaceQuery(replay) }
      : { taut, edge }
    return last
  }
}

// A hit defines a real plane at any orientation. Reuse the horizontal
// topology routine in that plane, without slicing through other triangles.
function createFaceQuery(replay: (visit: Visit) => void) {
  let cached: { frame: Matrix4; normal: Vector3; height: number; segments: RimSegment[] } | undefined
  return (point: Vector3, normal: Vector3) => {
    const height = normal.dot(point)
    if (cached && cached.normal.distanceToSquared(normal) < 1e-16 && Math.abs(cached.height-height) < 1e-7)
      return cached
    const z = Math.abs(normal.z) < 0.9 ? new Vector3(0,0,1) : new Vector3(1,0,0)
    const x = new Vector3().crossVectors(normal,z).normalize()
    z.crossVectors(x,normal)
    const frame = new Matrix4().makeBasis(x,normal,z).setPosition(point)
    const inverse = frame.clone().invert()
    const rims = horizontalRims()
    // Preserve the adjacent face's slope to identify an actual crease.
    // The only snap permitted is the same 10 µm weld used for mesh joins.
    const onPlane = (p:Vector3) => Math.abs(p.dot(normal)-height) <= 1e-5
    replay((a,b,c)=>{
      const u=onPlane(a), v=onPlane(b), w=onPlane(c)
      if (Number(u)+Number(v)+Number(w)<2) return
      a.applyMatrix4(inverse)
      b.applyMatrix4(inverse)
      c.applyMatrix4(inverse)
      if(u) a.y=0
      if(v) b.y=0
      if(w) c.y=0
      rims.triangle(a,b,c)
    })
    cached = {frame, normal, height, segments:rims.segments(true)}
    return cached
  }
}

// A silhouette or a convex hull can run across empty space. Only accept
// cycles of real mesh edges, including the inside turns of a concave lip.
export function horizontalRims() {
  const bands = new Map<number, FaceEdge[]>()
  function edge(a: Vector3, b: Vector3, c?: Vector3) {
    if (Math.abs(a.y - b.y) > 1e-5 || a.distanceToSquared(b) < 1e-14) return
    const height = Math.round((a.y + b.y) * 1000)
    let band = bands.get(height)
    if (!band) {
      band = []
      bands.set(height, band)
    }
    band.push({ a: a.clone(), b: b.clone(), c: c?.clone() })
  }
  function triangle(a: Vector3, b: Vector3, c: Vector3) {
    edge(a, b, c)
    edge(b, c, a)
    edge(c, a, b)
  }
  function outer(box: Box3, joinPanels = true, taut = false) {
    const size = box.getSize(box.min.clone())
    let best: Rim | undefined
    let assembled: Rim | undefined
    let bestArea = 0
    for (const [bandY, edges] of bands) {
      if (bandY / 2000 < box.min.y + size.y * 0.5 - 0.0005 || edges.length < 3) continue
      const vertices = new Map<Vector3, Vertex>()
      const join = (p: Vector3) => {
        let v = vertices.get(p)
        if (!v) {
          v = { point: p, adjacent: [] }
          vertices.set(p, v)
        }
        return v
      }
      for (const { a, b, internal } of surfaceEdges(edges)) {
        if (internal) continue
        const u = join(a),
          v = join(b)
        u.adjacent.push(v)
        v.adjacent.push(u)
      }
      const panels: Point[][] = []
      const seen = new Set<Vertex>()
      for (const start of vertices.values()) {
        if (seen.has(start)) continue
        const loop: Vector3[] = []
        let prev: Vertex | undefined,
          current = start
        while (!seen.has(current)) {
          seen.add(current)
          if (current.adjacent.length !== 2) break
          loop.push(current.point)
          const next: Vertex =
            current.adjacent[0] === prev ? current.adjacent[1]! : current.adjacent[0]!
          prev = current
          current = next
        }
        if (current !== start || loop.length < 3) continue
        const hull: Point[] = []
        let area = 0,
          height = 0,
          left = Infinity,
          right = -Infinity,
          near = Infinity,
          far = -Infinity
        for (let i = 0; i < loop.length; i++) {
          const a = loop[(i + loop.length - 1) % loop.length]!,
            b = loop[i]!,
            c = loop[(i + 1) % loop.length]!
          area += b.x * c.z - b.z * c.x
          height += b.y
          left = Math.min(left, b.x)
          right = Math.max(right, b.x)
          near = Math.min(near, b.z)
          far = Math.max(far, b.z)
          const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)
          if (Math.abs(cross) > 1e-7 * Math.hypot(c.x - a.x, c.z - a.z)) hull.push([b.x, b.z])
        }
        height /= loop.length
        if (hull.length >= 3 && Math.abs(area) > 1e-7) panels.push(hull)
        if (
          hull.length < 3 ||
          right - left < Math.max(0.06, size.x * 0.7) ||
          far - near < Math.max(0.06, size.z * 0.7)
        )
          continue
        // Prefer the outer skin over a lining. On equal footprints the
        // lower edge leaves room for a pendant.
        if (
          Math.abs(area) < 1e-7 ||
          Math.abs(area) < bestArea - 1e-7 ||
          (best && Math.abs(area) <= bestArea + 1e-7 && height >= best.height)
        )
          continue
        if (area < 0) hull.reverse()
        let origin = 0
        for (let i = 1; i < hull.length; i++) {
          const [x, z] = hull[i]!,
            [u, v] = hull[origin]!
          if (
            Math.round(x * 10000) < Math.round(u * 10000) ||
            (Math.round(x * 10000) === Math.round(u * 10000) && z < v)
          )
            origin = i
        }
        best = { height, hull: [...hull.slice(origin), ...hull.slice(0, origin)] }
        bestArea = Math.abs(area)
      }
      if (joinPanels && !best && panels.length > 1 && vertices.size <= 2048) {
        const joined = panelRim(panels, vertices.values().next().value!.point.y, size, taut)
        if (joined && (!assembled || joined.height < assembled.height)) assembled = joined
      }
    }
    return best ?? assembled
  }
  // When a curved surface has no horizontal facet edges, intersect the
  // actual triangles instead. Never close an open section with a hull.
  function section(box: Box3) {
    const height = box.max.y - box.min.y
    const cuts = [0.875, 0.725, 0.525].map((f) => box.min.y + height * f)
    return (a: Vector3, b: Vector3, c: Vector3) => {
      for (const y of cuts) {
        // A half-open rule gives a shared vertex to only one side.
        const p = a.y > y,
          q = b.y > y,
          r = c.y > y
        if (p === q && q === r) continue
        const start = p === q ? c : q === r ? a : b
        const u = start === a ? b : a
        const v = start === c ? b : c
        const at = (end: Vector3) => start.clone().lerp(end, (y - start.y) / (end.y - start.y))
        const from = at(u),
          to = at(v)
        edge(from, to)
      }
    }
  }
  // Open runs come only from triangle edges. A horizontal slice through a
  // curved body can give a ring, but its broken pieces are not physical lips.
  function segments(onFace=false) {
    const lines: RimSegment[] = []
    for (const edges of bands.values()) {
      const incident = new Map<Vector3, Line3[]>()
      const spans = new Map<Line3, RimPiece>()
      for (const { a, b, internal, dirs } of surfaceEdges(edges)) {
        if (internal) continue
        // Orient each edge so its supporting face is on the left in plan.
        // Vertical seams lack such a face. A ridge supported from both
        // sides has no unambiguous outside either.
        const side = dirs.find(([x,y]) => onFace ? Math.abs(y)<1e-7 : Math.abs(x) >= 0.8)?.[0]
        if (!side) continue
        if (onFace) {
          // A shallow continuation is a tessellation seam. A face above
          // the selected plane covers the edge on the installation side.
          if (dirs.some(([x,y]) => y>0.02 || x*Math.sign(side)<-0.866)) continue
        } else if (dirs.some(([x]) => x * Math.sign(side) < -0.02)) continue
        const line = side > 0 ? new Line3(a, b) : new Line3(b, a)
        // A merged run can have bevels on only some of its constituent
        // pieces. Retain each triangle's inward/up direction separately.
        spans.set(line, { line, faces: dirs.map(([x, y]) => [x * Math.sign(side), y]) })
        for (const p of [a, b]) {
          const row = incident.get(p) ?? []
          row.push(line)
          incident.set(p, row)
        }
      }
      for (const [line, piece] of spans) {
        spans.delete(line)
        const pieces = [piece]
        const result = line.clone()
        const axis = line.delta(new Vector3()).normalize()
        // Merge shared endpoints only. Never jump a slot, infer a closing
        // edge or continue through a fork.
        for (const forward of [true, false]) {
          let end = forward ? line.end : line.start
          while (incident.get(end)?.length === 2) {
            const next = incident.get(end)!.find((s) => spans.has(s))
            if (!next || (forward ? next.start : next.end) !== end) break
            const p = forward ? next.end : next.start
            if (p.clone().sub(line.start).cross(axis).lengthSq() > 1e-10) break
            end = p
            pieces.push(spans.get(next)!)
            spans.delete(next)
          }
          if (forward) result.end = end
          else result.start = end
        }
        lines.push({ line: result, pieces })
      }
    }
    return lines
  }
  return { triangle, outer, section, segments }
}

// Keep the missing support intervals even for a taut crossing. The
// caller needs them for attachments that require solid contact.
function panelRim(
  panels: Point[][],
  height: number,
  size: Vector3,
  taut: boolean,
): Rim | undefined {
  const hull = convexHull2D(panels.flat())
  if (hull.length < 3 || hull.length > 512) return
  const z = hull.map((p) => p[1])
  if (
    Math.max(...z) - Math.min(...z) < size.z * 0.82 ||
    Math.max(...hull.map((p) => p[0])) - hull[0]![0] < size.x * 0.82
  )
    return
  const cuts: [number, number, number][] = []
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!,
      b = hull[(i + 1) % hull.length]!
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz)
    const project = ([x, z]: Point) => ((x - a[0]) * dx + (z - a[1]) * dz) / len
    const off = ([x, z]: Point) => Math.abs((x - a[0]) * dz - (z - a[1]) * dx) > 0.0001 * len
    const intervals: [number, number][] = []
    for (const panel of panels)
      for (let j = 0; j < panel.length; j++) {
        const p = panel[j]!,
          q = panel[(j + 1) % panel.length]!
        if (off(p) || off(q)) continue
        const u = project(p),
          v = project(q)
        intervals.push([Math.min(u, v), Math.max(u, v)])
      }
    const support: [number, number][] = []
    for (const [u, v] of intervals.sort(([a], [b]) => a - b)) {
      const last = support.at(-1)
      if (!last || u > last[1] + 0.0001) support.push([u, v])
      else last[1] = Math.max(last[1], v)
    }
    if (!support.length || support[0]![0] > 0.0001 || support.at(-1)![1] < len - 0.0001) return
    let gap = 0
    for (let j = 1; j < support.length; j++) {
      const [a, b] = support[j - 1]!,
        [c, d] = support[j]!
      // Automatic bridging requires two real landings. Widely separated
      // pieces still need an explicit user path.
      if (c - b > (taut ? Math.min(b - a, d - c) : 0.012) + 1e-6) return
      cuts.push([i, b / len, c / len])
      gap += c - b
    }
    if ((!taut && gap > len * 0.05) || cuts.length > 512) return
  }
  return { height, hull, cuts }
}
