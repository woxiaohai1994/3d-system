import type { AnyNodeId, ItemNode, SceneApi } from '@pascal-app/core'

export function uniformItemScale(
  initial: ItemNode['scale'],
  relativeChange: number,
): ItemNode['scale'] {
  const sizes = initial.map(Math.abs).filter((size) => size > 0)
  if (!sizes.length) return initial
  const reference = Math.max(...sizes)
  // Preserve pre-existing proportions and allow an out-of-range model to move back into range.
  const minRatio = Math.min(1, 0.01 / Math.min(...sizes))
  const maxRatio = Math.max(1, 10 / reference)
  const steps = Math.round(relativeChange * reference * 100)
  const ratio = Math.max(minRatio, Math.min(maxRatio, 1 + steps / (reference * 100)))
  return [initial[0] * ratio, initial[1] * ratio, initial[2] * ratio]
}

export function commitItemScale(node: ItemNode, scale: ItemNode['scale'], scene: SceneApi) {
  if (scale.every((value, i) => value === node.scale[i])) return
  scene.update(node.id, { scale })
  if (node.parentId && (node.asset.attachTo === 'wall' || node.asset.recessed)) {
    scene.markDirty(node.parentId as AnyNodeId)
  }
}
