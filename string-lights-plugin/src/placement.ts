import { isLevelAtSiteDatum, pointInPolygon, useScene } from '@pascal-app/core'
import {
  createSceneSurfaceProximityQuery,
  createSceneSurfaceQuery,
  groundHeightAt,
  pickSurfaceNearPointer,
  resolveTerrainGroundHit,
  siteTerrainField,
} from '@pascal-app/editor/surfaces'
import type { ModelSurfaceHit } from '@pascal-app/viewer'
import {
  type Camera,
  Line3,
  type Matrix4,
  Plane,
  type Ray,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import type { Vec3 } from './schema'
import { lightSurfaceScope } from './surface-scope'
export const isGlassHit = (hit?: ModelSurfaceHit | null) => hit?.object?.userData.slotId === 'glass'

export function lightPointerSurface<T>(
  pointer: Vector2,
  camera: Camera,
  viewport: { width: number; height: number },
  cast: (ray: Ray) => T | null,
) {
  return pickSurfaceNearPointer(
    pointer,
    camera,
    viewport,
    cast,
    (center, nearby) => isGlassHit(center) && nearby.object?.userData.slotId === 'frame',
  )
}

// Search only the physical frame of the clicked pane, then confirm its
// visible face with an unrestricted scene ray. A rear wall is never a fallback.
export function nearestVisibleFrame(
  glass: ModelSurfaceHit,
  levelId: string,
  thickness: number,
  depth: number,
  reach: number,
  camera?: Camera,
) {
  const scope = lightSurfaceScope({ surfaceTargets: [] }, levelId)
  const nearby = createSceneSurfaceProximityQuery({
    ...scope,
    targetIds: [glass.targetId],
    accept: (o) => o.userData.slotId === 'frame',
  })
  const origin = new Vector3(...glass.point),
    normal = new Vector3(...glass.normal)
  const probe = origin.clone().addScaledVector(normal, depth + 0.02)
  const edge = nearby(new Line3(probe, probe), reach)
  if (!edge || edge.targetId !== glass.targetId) return null
  const search = createSceneSurfaceQuery(scope)
  const point = new Vector3(...edge.point)
  const inward = point.clone().sub(origin).projectOnPlane(normal).normalize()
  const caster = new Raycaster()
  for (const ratio of [0.42, 0.2, 0.07]) {
    const target = point.clone().addScaledVector(inward, thickness * ratio)
    if (camera) {
      const ndc = target.clone().project(camera)
      if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue
      caster.setFromCamera(new Vector2(ndc.x, ndc.y), camera)
    } else {
      caster.ray.set(target.clone().addScaledVector(normal, depth + 0.1), normal.clone().negate())
    }
    const hit = search(caster.ray)
    if (
      hit?.targetId === glass.targetId &&
      hit.object.userData.slotId === 'frame' &&
      new Vector3(...hit.point).distanceTo(target) < Math.max(0.02, thickness)
    )
      return hit
  }
  return null
}

export function lightHeightPlanePoint(ray: Ray, frame: Matrix4, height: number) {
  const localRay = ray.clone().applyMatrix4(frame.clone().invert())
  const point = localRay.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3())
  return point?.applyMatrix4(frame) ?? null
}

export function lightVerticalDragPoint(
  anchor: Vector3,
  startRay: Ray,
  ray: Ray,
  viewDirection: Vector3,
  fallbackDelta: number,
) {
  const normal = viewDirection.clone().setY(0)
  if (normal.lengthSq() > 0.01) {
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal.normalize(), anchor)
    const start = startRay.intersectPlane(plane, new Vector3())
    const end = ray.intersectPlane(plane, new Vector3())
    if (start && end) return anchor.clone().setY(anchor.y + end.y - start.y)
  }
  return anchor.clone().setY(anchor.y + fallbackDelta)
}

// Drawing and editing stakes must agree about terrain, site limits and floors.
export function stakeGroundPoint(levelId: string | null, ray: Ray | null, plan?: Vec3) {
  const { nodes, rootNodeIds } = useScene.getState()
  if (!levelId || !isLevelAtSiteDatum(nodes, levelId)) return null
  const site = nodes[rootNodeIds[0]!]
  if (site?.type !== 'site') return null
  const terrain =
    plan || !ray ? null : resolveTerrainGroundHit(ray.origin.toArray(), ray.direction.toArray(), 0)
  const point = plan
    ? new Vector3(plan[0], groundHeightAt(plan[0], plan[2], 0) ?? 0, plan[2])
    : terrain
      ? new Vector3(terrain.x, terrain.y, terrain.z)
      : siteTerrainField() || !ray
        ? null
        : ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3())
  if (!point || !pointInPolygon(point.x, point.z, site.polygon.points)) return null
  point.y += 0.014
  return point
}
