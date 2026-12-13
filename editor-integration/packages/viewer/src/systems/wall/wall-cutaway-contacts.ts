import { DEFAULT_WALL_THICKNESS, type SpaceBoundaryFace, type WallNode } from '@pascal-app/core'

type Point = [number, number]
export type RoomBoundary = { boundary: SpaceBoundaryFace; region: object }
type Face = {
  node: WallNode
  region: object
  a: Point
  b: Point
  dx: number
  dz: number
  length: number
  radius: number
  minX: number
  maxX: number
}
const EPS = 1e-6

// Room loops wind consistently. Two different nodes form a shared partition only where
// their room-facing edges run in opposite directions and their wall bodies touch.
export function touchingRoomWalls(
  nodes: WallNode[],
  uses: Map<string, RoomBoundary[]>,
): Map<string, [Point, Point][]> {
  const faces: Face[] = []
  for (const node of nodes) {
    if (node.curveOffset) continue
    for (const { boundary, region } of uses.get(node.id) ?? []) {
      const a = boundary.points[0]!,
        b = boundary.points[boundary.points.length - 1]!
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (length <= EPS) continue
      const radius = (node.thickness ?? DEFAULT_WALL_THICKNESS) / 2
      faces.push({
        node,
        region,
        a,
        b,
        dx: (b[0] - a[0]) / length,
        dz: (b[1] - a[1]) / length,
        length,
        radius,
        minX: Math.min(a[0], b[0]) - radius,
        maxX: Math.max(a[0], b[0]) + radius,
      })
    }
  }
  faces.sort((a, b) => a.minX - b.minX)
  const contacts = new Map<string, [Point, Point][]>()
  for (let i = 0; i < faces.length; i++) {
    const face = faces[i]!
    for (let j = i + 1; j < faces.length; j++) {
      const other = faces[j]!
      if (other.minX > face.maxX + EPS) break
      if (
        other.region === face.region ||
        other.node === face.node ||
        face.dx * other.dx + face.dz * other.dz > -1 + EPS
      )
        continue
      const x = other.a[0] - face.a[0],
        z = other.a[1] - face.a[1]
      const projection = x * face.dx + z * face.dz
      const end = projection + other.length * (face.dx * other.dx + face.dz * other.dz)
      const lo = Math.max(0, end),
        hi = Math.min(face.length, projection)
      if (hi - lo <= EPS) continue
      const pointAt = (t: number): Point => [face.a[0] + face.dx * t, face.a[1] + face.dz * t]
      const overlap: [Point, Point] = [pointAt(lo), pointAt(hi)]
      const separation = ([px, pz]: Point) =>
        Math.abs((px - other.a[0]) * other.dz - (pz - other.a[1]) * other.dx)
      if (overlap.some((p) => separation(p) > face.radius + other.radius + EPS)) continue
      for (const { node } of [face, other]) {
        const list = contacts.get(node.id) ?? []
        list.push(overlap)
        contacts.set(node.id, list)
      }
    }
  }
  return contacts
}
