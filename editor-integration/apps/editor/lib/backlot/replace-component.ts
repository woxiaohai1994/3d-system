import type { AnyNodeId, useScene } from '@pascal-app/core'
import { ItemNode } from '@pascal-app/core/schema'
import type { ModelRecord } from '../model-assets/contracts'

export function componentAsset(record: ModelRecord) {
  const asset = ItemNode.shape.asset.parse(record.asset)
  // The imported set already defines the hanging position. This is an in-place swap.
  if (asset.attachTo === 'wall-side') asset.offset[2] -= asset.dimensions[2] / 2
  delete asset.attachTo
  return asset
}

export function replaceComponent(
  scene: ReturnType<typeof useScene.getState>,
  id: AnyNodeId,
  record: ModelRecord,
) {
  const old = scene.nodes[id]
  if (scene.readOnly || old?.type !== 'item' || !old.metadata.oakScene)
    throw Error('请重新选中一个可编辑的场景物件。')
  if (record.status !== 'published' || record.baseAsset?.tool)
    throw Error('请选择已入库的单件模型。')
  const asset = componentAsset(record)
  const updates: Parameters<typeof scene.updateNodes>[0] = []
  const delta =
    ((asset.surface?.height ?? asset.dimensions[1]) -
      (old.asset.surface?.height ?? old.asset.dimensions[1])) *
    old.scale[1]
  for (const childId of old.children) {
    const child = scene.nodes[childId as AnyNodeId]
    if (child?.type !== 'item') continue
    const [x, y, z] = child.position
    if (
      Math.abs(x) > (asset.dimensions[0] * old.scale[0]) / 2 + 0.012 ||
      Math.abs(z) > (asset.dimensions[2] * old.scale[2]) / 2 + 0.012
    )
      throw Error(`新模型放不下上面的「${child.name}」，请先移开它或换一个更大的模型。`)
    updates.push({ id: child.id, data: { position: [x, y + delta, z] } })
  }
  updates.push({ id: old.id, data: { asset, name: asset.name } })
  scene.updateNodes(updates)
}
