import type { Camera, Group, Object3D, Scene } from 'three'
import { pausedViewports } from './scene-output'

type Entry = { object: Object3D; group: Group | null }
type Candidates = {
  entries: Entry[]
  order: { parent: Object3D; child: Object3D; index: number }[]
}
type Branch = Object3D & {
  isLOD?: boolean
  isLight?: boolean
  isSprite?: boolean
  isMesh?: boolean
  isLine?: boolean
  isPoints?: boolean
  isClippingGroup?: boolean
  isBundleGroup?: boolean
}
type Projection = (
  object: Object3D,
  camera: Camera,
  order: number,
  list: unknown,
  clipping: unknown,
) => void

const indices = new WeakMap<Scene, ProjectionIndex>()

// LayerPassIndex owns hierarchy and mask notifications. Cache only structural
// candidates, never frustum results, visibility, render order or draw commands.
export class ProjectionIndex {
  private readonly views = new Map<number, Candidates>()

  constructor(private readonly scene: Scene) {
    indices.set(scene, this)
  }

  invalidate() {
    this.views.clear()
  }

  dispose() {
    this.invalidate()
    indices.delete(this.scene)
  }

  private collect(object: Branch, mask: number, group: Group | null, view: Candidates) {
    const matched = (object.layers.mask & mask) !== 0
    // Native recursion must keep control of clipping, LOD and render bundles.
    if (
      object.isBundleGroup ||
      (matched &&
        (object.isClippingGroup ||
          object.isLOD ||
          object.isLight ||
          object.isSprite ||
          object.isMesh ||
          object.isLine ||
          object.isPoints))
    ) {
      view.entries.push({ object, group })
      return
    }
    if (matched && (object as Group).isGroup) group = object as Group
    const children = object.children
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!
      const before = view.entries.length
      this.collect(child, mask, group, view)
      if (children.length > 1 && before !== view.entries.length)
        view.order.push({ parent: object, child, index: i })
    }
  }

  entries(mask: number) {
    const view = this.views.get(mask)
    // R3F insertBefore can reorder existing siblings without child events.
    // Validate only slots contributing a candidate. Native subtrees are live.
    if (view?.order.every((slot) => slot.parent.children[slot.index] === slot.child))
      return view.entries
    if (this.views.size >= 4) this.invalidate()
    const next: Candidates = { entries: [], order: [] }
    this.collect(this.scene, mask, null, next)
    this.views.set(mask, next)
    return next.entries
  }
}

// r186 recurses via this._projectObject. Keep the original implementation for
// every candidate and for all other scenes, including the layer-pass proxies.
export function installProjectionIndex(renderer: { _projectObject: Projection }) {
  const project = renderer._projectObject
  if (!project) return
  renderer._projectObject = function (object, camera, order, list, clipping) {
    const scene = object as Scene
    const index = scene.isScene && pausedViewports.has(scene) && indices.get(scene)
    if (!index) return project.call(this, object, camera, order, list, clipping)
    if (!scene.visible) return
    outer: for (const { object: node, group } of index.entries(camera.layers.mask)) {
      for (let parent = node.parent; parent && parent !== scene; parent = parent.parent) {
        if (!parent.visible) continue outer
      }
      project.call(this, node, camera, group?.renderOrder ?? order, list, clipping)
    }
  }
}
