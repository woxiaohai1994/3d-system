import {
  type AnyNode,
  type AnyNodeId,
  capturePointAttachment,
  resolvePointAttachment,
  type useScene,
} from '@pascal-app/core'
import { ItemNode } from '@pascal-app/core/schema'
import { isStringLight, type Vec3 } from '@xiaohai/pascal-string-lights/schema'
import type { ModelRecord } from '../model-assets/contracts'

export function componentAsset(record: ModelRecord) {
  const asset = ItemNode.shape.asset.parse(record.asset)
  // The imported set already defines the hanging position. This is an in-place swap.
  if (asset.attachTo === 'wall-side') asset.offset[2] -= asset.dimensions[2] / 2
  delete asset.attachTo
  return asset
}

// A wedding chair is filed with the wedding set but interchanges with seating.
function styleGroup(category: string, id?: string) {
  if (id?.startsWith('season-fir-') || id === 'oak-X01' || id === 'oak-fir') return 'christmas-tree'
  return id === 'oak-WG02' && category === 'oak-wedding' ? 'oak-seats' : category
}

export function componentChoices(node: ItemNode, records: ModelRecord[]) {
  const current = records.find((r) => r.id === node.asset.id)
  const category = styleGroup(current?.metadata.category ?? node.asset.category, node.asset.id)
  const dressedTree = category === 'christmas-tree' && node.children.length > 0
  const mounting = node.metadata.oakScene
    ? (current?.asset.attachTo ?? node.asset.attachTo)
    : node.asset.attachTo
  return records.filter(
    (r) =>
      r.status === 'published' &&
      !r.baseAsset?.tool &&
      (!dressedTree || (r.facts.dimensions[1] >= 1.5 && r.id !== 'season-fir-flatback')) &&
      styleGroup(r.metadata.category, r.id) === category &&
      r.asset.attachTo === mounting,
  )
}

export function replaceComponent(
  scene: ReturnType<typeof useScene.getState>,
  id: AnyNodeId,
  record: ModelRecord,
) {
  const old = scene.nodes[id]
  if (scene.readOnly || old?.type !== 'item') throw Error('请重新选中一个可编辑的场景物件。')
  if (record.status !== 'published' || record.baseAsset?.tool)
    throw Error('请选择已入库的单件模型。')
  if (!old.metadata.oakScene && old.asset.attachTo !== record.asset.attachTo)
    throw Error('请选择安装方式相同的模型。')
  const asset = old.metadata.oakScene
    ? componentAsset(record)
    : ItemNode.shape.asset.parse(record.asset)
  const updates: Parameters<typeof scene.updateNodes>[0] = []
  const delta =
    ((asset.surface?.height ?? asset.dimensions[1]) -
      (old.asset.surface?.height ?? old.asset.dimensions[1])) *
    old.scale[1]
  for (const childId of old.children) {
    const child = scene.nodes[childId as AnyNodeId]
    if (child?.type !== 'item') continue
    if (child.metadata.followsShape) {
      const position = child.position.map(
        (p, i) => (p * asset.dimensions[i]!) / old.asset.dimensions[i]!,
      ) as Vec3
      const ratio = asset.dimensions[1] / old.asset.dimensions[1]
      const scale = child.scale.map((v) => v * ratio) as Vec3
      updates.push({ id: child.id, data: { position, scale } })
      continue
    }
    const [x, y, z] = child.position
    if (
      Math.abs(x) > (asset.dimensions[0] * old.scale[0]) / 2 + 0.012 ||
      Math.abs(z) > (asset.dimensions[2] * old.scale[2]) / 2 + 0.012
    )
      throw Error(`新模型放不下上面的「${child.name}」，请先移开它或换一个更大的模型。`)
    updates.push({ id: child.id, data: { position: [x, y + delta, z] } })
  }
  // Item mounts are measured from the bottom centre. Transfer their relative
  // location to the new bounds and recapture so subsequent scaling still works.
  if (old.asset.src !== asset.src) {
    const replacement = { ...old, asset }
    for (const light of Object.values(scene.nodes) as unknown[]) {
      if (!isStringLight(light) || !light.anchors.some((a) => a.nodeId === old.id)) continue
      const anchors = light.anchors.map((a) => {
        if (a.nodeId !== old.id) return a
        const p =
          (a.attachment && resolvePointAttachment(a.attachment, scene.nodes)) ?? a.localPosition
        const localPosition = p.map((value, j) => {
          const size = old.asset.dimensions[j]!
          return size > 0 ? (value * asset.dimensions[j]!) / size : value
        }) as Vec3
        return {
          ...a,
          localPosition,
          attachment: capturePointAttachment(replacement, localPosition, scene.nodes),
        }
      })
      updates.push({ id: light.id as AnyNodeId, data: { anchors } as unknown as Partial<AnyNode> })
    }
  }
  updates.push({
    id: old.id,
    data: { asset, name: asset.name, slots: old.asset.src === asset.src ? old.slots : undefined },
  })
  scene.updateNodes(updates)
}
