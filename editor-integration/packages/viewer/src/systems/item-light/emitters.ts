import { type InstancedBufferAttribute, Matrix4, type Object3D, type Scene, Vector3 } from 'three'
import { stride } from './light-grid'
import { SurfaceLight } from './surface-light'

export type Emitters = {
  mesh: Object3D
  centers: InstancedBufferAttribute
  power: InstancedBufferAttribute
  reach: number
  intensity: number
  radius: number
  beam?: { cosine: number }
  update?: () => void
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
  let light = new SurfaceLight()
  let data = new Float32Array(0)
  const p = new Vector3(),
    axis = new Vector3()
  const last = new WeakMap<
    Emitters,
    { matrix: Matrix4; offset: number; pose: number; color: number; beam: number }
  >()
  let order: Emitters[] = []
  const sync = (scene: Scene) => {
    const visible: Emitters[] = []
    let length = 0
    for (const run of sources.get(scene) ?? []) {
      let obj: Object3D | null = run.mesh
      while (obj && obj.visible && obj !== scene) obj = obj.parent
      if (obj !== scene) continue
      run.update?.()
      run.mesh.updateWorldMatrix(true, false)
      length += run.centers.count * stride
      visible.push(run)
    }
    const reset =
      length !== data.length ||
      order.length !== visible.length ||
      visible.some((s, i) => s !== order[i])
    if (length !== data.length) data = new Float32Array(length)
    order = visible
    let moved = reset,
      changed = reset,
      offset = 0
    for (const run of visible) {
      const { centers, power, mesh, reach, intensity, radius, beam } = run
      const transform = mesh.matrixWorld
      const cosine = beam?.cosine ?? -1
      const prev = last.get(run)
      const pose =
        reset ||
        !prev ||
        prev.offset !== offset ||
        prev.pose !== centers.version ||
        !transform.equals(prev.matrix)
      const color = reset || !prev || prev.color !== power.version || cosine !== prev.beam
      moved ||= pose
      changed ||= color
      if (pose || color) {
        axis.set(0, -1, 0).transformDirection(transform)
        for (let i = 0; i < centers.count; i++) {
          const k = offset + i * stride
          if (pose) {
            p.fromBufferAttribute(centers, i).applyMatrix4(transform).toArray(data, k)
            data[k + 3] = reach
            data[k + 7] = radius * radius
            axis.toArray(data, k + 8)
          }
          if (color) {
            data[k + 4] = power.getX(i) * intensity
            data[k + 5] = power.getY(i) * intensity
            data[k + 6] = power.getZ(i) * intensity
            data[k + 11] = cosine
          }
        }
        last.set(run, {
          matrix: prev && !pose ? prev.matrix : transform.clone(),
          offset,
          pose: centers.version,
          color: power.version,
          beam: cosine,
        })
      }
      offset += centers.count * stride
    }
    if (moved || changed) {
      const next = light.sync(data, moved)
      if (next !== light) light.removeFromParent()
      light = next
      if (length && !light.parent) scene.add(light)
      light.visible = length > 0
      return light
    }
    return null
  }
  return {
    sync,
    dispose() {
      light.removeFromParent()
      light.dispose()
      data = new Float32Array(0)
      order = []
    },
  }
}
