import {
  type ArrayCamera,
  Box3,
  type Camera,
  Frustum,
  type InstancedMesh,
  Matrix4,
  WebGPUCoordinateSystem,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'

const frustum = new Frustum()
const clip = new Matrix4()
const matrix = new Matrix4()
const box = new Box3()

// Only a trailing run can be removed without renumbering visible instances.
// GPU instance_index also addresses per-lamp animation data and selection IDs.
export function visibleInstanceCount(mesh: InstancedMesh, camera: Camera) {
  const { geometry, material, count } = mesh
  if (
    (camera as ArrayCamera).isArrayCamera ||
    camera.coordinateSystem !== WebGPUCoordinateSystem ||
    count > 512 ||
    mesh.morphTexture ||
    !(material instanceof MeshStandardNodeMaterial) ||
    material.positionNode ||
    material.vertexNode ||
    material.displacementMap ||
    material.wireframe ||
    geometry.morphAttributes.position ||
    !geometry.attributes.position
  )
    return count

  // The tree plugin disables whole-group culling even on its rigid trunks.
  // Keep leaves, bending stems and unknown vertex transforms on the native path.
  const rigidTree = 'windNode' in material && material.windNode === null
  if (
    !rigidTree &&
    (!mesh.frustumCulled ||
      material.setupPosition !== MeshStandardNodeMaterial.prototype.setupPosition)
  )
    return count

  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const local = geometry.boundingBox
  if (!local || local.isEmpty()) return count
  clip
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(mesh.matrixWorld)
  frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth)
  for (let i = count - 1; i >= 0; i--) {
    mesh.getMatrixAt(i, matrix)
    box.copy(local).applyMatrix4(matrix)
    // Expand outwards for float32 GPU transforms at grazing frustum planes.
    box.expandByScalar(0.001 + Math.max(box.min.length(), box.max.length()) * 0.00001)
    if (frustum.intersectsBox(box)) return i + 1
  }
  return 0
}
