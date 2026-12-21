import { type Object3D, Vector3 } from 'three'
import type { LightSettings, Vec3 } from './schema'
import { captureLightAnchor, liveAttachmentNodes, resolveLightAnchor } from './attachment'

export function resolveLightPoints(
  node: Pick<LightSettings, 'points' | 'anchors' | 'missingSupports'>,
  object: Object3D,
  lookup: (id: string) => Object3D | undefined,
): Vec3[] {
  object.updateWorldMatrix(true, false)
  const points = node.points.map((p) => [...p] as Vec3)
  const nodes = liveAttachmentNodes()
  // localToWorld/worldToLocal each walk the ancestors. Resolve each world
  // matrix once per sample, including when many bulbs share one support.
  const inverse = object.matrixWorld.clone().invert()
  const updated = new Set<Object3D>()
  const reference = new Vector3()
  const delta = new Vector3()
  for (const anchor of node.anchors) {
    const resolved = resolveLightAnchor(anchor, nodes)
    const host = lookup(resolved.nodeId)
    if (!host || !points[anchor.index]) continue
    if (!updated.has(host)) {
      host.updateWorldMatrix(true, false)
      updated.add(host)
    }
    reference.fromArray(anchor.referencePosition)
    if (object.parent) reference.applyMatrix4(object.parent.matrixWorld)
    delta.fromArray(resolved.point).applyMatrix4(host.matrixWorld).applyMatrix4(inverse)
    delta.sub(reference.applyMatrix4(inverse))
    points[anchor.index] = delta.add(reference.fromArray(node.points[anchor.index]!)).toArray() as Vec3
  }
  return points
}

export function moveLightSupport(
  node: Pick<LightSettings, 'points' | 'anchors' | 'missingSupports'>,
  object: Object3D,
  index: number,
  world: Vector3,
  lookup: (id: string) => Object3D | undefined,
  targetId?: string,
  normal?: Vec3,
): Pick<LightSettings, 'points' | 'anchors' | 'missingSupports'> {
  const points = resolveLightPoints(node, object, lookup)
  points[index] = object.worldToLocal(world.clone()).toArray() as Vec3
  const reference = (p: Vec3): Vec3 => {
    const worldPoint = object.localToWorld(new Vector3(...p))
    return (object.parent ? object.parent.worldToLocal(worldPoint) : worldPoint).toArray() as Vec3
  }
  // Rebase every retained anchor to the visible pose so moving one support cannot snap its neighbours back.
  const anchors = node.anchors
    .filter((a) => a.index !== index && points[a.index])
    .map((a) => {
      const host = lookup(a.nodeId)
      if (!host) return a
      return captureLightAnchor({
        ...a,
        referencePosition: reference(points[a.index]!),
        localPosition: host
          .worldToLocal(object.localToWorld(new Vector3(...points[a.index]!)))
          .toArray() as Vec3,
      })
    })
  const host = targetId ? lookup(targetId) : undefined
  if (targetId && host) {
    host.updateWorldMatrix(true, false)
    anchors.push(
      captureLightAnchor({
        index,
        nodeId: targetId,
        normal,
        referencePosition: reference(points[index]!),
        localPosition: host.worldToLocal(world.clone()).toArray() as Vec3,
      }),
    )
  }
  return {
    points,
    anchors,
    ...(host && node.missingSupports?.length
      ? { missingSupports: node.missingSupports.filter((k) => k !== index) }
      : {}),
  }
}

export function snapshotLightSupports(
  node: Pick<LightSettings, 'points' | 'anchors' | 'missingSupports'>,
  object: Object3D,
  lookup: (id: string) => Object3D | undefined,
): Pick<LightSettings, 'points' | 'anchors' | 'missingSupports'> {
  const points = resolveLightPoints(node, object, lookup)
  const anchors = node.anchors
    .filter((a) => points[a.index])
    .map((a) => {
      const host = lookup(a.nodeId)
      if (!host) return a
      const world = object.localToWorld(new Vector3(...points[a.index]!))
      return captureLightAnchor({
        ...a,
        localPosition: host.worldToLocal(world.clone()).toArray() as Vec3,
        referencePosition: (object.parent
          ? object.parent.worldToLocal(world)
          : world
        ).toArray() as Vec3,
      })
    })
  return { points, anchors }
}
