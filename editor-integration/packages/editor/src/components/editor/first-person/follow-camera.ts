import { Box3, Matrix4, type Mesh, type Quaternion, Triangle, Vector3 } from 'three'
import type { MeshBVH } from 'three-mesh-bvh'

const basis = new Matrix4()
const tilt = new Matrix4()
const local = new Matrix4()
const inverse = new Matrix4()
const volume = new Box3()
const bounds = new Box3()
const face = new Triangle()

// The box runs from the eyes along the camera arm. First find unobstructed
// depth, then fit the shoulder offset into that corridor. A side wall therefore
// recenters the shot instead of pushing the lens into the actor's head.
function clearance(meshes: Mesh[], axis: 'x' | 'z', radius: number) {
  for (const mesh of meshes) {
    const tree = mesh.geometry.boundsTree as MeshBVH | undefined
    if (!tree || !mesh.visible || mesh.userData.excludeCollisionCheck) continue
    local.copy(mesh.matrixWorld).invert().multiply(basis)
    bounds.copy(volume).applyMatrix4(local)
    if (mesh.geometry.boundingBox && !bounds.intersectsBox(mesh.geometry.boundingBox)) continue
    inverse.copy(local).invert()
    tree.shapecast({
      intersectsBounds: (box) => bounds.intersectsBox(box),
      intersectsTriangle: (triangle) => {
        face.copy(triangle)
        face.a.applyMatrix4(inverse)
        face.b.applyMatrix4(inverse)
        face.c.applyMatrix4(inverse)
        if (!volume.intersectsTriangle(face)) return false
        // Both sides of thin walls count. Bisect only faces inside the arm.
        let lo = radius
        let hi = volume.max[axis]
        while (hi - lo > 0.002) {
          const mid = (lo + hi) / 2
          volume.max[axis] = mid
          if (volume.intersectsTriangle(face)) hi = mid
          else lo = mid
        }
        volume.max[axis] = lo
        return lo === radius
      },
    })
  }
  return volume.max[axis] - radius
}

export function followCameraArm() {
  let depth = Infinity
  let side = Infinity
  const offset = new Vector3()
  return (
    eye: Vector3,
    rotation: Quaternion,
    meshes: Mesh[],
    scale: number,
    portrait: boolean,
    dt: number,
  ) => {
    const distance = portrait ? 4.25 : 3.05
    const length = Math.hypot(distance, 0.24) * scale
    const radius = 0.1
    basis
      .makeRotationFromQuaternion(rotation)
      .multiply(tilt.makeRotationX(-Math.atan2(0.24, distance)))
      .setPosition(eye)
    volume.min.setScalar(-radius)
    volume.max.set(radius, radius, length + radius)
    // Withdraw immediately on impact, ease back into place after passing it.
    const recover = (last: number, next: number) =>
      last >= next ? next : last + (next - last) * (1 - Math.exp(-8 * Math.min(dt, 0.05)))
    depth = recover(depth, clearance(meshes, 'z', radius))
    volume.max.z = depth + radius
    volume.max.x = radius + ((portrait ? 0.54 : 0.78) * scale * depth) / length
    side = recover(side, clearance(meshes, 'x', radius))
    return offset.set(side, 0, depth).applyMatrix4(basis).sub(eye)
  }
}
