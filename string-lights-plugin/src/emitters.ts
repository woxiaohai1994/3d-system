import type { Emitters } from '@pascal-app/viewer'
import { InstancedMesh, InstancedBufferAttribute, Matrix4, Vector3 } from 'three'
import type { LightGeometry } from './geometry'
import type { BulbHead } from './appearance'
import { bulbReach, candela, profiles, referenceBrightness } from './photometry'

// Read the same linear RGB buffer and instance transforms as the emissive
// material. A multipart GLB produces one light per bulb, not one per material.
export function bulbEmitters(
  geometry: LightGeometry,
  head: BulbHead,
  diameter: number,
  reachScale?: number,
): Emitters | null {
  const lamps = geometry.group.children.find(
    (child): child is InstancedMesh =>
      child instanceof InstancedMesh && child.geometry.hasAttribute('lightEmission'),
  )
  if (!lamps || !lamps.count) return null
  const power = lamps.geometry.getAttribute('lightEmission') as InstancedBufferAttribute
  const centers = new InstancedBufferAttribute(new Float32Array(lamps.count * 3), 3)
  lamps.geometry.computeBoundingBox()
  const center = lamps.geometry.boundingBox!.getCenter(new Vector3())
  const p = new Vector3(),
    matrix = new Matrix4()
  let version = -1
  const update = () => {
    if (version === lamps.instanceMatrix.version) return
    version = lamps.instanceMatrix.version
    for (let i = 0; i < lamps.count; i++) {
      lamps.getMatrixAt(i, matrix)
      p.copy(center).applyMatrix4(matrix)
      centers.setXYZ(i, p.x, p.y, p.z)
    }
    centers.needsUpdate = true
  }
  update()
  const profile = profiles[head]
  return {
    mesh: geometry.group,
    centers,
    power,
    update,
    reach: bulbReach(head, reachScale),
    intensity: candela(profile.lumens) / referenceBrightness,
    radius: Math.max(0.004, diameter / 2),
  }
}
