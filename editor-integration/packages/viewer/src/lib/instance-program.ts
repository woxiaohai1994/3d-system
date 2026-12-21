import {
  type Camera,
  type InstancedMesh,
  REVISION,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import { visibleInstanceCount } from './instance-tail'
import { installProjectionIndex } from './projection-index'
import { pausedViewports } from './scene-output'
import { installUniformWrites } from './uniform-writes'

// Three's unnamed instance buffers normally include a process-wide node ID.
// Only the buffer name is stabilised. Each builder still owns its bindings,
// and incompatible array lengths, attributes or passes retain separate programs.
export function installInstancePrograms(renderer: WebGPURenderer) {
  const backend = renderer.backend
  if (!(backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) return
  if (REVISION === '186') {
    installProjectionIndex(renderer as unknown as Parameters<typeof installProjectionIndex>[0])
    installBatchDraws(backend as unknown as BatchBackend)
    installUniformWrites(backend as unknown as Parameters<typeof installUniformWrites>[0])
  }
  const create = backend.createNodeBuilder.bind(backend)
  backend.createNodeBuilder = (object, owner) => {
    const builder = create(object, owner)
    const uniform = builder.getUniformFromNode.bind(builder)
    const names = new Map<object, string>()
    builder.getUniformFromNode = (node, type, stage, name) => {
      if (type === 'buffer' && !name) {
        name = names.get(node)
        if (!name) {
          name = 'oakInstanceBuffer' + names.size
          names.set(node, name)
        }
      }
      return uniform(node, type, stage, name)
    }
    return builder
  }
}

type BatchDraw = {
  scene?: Scene
  camera?: Camera
  object: {
    isInstancedMesh?: boolean
    isBatchedMesh?: boolean
    name: string
    _multiDrawCount: number
    _multiDrawStarts: Int32Array
    _multiDrawCounts: Int32Array
    _multiDrawBytesPerElement: number
  }
  getIndex(): unknown
  getIndirect(): unknown
  material: { transparent?: boolean; wireframe?: boolean }
}

type BatchBackend = {
  _draw: (
    ro: BatchDraw,
    info: unknown,
    data: unknown,
    pipeline: unknown,
    bindings: unknown,
    buffers: unknown,
    params: unknown,
    encoder: unknown,
    sets: unknown,
    cameraIndex?: number,
  ) => void
}

// r186 WebGPU emulates a multi-draw with a loop of firstInstance = i.
// Equal ranges can use a single draw: the shader still indexes the very same
// visibility/sort indirection table with instance_index. Keep LOD order.
// Leave transparent, wireframe and indirect draws to Three.
export function installBatchDraws(backend: BatchBackend) {
  const draw = backend._draw
  if (!draw) return
  backend._draw = function (
    ro,
    info,
    data,
    pipeline,
    bindings,
    buffers,
    params,
    encoder,
    sets,
    cameraIndex,
  ) {
    const mesh = ro.object
    if (
      mesh.isInstancedMesh &&
      ro.scene &&
      pausedViewports.has(ro.scene) &&
      ro.camera &&
      ro.getIndirect() === null
    ) {
      const instances = mesh as unknown as InstancedMesh
      const range = params as { instanceCount: number }
      if (ro.material === instances.material && range.instanceCount === instances.count) {
        const count = visibleInstanceCount(instances, ro.camera)
        if (!count) return
        if (count < range.instanceCount) params = { ...range, instanceCount: count }
      }
    }
    if (
      mesh.isBatchedMesh &&
      mesh.name === 'item-batch' &&
      mesh._multiDrawCount > 1 &&
      !ro.material.transparent &&
      !ro.material.wireframe &&
      ro.getIndirect() === null
    ) {
      const starts = mesh._multiDrawStarts
      const counts = mesh._multiDrawCounts
      const count = mesh._multiDrawCount
      let i = 1
      while (i < count && starts[i] === starts[0] && counts[i] === counts[0]) i++
      // Keep Three in charge of binding state and the first run. It always
      // passes firstInstance = 0 for an ordinary draw, so subsequent runs
      // must use the actual table offset, not restart at the first instance.
      const pass = encoder as GPURenderPassEncoder
      const stats = info as {
        update(object: BatchDraw['object'], size: number, instances: number): void
      }
      if (i === count || (pass && stats)) {
        const indexed = ro.getIndex() !== null
        const stride = indexed ? mesh._multiDrawBytesPerElement : 1
        const range = {
          firstVertex: starts[0]! / stride,
          vertexCount: counts[0],
          instanceCount: i,
          firstInstance: 0,
        }
        // Only the final command encoder should see an ordinary draw. The
        // material, shader, textures and culling were built as a batch.
        mesh.isBatchedMesh = false
        try {
          draw.call(
            this,
            ro,
            info,
            data,
            pipeline,
            bindings,
            buffers,
            range,
            encoder,
            sets,
            cameraIndex,
          )
        } finally {
          mesh.isBatchedMesh = true
        }
        while (i < count) {
          const first = i
          const size = counts[i]!
          const start = starts[i]!
          do i++
          while (i < count && starts[i] === start && counts[i] === size)
          const instances = i - first
          if (indexed) pass.drawIndexed(size, instances, start / stride, 0, first)
          else pass.draw(size, instances, start, first)
          stats.update(mesh, size, instances)
        }
        return
      }
    }
    return draw.call(
      this,
      ro,
      info,
      data,
      pipeline,
      bindings,
      buffers,
      params,
      encoder,
      sets,
      cameraIndex,
    )
  }
}
