import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import { projectSceneSurfacePoint } from '@pascal-app/editor/surfaces'
import { Vector3 } from 'three'
import { divideSpan } from './light-path'
import { isGlassHit } from './placement'
import { bindPlanLightSupports, snapshotPlanLightSupports } from './plan-light'
import { liveLightContext, resolveLightNode } from './resolved-light'
import type { StringLightNode, Vec3 } from './schema'
import { type SupportBatch, subdivideSupports } from './support-operations'
import { snapshotLightSupports } from './surface-anchors'
import { lightSurfaceScope } from './surface-scope'

export function currentSupportPath(node: StringLightNode): StringLightNode {
  const object = sceneRegistry.nodes.get(node.id)
  if (!object) {
    const nodes = useScene.getState().nodes
    return snapshotPlanLightSupports(node, (id) => nodes[id as AnyNodeId], nodes)
  }
  if (node.blend || node.scatterAttachment || node.mode === 'wrap')
    return resolveLightNode(node, liveLightContext()).node
  return { ...node, ...snapshotLightSupports(node, object, (id) => sceneRegistry.nodes.get(id)) }
}

// New points inherit a common support, never bridge-bind separate objects.
function bindInserted(
  node: StringLightNode,
  patch: ReturnType<typeof divideSpan> | ReturnType<typeof subdivideSupports>['patch'],
  indices: number[],
) {
  const inserted = new Set(indices)
  const hosts = new Map(patch.anchors.map((a) => [a.index, a]))
  for (const index of indices) {
    let left = index - 1,
      right = index + 1
    while (inserted.has(left)) left--
    while (inserted.has(right)) right++
    const a = hosts.get(left),
      b = hosts.get(right % patch.points.length)
    if (a && a.nodeId === b?.nodeId) patch.anchors.push({ ...a, index, attachment: undefined })
  }
  if (patch.anchors.length === hosts.size) return patch
  const nodes = useScene.getState().nodes
  const bound = bindPlanLightSupports({ ...node, ...patch }, (id) => nodes[id as AnyNodeId], nodes)
  return { ...patch, anchors: bound.anchors.sort((a, b) => a.index - b.index) }
}

export function insertLightKnot(node: StringLightNode, index: number) {
  return bindInserted(node, divideSpan(node, index), [index + 1])
}

export function prepareSupportBatch(
  node: StringLightNode,
  options: SupportBatch,
  snapDistance = 0,
) {
  const object = sceneRegistry.nodes.get(node.id)
  const current = currentSupportPath(node)
  const measured = object
    ? current.points.map((p) => object.localToWorld(new Vector3(...p)).toArray() as Vec3)
    : current.points
  const result = subdivideSupports(current, options, measured)
  result.patch = bindInserted(current, result.patch, result.inserted)
  let attached = 0
  if (snapDistance > 0) {
    if (!object) throw new Error('请等待灯串模型加载后再吸附。')
    if (!node.surfaceTargets.length) throw new Error('请先选择交互模型，再吸附新增挂点。')
    for (const index of result.inserted) {
      const world = object.localToWorld(new Vector3(...result.patch.points[index]!))
      const hit = projectSceneSurfacePoint(
        world.toArray(),
        snapDistance,
        lightSurfaceScope(node, node.parentId),
      )
      if (!hit || isGlassHit(hit)) continue
      const point = new Vector3(...hit.point)
      result.patch.points[index] = object.worldToLocal(point.clone()).toArray() as Vec3
      result.patch.anchors = result.patch.anchors.filter((a) => a.index !== index)
      result.patch.anchors.push({
        index,
        nodeId: hit.targetId,
        localPosition: hit.localPoint,
        referencePosition: (object.parent
          ? object.parent.worldToLocal(point)
          : point
        ).toArray() as Vec3,
      })
      attached++
    }
  }
  return { ...result, attached }
}
