import type { Camera, InstancedBufferAttribute, Object3D, Scene, Vector3 } from 'three'
import { SCENE_LAYER } from '../../lib/layers'
import { productField } from './product-light'

// Every source enters the same field. Positions are local metres, power is
// linear RGB, slots are optional animation addresses. A zero radius is a
// virtual source (such as a window) without a visible filament.
export type Emitters = {
  id?: string
  mesh: Object3D
  centers: InstancedBufferAttribute
  power: InstancedBufferAttribute
  slots?: Float32Array
  warm?: boolean
  down?: boolean
  reach: number
  intensity: number
  radius: number
  beam?: { cosine: number; direction?: Vector3 }
  update?: (dusk: number) => void
}
const sources = new WeakMap<Scene, Set<Emitters>>()
export function registerEmitters(scene: Scene, source: Emitters) {
  let list = sources.get(scene)
  if (!list) {
    list = new Set()
    sources.set(scene, list)
  }
  list.add(source)
  return () => {
    list.delete(source)
  }
}

export function createEmitterSync() {
  const field = productField()
  const visible: Emitters[] = []
  return {
    stats: field.stats,
    dispose: field.dispose,
    sync(scene: Scene, dusk = 1, hdr = true, enabled = true, camera?: Camera) {
      visible.length = 0
      if (!enabled) {
        field.mute()
        return null
      }
      for (const run of sources.get(scene) ?? []) {
        let obj: Object3D | null = run.mesh
        while (obj?.visible && obj !== scene) obj = obj.parent
        if (obj !== scene || !run.mesh.layers.isEnabled(SCENE_LAYER) || !run.centers.count) continue
        run.update?.(dusk)
        run.mesh.updateWorldMatrix(true, false)
        visible.push(run)
      }
      return field.sync(scene, visible, dusk, hdr, camera) ?? null
    },
  }
}
