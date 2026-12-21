import type { Emitters } from '@pascal-app/viewer'
import { InstancedMesh, InstancedBufferAttribute, Matrix4, Vector3 } from 'three'
import type { LightGeometry } from './geometry'
import type { BulbHead } from './appearance'
import { bulbReach, referenceBrightness } from './photometry'

// Read the same linear RGB buffer and instance transforms as the emissive
// material. A multipart GLB produces one light per bulb, not one per material.
export function bulbEmitters(
  geometry: LightGeometry,
  head: BulbHead,
  diameter: number,
  reachScale?: number,
  overhead = false,
  id = '',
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
  if (lamps.userData.emitterOffset !== undefined) center.set(0, lamps.userData.emitterOffset, 0)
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
  // Oak35 source power at the library's nominal brightness, in scene units.
  const powerByHead = {
    s14: 0.103,
    c9: diameter >= 0.045 ? 0.032 : 0.002,
    c6: 0.0028,
    mini: 0.0021,
  }
  return {
    mesh: geometry.group,
    centers,
    power,
    id,
    slots: lamps.geometry.getAttribute('lampSlot').array as Float32Array,
    reach: Math.min(
      bulbReach(head, reachScale),
      ((head === 's14' ? 3.5 : head === 'c9' ? 2 : 1) * (reachScale ?? 2)) / 2,
    ),
    down: overhead || head === 's14',
    update,
    intensity: powerByHead[head] / referenceBrightness,
    radius: Math.max(0.004, diameter / 2),
  }
}
