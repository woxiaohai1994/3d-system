import type { AnyNode, AnyNodeId } from '@pascal-app/core'
import type { SceneGraph } from '@pascal-app/core/clone-scene-graph'
import { isStringLight, type StringLightNode, SavedStringLight } from '@xiaohai/pascal-string-lights/schema'
import { z } from 'zod'
import { apiGraphSchema } from './graph-schema'
export const children = (n: AnyNode) =>
  'children' in n && Array.isArray(n.children) ? (n.children as AnyNodeId[]) : []

export function lightHosts(light: StringLightNode) {
  return [
    ...new Set([
      ...light.surfaceTargets,
      ...light.anchors.map((a) => a.nodeId),
      ...(light.scatterAttachment ? [light.scatterAttachment.nodeId] : []),
      ...(light.blend ? [light.blend.fromId, light.blend.toId] : []),
    ]),
  ]
}
export function validateAssembly(asset: SceneGraph) {
  if (!asset.rootNodeIds.length) throw new Error('请选择建筑或楼层中的物件。')
  const queue = asset.rootNodeIds.map((id) => ({ id, parent: null as string | null, depth: 0 }))
  const visited = new Set<string>()
  while (queue.length) {
    const { id, parent, depth } = queue.pop()!
    const n = asset.nodes[id]
    if (
      visited.has(id) ||
      depth > 128 ||
      !n ||
      n.id !== id ||
      n.parentId !== parent ||
      (parent === null) !== (n.type === 'building') ||
      n.type === 'site' ||
      n.type === 'scene-camera'
    )
      throw new Error('组合的父子结构不完整，无法放置。')
    visited.add(id)
    const light: unknown = n
    if (isStringLight(light)) {
      SavedStringLight.parse(light)
      if (lightHosts(light).some((host) => !asset.nodes[host as AnyNodeId]))
        throw new Error('灯串缺少挂接物件，请连同支撑物一起保存。')
    }
    for (const child of children(n)) queue.push({ id: child, parent: id, depth: depth + 1 })
  }
  if (visited.size !== Object.keys(asset.nodes).length) throw new Error('存在未归属到建筑的物件。')
}

export const assemblyPayload = z.object({
  name: z.string().trim().min(1).max(80),
  graph: apiGraphSchema,
})
