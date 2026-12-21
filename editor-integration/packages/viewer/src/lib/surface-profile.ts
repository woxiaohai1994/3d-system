import {
  Box3,
  DoubleSide,
  Line3,
  type Matrix4,
  type Mesh,
  type Object3D,
  Ray,
  Vector3,
} from 'three'
import { getSurfaceBounds, proximityTree, type SurfaceQueryTarget } from './surface-query'

type ProfilePoint = { t: number; height: number }
/** Extract the exposed silhouette along the selected support line. Coordinates
 * are in the caller's frame. Recesses and holes can be spanned between two
 * real contacts. Corners and raised peaks remain independent contacts. */
export function tautSurfaceProfile(
  targets: readonly SurfaceQueryTarget[],
  worldToFrame: Matrix4,
  start: Vector3,
  end: Vector3,
  up: Vector3,
) {
  const vertical = up.clone().normalize()
  const tangent = end.clone().sub(start)
  tangent.addScaledVector(vertical, -vertical.dot(tangent))
  const length = tangent.length()
  if (length < 0.0001 || vertical.lengthSq() === 0) return
  tangent.normalize()
  const normal = new Vector3().crossVectors(tangent, vertical)
  const depth = normal.dot(start),
    origin = tangent.dot(start)
  const span: ProfilePoint[] = []
  const tolerance = 0.0001
  // Slice drawn triangles, including intersections where a neighbouring
  // segment shortens an edge in the middle of a facet.
  const cut = (a: Vector3, b: Vector3, da: number, db: number) => {
    const on = Math.abs(da) <= tolerance
    if (!on && da * db >= 0) return
    const u = on ? 0 : da / (da - db)
    const t = (tangent.dot(a) * (1 - u) + tangent.dot(b) * u - origin) / length
    const height = vertical.dot(a) * (1 - u) + vertical.dot(b) * u
    return { t, height }
  }
  const line = (a: ProfilePoint, b: ProfilePoint) => {
    if (a.t > b.t) {
      line(b, a)
      return
    }
    if (b.t < -tolerance / length || a.t > 1 + tolerance / length) return
    for (const point of [a, b]) {
      const t = Math.min(1, Math.max(0, point.t))
      if (Math.abs(t - point.t) * length < tolerance) span.push({ t, height: point.height })
      else if (b.t > a.t)
        span.push({ t, height: a.height + ((b.height - a.height) * (t - a.t)) / (b.t - a.t) })
    }
  }
  getSurfaceBounds(targets, {}, worldToFrame, (a, b, c) => {
    const x = normal.dot(a) - depth,
      y = normal.dot(b) - depth,
      z = normal.dot(c) - depth
    if (Math.min(x, y, z) > tolerance || Math.max(x, y, z) < -tolerance) return
    const ab = cut(a, b, x, y),
      bc = cut(b, c, y, z),
      ca = cut(c, a, z, x)
    if (ab && bc) line(ab, bc)
    if (bc && ca) line(bc, ca)
    if (ca && ab) line(ca, ab)
  })
  span.sort((a, b) => a.t - b.t || b.height - a.height)
  const chain: ProfilePoint[] = []
  for (const p of span) {
    const last = chain.at(-1)
    if (last && (p.t - last.t) * length < tolerance) {
      if (last.height >= p.height) continue
      chain.pop()
    }
    while (chain.length >= 2) {
      const a = chain.at(-2)!,
        b = chain.at(-1)!
      const chord = a.height + ((p.height - a.height) * (b.t - a.t)) / (p.t - a.t)
      if (b.height > chord + tolerance) break
      chain.pop()
    }
    chain.push(p)
  }
  if (
    chain.length < 2 ||
    chain[0]!.t * length > tolerance ||
    (1 - chain.at(-1)!.t) * length > tolerance
  )
    return
  chain[0]!.t = 0
  chain.at(-1)!.t = 1
  return chain
}

// Locate just the hidden pieces of a segment. Testing whole subsegments
// first catches thin crossings that evenly spaced point probes can miss.
export function surfaceIntervals(
  a: Vector3,
  b: Vector3,
  radius: number,
  probe: (line: Line3, limit: number) => { distance: number } | null,
) {
  const intervals: [number, number][] = []
  const segment = new Line3()
  const length = a.distanceTo(b)
  const cut = (lo: number, hi: number) => {
    segment.start.lerpVectors(a, b, lo)
    segment.end.lerpVectors(a, b, hi)
    const hit = probe(segment, radius)
    if (!hit || hit.distance >= radius) return
    const size = (hi - lo) * length
    if (size <= 0.01 || hit.distance + size <= radius) {
      const last = intervals.at(-1)
      if (last?.[1] === lo) last[1] = hi
      else intervals.push([lo, hi])
      return
    }
    const mid = (lo + hi) / 2
    cut(lo, mid)
    cut(mid, hi)
  }
  cut(0, 1)
  return intervals
}

// A wide bounding box alone cannot identify a layer one can weave through.
// Require repeated depth crossings or an open sheet on several off-axis rays.
// A pot, plinth, trunk or solid shell must not become a contact exemption.
export function layeredSurfaceParts(root: Object3D) {
  root.updateWorldMatrix(true, true)
  const local = root.matrixWorld.clone().invert()
  const bounds = new Box3()
  const parts: { mesh: Mesh; box: Box3; matrix: Matrix4 }[] = []
  root.traverseVisible((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || mesh.userData.excludeSurfaceQuery || !mesh.geometry?.attributes.position)
      return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const matrix = local.clone().multiply(mesh.matrixWorld)
    const box = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix)
    if (box.isEmpty()) return
    bounds.union(box)
    parts.push({ mesh, box, matrix })
  })
  const size = bounds.getSize(new Vector3())
  const axes = ([0, 1, 2] as const)
    .slice()
    .sort((a, b) => size.getComponent(b) - size.getComponent(a))
  const chosen = new Set<Object3D>()
  for (const { mesh, box, matrix } of parts) {
    const span = box.getSize(new Vector3())
    // Tall stems can move the assembly's major axis away from the
    // two axes spanned by its canopy. Check coverage on all three axes.
    const coverage = axes.map((i) => span.getComponent(i) / Math.max(1e-6, size.getComponent(i)))
    if (coverage[0]! < 0.5 || coverage.filter((v) => v >= 0.65).length < 2) continue
    const tree = proximityTree(mesh.geometry)
    if (!tree) continue
    const inverse = matrix.invert()
    let layered = 0
    // Stacked blades expose their layers from above, trailing foliage from the side.
    for (let axis = 0; axis < 3 && layered < 3; axis++) {
      const z = axes[2 - axis]!,
        x = axes[(3 - axis) % 3]!,
        y = axes[(4 - axis) % 3]!
      for (let i = 0; i < 8 && layered < 3; i++)
        for (let j = 0; j < 8; j++) {
          const p = box.min.clone()
          p.setComponent(x, p.getComponent(x) + (span.getComponent(x) * (i + 0.47)) / 8)
          p.setComponent(y, p.getComponent(y) + (span.getComponent(y) * (j + 0.53)) / 8)
          p.setComponent(z, p.getComponent(z) - 0.01)
          const ray = new Ray(p, new Vector3().setComponent(z, 1)).applyMatrix4(inverse)
          const hits = tree.raycast(ray, DoubleSide).sort((a, b) => a.distance - b.distance)
          const layers = hits.filter(
            (h, k) => !k || h.distance - hits[k - 1]!.distance > 1e-5,
          ).length
          if (layers === 1 || layers > 2) layered++
        }
    }
    if (layered >= 3) chosen.add(mesh)
  }
  return chosen
}
