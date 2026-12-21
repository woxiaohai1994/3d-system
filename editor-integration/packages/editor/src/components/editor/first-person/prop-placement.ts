import {
  type AnyNodeId,
  createSceneApi,
  getScaledDimensions,
  type ItemNode,
  isLowProfileItemSurface,
  resolveLevelId,
  resolveSurfacePlacement,
  sceneRegistry,
  spatialGridManager,
  useScene,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Euler, type Object3D, Quaternion, Ray, Vector3 } from 'three'
import { createSceneSurfaceQuery } from '../../../lib/scene-surface-query'
import { getGridAlignedDimensions, snapToGrid } from '../../tools/item/placement-math'
import { getFloorStackPreviewPosition } from '../../tools/shared/floor-stack-preview'

function relativeRotation(root: Object3D, parent: Object3D): ItemNode['rotation'] {
  const local = parent
    .getWorldQuaternion(new Quaternion())
    .invert()
    .multiply(root.getWorldQuaternion(new Quaternion()))
  const { x, y, z } = new Euler().setFromQuaternion(local)
  return [x, y, z]
}

// The hand supplies the pointer. Surface choice, stacking height and fit
// stay with the editor. Only the temporary world pose is needed for a take.
export function placementInReach(
  held: { item: ItemNode; root: Object3D },
  center: Vector3,
  forward: Vector3,
  feet: number,
  scale: number,
  aim?: Ray,
) {
  const { item, root } = held
  const { nodes } = useScene.getState()
  const cast = createSceneSurfaceQuery({
    excludeIds: [item.id, ...Object.keys(useViewer.getState().itemLoadFailures)],
  })
  const inReach = (point: Vector3) => {
    const delta = point.clone().sub(center).setY(0)
    return (
      delta.length() <= 1.02 * scale &&
      delta.dot(forward) > 0.24 * scale &&
      point.y >= feet - 0.28 &&
      point.y <= feet + 1.36 * scale
    )
  }
  const pointed = aim && cast(aim, 8)
  const hand = center.clone().addScaledVector(forward, 0.8 * scale)
  hand.y = feet + 1.4 * scale
  const hit =
    pointed && inReach(new Vector3(...pointed.point))
      ? pointed
      : cast(new Ray(hand, new Vector3(0, -1, 0)), 1.4 * scale + 0.28)
  const host = hit && nodes[hit.targetId as AnyNodeId]
  const dimensions = getScaledDimensions(item)
  if (
    hit &&
    host &&
    host.type !== 'slab' &&
    !(host.type === 'item' && isLowProfileItemSurface(host))
  ) {
    const hostObject = sceneRegistry.nodes.get(host.id)
    if (!hostObject) return
    const rotation = relativeRotation(root, hostObject)
    const placement = resolveSurfacePlacement({
      host,
      childKind: 'item',
      childId: item.id,
      childFootprint: { size: dimensions, rotationY: rotation[1], rotation },
      hit: { point: hit.localPoint, normalWorldY: hit.normal[1], meshName: hit.object.name },
      scene: createSceneApi(useScene),
      snapScalar: snapToGrid,
      checkFootprint: true,
    })
    if (!placement) return
    const point = hostObject.localToWorld(new Vector3(...placement.position))
    if (inReach(point))
      return { point, support: host.name || (host.type === 'item' ? host.asset.name : undefined) }
    return
  }

  const levelId = resolveLevelId(host ?? item, nodes)
  const level = sceneRegistry.nodes.get(levelId)
  if (!level) return
  const local = level.worldToLocal(hit ? new Vector3(...hit.point) : hand.setY(feet))
  const position: ItemNode['position'] = [local.x, 0, local.z]
  const rotation = relativeRotation(root, level)
  const valid = spatialGridManager.canPlaceOnFloor(
    levelId,
    position,
    getGridAlignedDimensions(dimensions, item.asset.attachTo),
    rotation,
    [item.id],
    { ...item.asset, dimensions },
  )
  if (!valid.valid) return
  const preview = getFloorStackPreviewPosition({
    node: { ...item, parentId: levelId },
    levelId,
    position,
    rotation,
    maxElevation: local.y,
  })
  const point = level.localToWorld(new Vector3(...preview))
  if (inReach(point)) return { point }
}
