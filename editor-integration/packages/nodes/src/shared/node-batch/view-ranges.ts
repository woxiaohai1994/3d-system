import { type ArrayCamera, type BatchedMesh, type Material, Matrix4, REVISION } from 'three'

type BatchBuffers = {
  _visibilityChanged: boolean
  _matricesTexture: { version: number }
  _indirectTexture: { image: { data: Uint32Array }; needsUpdate: boolean }
  _multiDrawStarts: Int32Array
  _multiDrawCounts: Int32Array
  _multiDrawCount: number
  _multiDrawBytesPerElement: number
}

function view(capacity: number) {
  return {
    coordinateSystem: 0,
    reversedDepth: false,
    projection: new Matrix4(),
    inverse: new Matrix4(),
    world: new Matrix4(),
    indices: new Uint32Array(capacity),
    starts: new Int32Array(capacity),
    counts: new Int32Array(capacity),
    count: 0,
    stride: 0,
  }
}

// Keep Three's own culling result for a few recurring projections, including
// the light. Never retain material state, draw commands or rendered pixels.
export function cacheViewRanges(batch: BatchedMesh) {
  if (REVISION !== '186' || batch.sortObjects) return
  const buffers = batch as unknown as BatchBuffers
  const project = batch.onBeforeRender
  const slots: ReturnType<typeof view>[] = []
  let next = 0
  let revision = -1
  let capacity = 0
  let current: ReturnType<typeof view> | undefined
  batch.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    const length = buffers._multiDrawStarts.length
    const bypass =
      !(renderer as unknown as { isWebGPURenderer?: boolean }).isWebGPURenderer ||
      batch.sortObjects ||
      !batch.perObjectFrustumCulled ||
      (camera as ArrayCamera).isArrayCamera ||
      (material as Material & { wireframe?: boolean }).wireframe
    // r186 marks visibility dirty for membership, geometry replacements and LOD
    // changes. Matrix edits instead increment the matrices texture version.
    if (
      bypass ||
      buffers._visibilityChanged ||
      capacity !== length ||
      revision !== buffers._matricesTexture.version
    ) {
      slots.length = next = 0
      current = undefined
      revision = buffers._matricesTexture.version
      capacity = length
    }
    if (bypass) return project.call(this, renderer, scene, camera, geometry, material, group)
    const indirect = buffers._indirectTexture
    const data = indirect.image.data
    for (const slot of slots) {
      if (
        slot.coordinateSystem !== camera.coordinateSystem ||
        slot.reversedDepth !== camera.reversedDepth ||
        !slot.projection.equals(camera.projectionMatrix) ||
        !slot.inverse.equals(camera.matrixWorldInverse) ||
        !slot.world.equals(batch.matrixWorld)
      )
        continue
      if (slot === current) return
      buffers._multiDrawStarts.set(slot.starts)
      buffers._multiDrawCounts.set(slot.counts)
      buffers._multiDrawCount = slot.count
      buffers._multiDrawBytesPerElement = slot.stride
      for (let i = 0; i < slot.count; i++) {
        if (data[i] === slot.indices[i]) continue
        data.set(slot.indices)
        indirect.needsUpdate = true
        break
      }
      current = slot
      return
    }
    project.call(this, renderer, scene, camera, geometry, material, group)
    const slot = slots[next] ?? view(length)
    slots[next] = slot
    next = (next + 1) % 4
    slot.coordinateSystem = camera.coordinateSystem
    slot.reversedDepth = camera.reversedDepth
    slot.projection.copy(camera.projectionMatrix)
    slot.inverse.copy(camera.matrixWorldInverse)
    slot.world.copy(batch.matrixWorld)
    slot.count = buffers._multiDrawCount
    slot.stride = buffers._multiDrawBytesPerElement
    slot.starts.set(buffers._multiDrawStarts)
    slot.counts.set(buffers._multiDrawCounts)
    slot.indices.set(data.subarray(0, slot.count))
    current = slot
  }
}
