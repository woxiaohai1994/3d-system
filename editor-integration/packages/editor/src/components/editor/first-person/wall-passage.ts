import type { AnyNodeId, Space } from '@pascal-app/core'
import { Box3, Matrix4, type Mesh, Raycaster, Vector3 } from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { landing, passageAt } from '../../../lib/room-navigation'
import { querySceneSurface } from '../../../lib/scene-surface-query'

export function wallPassage(
  rooms: Space[],
  collider: Mesh | Mesh[],
  center: Vector3,
  yaw: number,
  centerHeight: number,
  height: number,
) {
  if (!rooms.length) return
  const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const meshes = Array.isArray(collider) ? collider : [collider]
  const probe = new Raycaster(center, forward, 0, 0.43)
  if (!probe.intersectObjects(meshes, false).length) return
  const hit = querySceneSurface(probe.ray, { far: probe.far })
  if (!hit) return
  const pass = passageAt(rooms, center, { id: hit.targetId, point: new Vector3(...hit.point) })
  if (pass?.kind !== 'wall' || pass.normal.dot(forward) < 0.55) return
  // The editor camera can fit places a walker cannot. Check support on
  // the same floor and leave room for the whole standing body at the destination.
  const identity = new Matrix4()
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, centerHeight + 0.28)
  const end = landing(rooms, pass, center, false, (point) => {
    down.ray.origin.copy(point)
    const floor = down.intersectObjects(meshes, false)[0]
    if (
      !floor ||
      Math.abs(floor.distance - centerHeight) > 0.28 ||
      (floor.face?.normal.y ?? 0) < 0.7
    )
      return false
    const bounds = new Box3(
      floor.point.clone().add(new Vector3(-0.27, 0.04, -0.27)),
      floor.point.clone().add(new Vector3(0.27, height, 0.27)),
    )
    if (
      meshes.some((mesh) =>
        (mesh.geometry.boundsTree as MeshBVH | undefined)?.intersectsBox(bounds, identity),
      )
    )
      return false
    point.y = floor.point.y + centerHeight
    return true
  })
  if (!end) return
  return { id: pass.wallId as AnyNodeId, type: 'wall' as const, entering: !!pass.to, end }
}
