import type { Box3, BufferGeometry, Matrix4, Object3D } from 'three'

type Bounded = Object3D & {
  geometry?: BufferGeometry
  boundingBox?: Box3 | null
  computeBoundingBox?: () => void
}

// Match Box3.expandByObject's non-precise path. Keep updating the transform
// and the union each sample, but don't project eight unchanged corners again.
export class ShadowBounds {
  private readonly boxes = new WeakMap<Object3D, { local: Box3; matrix: Matrix4; world: Box3 }>()

  expand(target: Box3, node: Bounded) {
    node.updateWorldMatrix(false, false)
    if (node.geometry) {
      const owner = node.boundingBox === undefined ? node.geometry : node
      if (owner.boundingBox === null) owner.computeBoundingBox?.()
      const local = owner.boundingBox
      if (local) {
        let entry = this.boxes.get(node)
        if (!entry) {
          entry = {
            matrix: node.matrixWorld.clone(),
            local: local.clone(),
            world: local.clone().applyMatrix4(node.matrixWorld),
          }
          this.boxes.set(node, entry)
        } else if (!entry.matrix.equals(node.matrixWorld) || !entry.local.equals(local)) {
          entry.matrix.copy(node.matrixWorld)
          entry.local.copy(local)
          entry.world.copy(local).applyMatrix4(node.matrixWorld)
        }
        target.union(entry.world)
      }
    }
    const children = node.children
    for (let i = 0; i < children.length; i++) this.expand(target, children[i]!)
  }
}
