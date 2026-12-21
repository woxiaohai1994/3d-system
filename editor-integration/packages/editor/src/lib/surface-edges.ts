import type { Vector3 } from 'three'

export type FaceEdge = { a: Vector3; b: Vector3; c?: Vector3 }

// Build the boundary after splitting coincident long and short edges at
// their common endpoints. Triangle order and non-matching subdivisions on
// opposite sides of a join must not change the exposed support.
export function surfaceEdges(faces: FaceEdge[]) {
  const cells = new Map<string, Vector3[]>()
  const ends: Vector3[] = []
  const vertices = new Map<Vector3, number>()
  const weld = 0.00001
  for (const p of faces.flatMap(({ a, b }) => [a, b]).sort((a, b) => a.x - b.x || a.z - b.z)) {
    const x = Math.floor(p.x / weld),
      z = Math.floor(p.z / weld)
    let match: Vector3 | undefined
    for (let i = x - 1; i <= x && !match; i++)
      for (let j = z - 1; j <= z + 1 && !match; j++)
        match = cells.get(i + ':' + j)?.find((q) => p.distanceToSquared(q) <= weld * weld)
    if (!match) {
      const id = x + ':' + z
      const cell = cells.get(id) ?? []
      cell.push(p)
      cells.set(id, cell)
      vertices.set(p, ends.length)
      ends.push(p)
    } else vertices.set(p, vertices.get(match)!)
  }
  const ordered = {
    x: ends,
    z: [...ends].sort((a, b) => a.z - b.z),
  }
  type Span = { a: Vector3; b: Vector3; dirs: [number, number][]; internal: boolean }
  const edges = new Map<string, Span>()
  function emit(a: Vector3, b: Vector3, c?: Vector3) {
    const from = vertices.get(a)!,
      to = vertices.get(b)!
    if (from === to) return
    const id = from < to ? from + '/' + to : to + '/' + from
    let edge = edges.get(id)
    if (!edge) {
      edge = { a: ends[from]!, b: ends[to]!, dirs: [], internal: false }
      edges.set(id, edge)
    }
    if (edge.internal || !c) return
    const dx = edge.b.x - edge.a.x,
      dz = edge.b.z - edge.a.z
    const side = ((c.z - edge.a.z) * dx - (c.x - edge.a.x) * dz) / Math.hypot(dx, dz)
    const along = ((c.x - edge.a.x) * dx + (c.z - edge.a.z) * dz) / (dx * dx + dz * dz)
    const up = c.y - edge.a.y - (edge.b.y - edge.a.y) * along
    const length = Math.hypot(side, up)
    if (length < 1e-9) return
    const x = side / length,
      y = up / length
    // Opposite half-planes are one surface, including vertical panels.
    // Oppositely wound duplicates on the same side are still one boundary.
    if (edge.dirs.some(([u, v]) => u * x + v * y < -0.99999999)) edge.internal = true
    else edge.dirs.push([x, y])
  }
  for (let { a, b, c } of faces) {
    if (vertices.get(a) === vertices.get(b)) continue
    const axis = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z) ? 'x' : 'z'
    if (a[axis] > b[axis]) [a, b] = [b, a]
    const dx = b.x - a.x,
      dz = b.z - a.z
    const tolerance = weld * Math.hypot(dx, dz)
    const row = ordered[axis]
    let lo = 0,
      hi = row.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (row[mid]![axis] <= a[axis] + 1e-6) lo = mid + 1
      else hi = mid
    }
    let previous = a
    for (let i = lo; i < row.length; i++) {
      const p = row[i]!
      if (p[axis] >= b[axis] - 1e-6) break
      if (Math.abs((p.z - a.z) * dx - (p.x - a.x) * dz) > tolerance) continue
      const fraction = (p[axis] - a[axis]) / (b[axis] - a[axis])
      if (Math.abs(p.y - a.y - (b.y - a.y) * fraction) > weld) continue
      emit(previous, p, c)
      previous = p
    }
    emit(previous, b, c)
  }
  return edges.values()
}
