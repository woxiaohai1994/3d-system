import type { Emitters } from '@pascal-app/viewer'
import { InstancedBufferAttribute, type Object3D, Vector3 } from 'three'
import type { Row } from './wash-settings'

// A wall-specific installation takes over only its section of a template row.
// Compare the mounting surface in building coordinates, before the fixture
// standoff. The eave and wall top can differ by the depth of the fascia.
export type WallMount = { row: Row; baseY: number }
function overrides(mount: WallMount, p: Vector3, normal: Vector3) {
  const { row, baseY } = mount
  if (normal.x * row.normal[0]! + normal.z * row.normal[2]! < 0.999) return false
  if (Math.abs(p.y - row.a[1]! - baseY) > 0.35) return false
  const x = p.x - row.a[0]!,
    z = p.z - row.a[2]!
  if (Math.abs(x * normal.x + z * normal.z) > 0.02) return false
  const dx = row.b[0]! - row.a[0]!,
    dz = row.b[2]! - row.a[2]!
  const along = x * dx + z * dz
  return along >= 0 && along <= dx * dx + dz * dz
}

// Each emitter sits off the wall in level space. The same cone illuminates
// the wall, door trim, ground and any other material beneath the fixture.
export function washEmitters(
  mesh: Object3D,
  rows: Row[],
  distance = 3.6,
  mounts: WallMount[] = [],
): Emitters {
  const count = rows.reduce((n, row) => n + row.count, 0)
  const coords = new Float32Array(count * 3)
  let j = 0
  const p = new Vector3()
  for (const row of rows) {
    const a = new Vector3().fromArray(row.a),
      b = new Vector3().fromArray(row.b)
    const normal = new Vector3().fromArray(row.normal).normalize()
    for (let i = 0; i < row.count; i++) {
      p.lerpVectors(a, b, i / (row.count - 1))
      if (mounts.some((m) => overrides(m, p, normal))) continue
      p.addScaledVector(normal, row.offset).toArray(coords, j * 3)
      j++
    }
  }
  return {
    mesh,
    centers: new InstancedBufferAttribute(coords.subarray(0, j * 3), 3),
    power: new InstancedBufferAttribute(new Float32Array(j * 3), 3),
    beam: { cosine: Math.cos((26 * Math.PI) / 180) },
    reach: distance,
    radius: 0,
    intensity: 0.092,
  }
}
