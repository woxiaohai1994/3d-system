import { Matrix4, Plane, Vector3, type Object3D, type InstancedMesh, type Ray } from 'three'
import type { FaceOutline } from './face-outline'
import type { Vec3 } from './schema'

type Panel = { left: number; right: number; top: number; bottom: number }
type Group = { normal: Vector3; along: Vector3; depth: number; panels: Panel[] }
export type SurfaceRow = Omit<Group, 'panels'> & {
  centers: number[]
  bottom: number
  top: number
  pitch: number
}
const up = new Vector3(0, 1, 0)
const mid = (p: Panel) => (p.left + p.right) / 2
const width = (p: Panel) => p.right - p.left

// Work on actual front planes. A mesh may contain the entire object, or a single
// member. Triangle boxes merge only within the same vertical strip and depth.
export function repeatedSurfaces(root: Object3D): SurfaceRow[] {
  root.updateWorldMatrix(true, true)
  const planes = new Map<string, Group>()
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3(),
    v = new Vector3()
  const matrix = new Matrix4()
  let remaining = 220000
  root.traverseVisible((o) => {
    const mesh = o as InstancedMesh
    if (
      !mesh.isMesh ||
      mesh.userData.isCollider ||
      mesh.userData.isPickProxy ||
      mesh.userData.isHelper ||
      'isSkinnedMesh' in mesh
    )
      return
    const geometry = mesh.geometry,
      pos = geometry?.attributes.position
    if (!pos) return
    const index = geometry.index,
      count = index?.count ?? pos.count
    const copies = mesh.isInstancedMesh ? mesh.count : 1
    if (count * copies > remaining * 3) return
    remaining -= (count * copies) / 3
    for (let instance = 0; instance < copies; instance++) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(instance, matrix)
        matrix.premultiply(mesh.matrixWorld)
      } else matrix.copy(mesh.matrixWorld)
      const vertex = (p: Vector3, i: number) =>
        p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(matrix)
      for (let i = 0; i + 2 < count; i += 3) {
        vertex(a, i)
        vertex(b, i + 1)
        vertex(c, i + 2)
        const bottom = Math.min(a.y, b.y, c.y),
          top = Math.max(a.y, b.y, c.y)
        if (top - bottom < 0.012) continue
        n.subVectors(b, a).cross(v.subVectors(c, a)).normalize()
        if (Math.abs(n.y) > 0.94 || n.lengthSq() < 0.5) continue
        const depth = n.dot(a)
        const key = [
          Math.round(n.x * 100),
          Math.round(n.y * 100),
          Math.round(n.z * 100),
          Math.round(depth * 100),
        ].join('/')
        let g = planes.get(key)
        if (!g) {
          g = {
            normal: n.clone(),
            along: new Vector3().crossVectors(up, n).normalize(),
            depth,
            panels: [],
          }
          planes.set(key, g)
        }
        const x = a.dot(g.along),
          y = b.dot(g.along),
          z = c.dot(g.along)
        const left = Math.min(x, y, z),
          right = Math.max(x, y, z)
        if (right - left < 0.004 || right - left > (top - bottom) * 4) continue
        g.panels.push({ left, right, bottom, top })
      }
    }
  })
  const rows: SurfaceRow[] = []
  for (const { normal, along, depth, panels } of planes.values()) {
    if (panels.length < 3) continue
    const strips: Panel[] = []
    for (const p of panels.sort((a, b) => a.left - b.left || a.bottom - b.bottom)) {
      const prev = strips.at(-1)
      if (
        prev &&
        p.left < prev.right - 0.001 &&
        p.bottom <= prev.top + 0.002 &&
        p.top >= prev.bottom - 0.002
      ) {
        prev.top = Math.max(prev.top, p.top)
        prev.bottom = Math.min(prev.bottom, p.bottom)
        prev.right = Math.max(prev.right, p.right)
      } else strips.push(p)
    }
    // Do not bridge a gate or a jump between floors, even if the material is identical.
    const bands = new Map<string, Panel[]>()
    for (const p of strips) {
      const h = p.top - p.bottom
      if (h < 0.07 || width(p) > h * 4) continue
      const key = [Math.round(p.top * 20), Math.round(p.bottom * 20)].join('/')
      const batch = bands.get(key) ?? []
      batch.push(p)
      bands.set(key, batch)
    }
    for (const batch of bands.values()) {
      let start = 0
      while (start + 2 < batch.length) {
        const first = batch[start]!,
          pitch = mid(batch[start + 1]!) - mid(first)
        if (pitch < 0.012 || pitch > Math.max(0.35, (first.top - first.bottom) * 2.5)) {
          start++
          continue
        }
        let j = start + 1
        while (j < batch.length) {
          const p = batch[j]!,
            gap = mid(p) - mid(batch[j - 1]!)
          if (
            Math.abs(gap - pitch) > 0.22 * pitch ||
            Math.abs(width(p) - width(first)) > Math.max(0.008, width(first) * 0.42)
          )
            break
          j++
        }
        if (j - start < 3) {
          start++
          continue
        }
        const run = batch.slice(start, j)
        if (run.length > 4096) {
          start = j
          continue
        }
        rows.push({
          normal,
          along,
          depth,
          centers: run.map(mid),
          pitch,
          bottom: Math.max(...run.map((p) => p.bottom)),
          top: Math.min(...run.map((p) => p.top)),
        })
        start = j
      }
    }
  }
  return rows
}

export function rowFace(row: SurfaceRow, y: number): FaceOutline {
  const { centers, along, normal, depth, bottom, top } = row
  const left = centers[0]!,
    right = centers.at(-1)!
  // The line stays level even if the supporting surface leans.
  const planeAxis = normal.clone().setY(0)
  const point = (x: number, h: number): Vec3 =>
    planeAxis
      .clone()
      .multiplyScalar((depth - normal.y * h) / planeAxis.lengthSq())
      .addScaledVector(along, x)
      .setY(h)
      .toArray()
  const height = Math.max(bottom, Math.min(top, y))
  return {
    corners: [point(left, bottom), point(right, bottom), point(right, top), point(left, top)],
    edge: 0,
    normal: normal.toArray(),
    section: [point(left, height), point(right, height)],
    stations: centers.map((x) => (x - left) / (right - left)),
  }
}

export function pickRow(rows: SurfaceRow[], ray: Ray, hitDistance = Infinity) {
  let best = Infinity,
    face: FaceOutline | undefined
  for (const row of rows) {
    const facing = -ray.direction.dot(row.normal)
    if (facing < 0.12) continue
    const p = ray.intersectPlane(new Plane(row.normal, -row.depth), new Vector3())
    if (!p) continue
    const distance = p.distanceTo(ray.origin)
    if (distance >= best || (distance - hitDistance) * facing > 0.06) continue
    const x = p.dot(row.along),
      extra = Math.min(0.12, row.pitch * 0.52)
    if (
      x < row.centers[0]! - extra ||
      x > row.centers.at(-1)! + extra ||
      p.y < row.bottom - 0.008 ||
      p.y > row.top + Math.min(0.12, (row.top - row.bottom) * 0.18)
    )
      continue
    best = distance
    face = rowFace(row, p.y)
  }
  return face
}
