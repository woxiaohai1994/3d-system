import { Plane, Ray, Line3, type Mesh, type Object3D, Triangle, Vector3 } from 'three'
import type { Vec3 } from './schema'

export type FaceOutline = {
  corners: Vec3[]
  holes?: Vec3[][]
  stations?: number[]
  normal: Vec3
  edge: number
  // World-space contacts on the surface, before applying the lamp clearance.
  section?: [Vec3, Vec3]
}

export function faceLine(face: FaceOutline, edge?: number): [Vec3, Vec3] {
  if (edge === undefined && face.section) return face.section
  const i = edge ?? face.edge
  return [face.corners[i]!, face.corners[(i + 1) % face.corners.length]!]
}

export function lineOffset(face: FaceOutline) {
  if (!face.section) return 0
  const [a, b] = faceLine(face, face.edge)
  const p = new Vector3(...face.section[0])
  return new Line3(new Vector3(...a), new Vector3(...b))
    .closestPointToPoint(p, false, new Vector3())
    .distanceTo(p)
}

// Intersect the pointer ray with the locked plane, not with the nearest
// scene mesh. Along the parallel through that hit, use only the interval
// containing the pointer. Other intervals may be across a notch or opening.
export function faceSection(face: FaceOutline, ray: Ray): [Vec3, Vec3] | undefined {
  const [a, b] = faceLine(face, face.edge)
  const origin = new Vector3(...a)
  const normal = new Vector3(...face.normal)
  if (Math.abs(ray.direction.dot(normal)) < 1e-7) return
  const hit = ray.intersectPlane(
    new Plane().setFromNormalAndCoplanarPoint(normal, origin),
    new Vector3(),
  )
  if (!hit) return
  const along = new Vector3(...b).sub(origin).projectOnPlane(normal).normalize()
  const across = normal.cross(along)
  const cuts: number[] = []
  const epsilon = 1e-6
  const point = (t: number): Vec3 => hit.clone().addScaledVector(along, t).toArray()
  for (const ring of [face.corners, ...(face.holes ?? [])]) {
    const xy = ring.map((p) => {
      const v = new Vector3(...p).sub(hit)
      const h = v.dot(across)
      return { x: v.dot(along), y: Math.abs(h) < epsilon ? 0 : h }
    })
    for (let i = 0; i < xy.length; i++) {
      const u = xy[i]!,
        v = xy[(i + 1) % xy.length]!
      if (
        u.y === 0 &&
        v.y === 0 &&
        Math.min(u.x, v.x) <= epsilon &&
        Math.max(u.x, v.x) >= -epsilon
      ) {
        if (Math.abs(v.x - u.x) < 0.005) return
        return [point(Math.min(u.x, v.x)), point(Math.max(u.x, v.x))]
      }
      if (u.y > 0 !== v.y > 0) cuts.push(u.x + ((v.x - u.x) * u.y) / (u.y - v.y))
    }
  }
  cuts.sort((x, y) => x - y)
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    const start = cuts[i]!,
      end = cuts[i + 1]!
    if (start <= epsilon && end >= -epsilon && end - start >= 0.005)
      return [point(start), point(end)]
  }
}

export function edgeAt(corners: Vec3[], point: Vector3) {
  let index = 0,
    distance = Infinity
  const nearest = new Vector3()
  for (let i = 0; i < corners.length; i++) {
    const a = new Vector3(...corners[i]!)
    const b = new Vector3(...corners[(i + 1) % corners.length]!)
    const d = new Line3(a, b).closestPointToPoint(point, true, nearest).distanceTo(point)
    if (d < distance) {
      index = i
      distance = d
    }
  }
  return { index, distance }
}

// Start at the actual picked triangle. Only coplanar neighbours sharing an
// entire edge belong to its face. Weld split UV/normal seams by position.
export function pickedFace(
  object: Object3D,
  faceIndex: number,
  contact: Vec3,
  towardEye?: Vector3,
): FaceOutline | undefined {
  const face = connectedFace(object, faceIndex, contact, towardEye)
  if (!face || !towardEye) return face
  return perimeter(face, object, faceIndex, contact, towardEye)
}

function perimeter(
  face: NonNullable<ReturnType<typeof connectedFace>>,
  object: Object3D,
  faceIndex: number,
  contact: Vec3,
  towardEye: Vector3,
): FaceOutline {
  const { corners } = face
  const side = corners.map((p, i) =>
    new Vector3(...p).distanceTo(new Vector3(...corners[(i + 1) % corners.length]!)),
  )
  const longest = Math.max(...side)
  // Thin trim often covers a broad plane. Follow the incoming ray only
  // within this mesh, and only a few centimetres behind the trim.
  if (face.area / longest > Math.min(0.16, longest * 0.08)) return face
  const mesh = object as Mesh
  const { index, attributes } = mesh.geometry
  const attr = attributes.position!
  const vertex = (i: number) =>
    new Vector3()
      .fromBufferAttribute(attr, index ? index.getX(i) : i)
      .applyMatrix4(mesh.matrixWorld)
  const ray = new Ray(new Vector3(...contact), towardEye.clone().normalize().negate())
  const hit = new Vector3()
  let depth = 0.12,
    backing: FaceOutline | undefined
  for (let i = 0; i + 2 < (index?.count ?? attr.count); i += 3) {
    if (i === faceIndex * 3) continue
    const a = vertex(i),
      b = vertex(i + 1),
      c = vertex(i + 2)
    if (!ray.intersectTriangle(a, b, c, false, hit)) continue
    const d = hit.distanceTo(ray.origin)
    if (d < 0.0002 || d >= depth || new Triangle(a, b, c).getArea() < face.area) continue
    const candidate = connectedFace(object, i / 3, hit.toArray(), towardEye)
    if (candidate && candidate.area > face.area * 4) {
      depth = d
      backing = candidate
    }
  }
  if (backing) return backing
  return { ...face, edge: side.indexOf(longest) }
}

// Line mode uses the actual front face, including a narrow fascia. Only
// whole-outline selection may look behind trim for a larger backing plane.
export function createFaceFollower() {
  let last:
    | {
        mesh: Mesh
        geometry: Mesh['geometry']
        matrix: Mesh['matrixWorld']
        positionVersion: number
        indexVersion?: number
        triangles: Set<number>
        face: FaceOutline
        outline: boolean
      }
    | undefined
  return (
    hit: { object: Object3D; faceIndex?: number; point: Vec3 },
    ray: Ray,
    nearEdge?: 'outline' | ((face: FaceOutline) => number | undefined),
  ): FaceOutline | undefined => {
    const outline = nearEdge === 'outline'
    const mesh = hit.object as Mesh
    const index = hit.faceIndex
    if (!mesh.isMesh || index == null) return
    mesh.updateWorldMatrix(true, false)
    const geometry = mesh.geometry
    const position = geometry.attributes.position
    if (!position) return
    const positionVersion = 'version' in position ? position.version : position.data.version
    const indexVersion = geometry.index?.version
    if (
      !last ||
      last.outline !== outline ||
      last.mesh !== mesh ||
      last.geometry !== geometry ||
      last.positionVersion !== positionVersion ||
      last.indexVersion !== indexVersion ||
      !last.matrix.equals(mesh.matrixWorld) ||
      (outline && ray.direction.dot(new Vector3(...last.face.normal)) > 0) ||
      !last.triangles.has(index * 3)
    ) {
      const found = connectedFace(mesh, index, hit.point, ray.direction.clone().negate())
      if (!found) return
      const { corners, holes, normal, triangles } = found
      // Prefer a consistent direction across the entire face. A short end
      // becoming nearer than the long edge must not turn the line sideways.
      let edge = 0,
        longest = 0,
        low = Infinity
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i]!,
          b = corners[(i + 1) % corners.length]!
        const length = new Vector3(...a).distanceTo(new Vector3(...b))
        const y = (a[1] + b[1]) / 2
        if (length > longest + 0.001 || (Math.abs(length - longest) <= 0.001 && y < low)) {
          edge = i
          longest = length
          low = y
        }
      }
      last = {
        mesh,
        geometry,
        matrix: mesh.matrixWorld.clone(),
        positionVersion,
        indexVersion,
        triangles,
        outline,
        face: outline
          ? perimeter(found, mesh, index, hit.point, ray.direction.clone().negate())
          : { corners, holes, normal, edge },
      }
    }
    const face = last.face
    if (outline) return face
    const edge = nearEdge?.(face)
    if (edge !== undefined && edge !== face.edge && face.corners[edge]) {
      // Crossing to the opposite parallel edge must not reverse colour
      // sequences or switch which side the distance is measured from.
      const direction = (i: number) => {
        const [a, b] = faceLine(face, i)
        return new Vector3(...b).sub(new Vector3(...a)).normalize()
      }
      if (Math.abs(direction(edge).dot(direction(face.edge))) < 0.99998) face.edge = edge
    }
    const section = faceSection(face, ray)
    if (!section) return
    const normal = new Vector3(...face.normal)
    if (normal.dot(ray.direction) > 0) normal.negate()
    return { ...face, normal: normal.toArray(), section }
  }
}

function connectedFace(object: Object3D, faceIndex: number, contact: Vec3, towardEye?: Vector3) {
  const mesh = object as Mesh
  if (
    !mesh.isMesh ||
    'isInstancedMesh' in mesh ||
    'isBatchedMesh' in mesh ||
    mesh.userData.isPickProxy ||
    mesh.userData.isCollider
  )
    return
  const { index, attributes } = mesh.geometry
  const attr = attributes.position
  if (!attr) return
  const count = index?.count ?? attr.count
  if (count > 600000 || faceIndex < 0 || faceIndex * 3 + 2 >= count) return
  mesh.updateWorldMatrix(true, false)
  const vertex = (i: number) =>
    new Vector3()
      .fromBufferAttribute(attr, index ? index.getX(i) : i)
      .applyMatrix4(mesh.matrixWorld)
  const at = faceIndex * 3
  const tri = new Triangle(vertex(at), vertex(at + 1), vertex(at + 2))
  const normal = tri.getNormal(new Vector3())
  if (
    normal.lengthSq() < 0.9 ||
    tri
      .closestPointToPoint(new Vector3(...contact), new Vector3())
      .distanceTo(new Vector3(...contact)) > 0.004
  )
    return
  if (towardEye && normal.dot(towardEye) < 0) normal.negate()
  const offset = normal.dot(tri.a)
  const coords = new Map<string, Vector3>()
  const owners = new Map<string, number[]>()
  const triangles = new Map<number, string[]>()
  const key = (p: Vector3) =>
    p
      .toArray()
      .map((x) => Math.round(x * 10000))
      .join(',')
  const edge = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a)
  for (let i = 0; i + 2 < count; i += 3) {
    const points = [vertex(i), vertex(i + 1), vertex(i + 2)]
    if (points.some((p) => Math.abs(normal.dot(p) - offset) > 0.001)) continue
    const ids = points.map(key)
    if (new Set(ids).size < 3) continue
    triangles.set(i, ids)
    ids.forEach((id, k) => {
      coords.set(id, points[k]!)
      const e = edge(id, ids[(k + 1) % 3]!)
      const list = owners.get(e)
      if (list) list.push(i)
      else owners.set(e, [i])
    })
  }
  const boundary = new Map<string, string[]>()
  const pending = [at],
    seen = new Set<number>()
  const link = (a: string, b: string) => {
    const list = boundary.get(a)
    if (list) list.push(b)
    else boundary.set(a, [b])
  }
  while (pending.length) {
    const i = pending.pop()!
    if (seen.has(i)) continue
    seen.add(i)
    const ids = triangles.get(i)
    if (!ids) return
    for (let k = 0; k < 3; k++) {
      const a = ids[k]!,
        b = ids[(k + 1) % 3]!
      const adjacent = owners.get(edge(a, b))!
      if (adjacent.length === 1) {
        link(a, b)
        link(b, a)
      } else if (adjacent.length === 2)
        pending.push(adjacent[0] === i ? adjacent[1]! : adjacent[0]!)
      else return
    }
  }
  // Prefer the outer boundary over holes. Collinear splits are one edge.
  const holes: Vec3[][] = []
  let best: Vector3[] = [],
    area = 0
  while (boundary.size) {
    const first = boundary.keys().next().value!
    let prev = '',
      current = first
    const loop: Vector3[] = []
    do {
      const next = boundary.get(current)
      if (next?.length !== 2) return
      loop.push(coords.get(current)!)
      boundary.delete(current)
      const to = next[0] === prev ? next[1]! : next[0]!
      prev = current
      current = to
    } while (current !== first)
    const cross = new Vector3()
    const simple = loop.filter((v, i) => {
      const a = loop[(i + loop.length - 1) % loop.length]!,
        b = loop[(i + 1) % loop.length]!
      cross.add(new Vector3().crossVectors(v, b))
      return v.clone().sub(a).normalize().dot(b.clone().sub(v).normalize()) < 0.99998
    })
    const size = Math.abs(normal.dot(cross)) / 2
    if (size > area) {
      if (best.length) holes.push(best.map((p) => p.toArray()))
      area = size
      best = simple
    } else if (simple.length >= 3) holes.push(simple.map((p) => p.toArray()))
  }
  if (area < 0.01 || best.length < 3 || best.length > 128) return
  const corners = best.map((p) => p.toArray() as Vec3)
  const near = edgeAt(corners, new Vector3(...contact))
  let preferred = near.index
  // A click inside a sloping face normally means its low eave. Explicit
  // clicks near another edge always win, including the ridge.
  if (near.distance > 0.22 && Math.abs(normal.y) > 0.1 && Math.abs(normal.y) < 0.997) {
    let y = Infinity
    for (let i = 0; i < best.length; i++) {
      const a = best[i]!,
        b = best[(i + 1) % best.length]!
      if (Math.abs(a.y - b.y) < 0.005 && a.y < y) {
        preferred = i
        y = a.y
      }
    }
  }
  return { corners, holes, normal: normal.toArray(), edge: preferred, area, triangles: seen }
}
