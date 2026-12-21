import { sceneRegistry } from '@pascal-app/core'
import { createSceneSurfaceQuery, sceneSurfaceBounds } from '@pascal-app/editor/surfaces'
import { Matrix3, Matrix4, Ray, Vector3 } from 'three'
import type { Boundary } from './boundary-layout'
import type { Vec3 } from './schema'

// The catalogue provides the section and a search band, not fixed endpoints.
// Probe in host space so the same guide fits a scaled or rotated pavilion.
export function pavilionSection(asset: string) {
  if (asset === 'season-modern-cabana') return { sides: 4, band: 0.96 }
  if (asset === 'oak-WG03') return { sides: 8, band: 0.523 }
}

export function pavilionEdge(
  id: string,
  levelId: string,
  asset: string,
  config: Boundary,
  hitNormal?: Vec3,
) {
  const section = pavilionSection(asset)
  const host = sceneRegistry.nodes.get(id),
    level = sceneRegistry.nodes.get(levelId)
  if (!section || !host || !level) throw new Error('请等凉亭模型载入后再选横梁。')
  host.updateWorldMatrix(true, true)
  level.updateWorldMatrix(true, false)
  const localFromWorld = host.matrixWorld.clone().invert()
  const scope = { targetIds: [id], levelId }
  const box = sceneSurfaceBounds(scope, localFromWorld)
  if (!box) throw new Error('没有可用的梁面。')
  const { sides, band } = section,
    size = box.getSize(new Vector3()),
    center = box.getCenter(new Vector3())
  center.y = box.min.y + size.y * band
  const cast = createSceneSurfaceQuery(scope)
  const step = (Math.PI * 2) / sides
  const localToLevel = new Matrix4().copy(level.matrixWorld).invert().multiply(host.matrixWorld)
  const beams = Array.from({ length: sides }, (_, i) => {
    const dir = new Vector3(Math.sin(step * i), 0, Math.cos(step * i))
    const origin = center.clone().addScaledVector(dir, size.length()).applyMatrix4(host.matrixWorld)
    const inward = center.clone().applyMatrix4(host.matrixWorld).sub(origin)
    const far = inward.length()
    const hit = cast(new Ray(origin, inward.normalize()), far)
    if (!hit) throw new Error('未找到连续横梁，请改用挂点。')
    const point = new Vector3(...hit.point).applyMatrix4(localFromWorld)
    const separation = point.dot(dir) - center.dot(dir)
    const normal = new Vector3(...hit.normal)
    if (separation < 0.3 * Math.min(size.x, size.z) || Math.abs(normal.y) > 0.4)
      throw new Error('梁面不连续，请改用挂点。')
    const localGap = normal
      .clone()
      .multiplyScalar(config.distance)
      .applyMatrix3(new Matrix3().setFromMatrix4(localFromWorld))
    return { dir, normal, distance: separation + Math.abs(localGap.dot(dir)) }
  })
  let start = config.edge % sides
  if (hitNormal) {
    const world = new Vector3(...hitNormal)
    if (Math.abs(world.y) < 0.65)
      start = beams.reduce(
        (best, b, i) => (b.normal.dot(world) > beams[best]!.normal.dot(world) ? i : best),
        0,
      )
  }
  const total = config.range === 'loop' ? sides : Math.min(config.spans ?? 1, sides)
  const closed = total === sides
  const anchors = Array.from({ length: closed ? total : total + 1 }, (_, index) => {
    // Retain the selected first beam when changing winding direction.
    const edge = (start + (config.reverse ? 1 - index : index) + sides) % sides
    const a = beams[(edge + sides - 1) % sides]!,
      b = beams[edge]!
    const det = a.dir.x * b.dir.z - a.dir.z * b.dir.x
    const position = center
      .clone()
      .add(
        new Vector3(
          (a.distance * b.dir.z - a.dir.z * b.distance) / det,
          0,
          (a.dir.x * b.distance - a.distance * b.dir.x) / det,
        ),
      )
    const offset = Math.min(total - 1, index)
    const normal = beams[
      (start + (config.reverse ? -offset : offset) + sides) % sides
    ]!.normal.clone()
      .transformDirection(level.matrixWorld.clone().invert())
      .toArray()
    return {
      index,
      nodeId: id,
      localPosition: position.toArray(),
      referencePosition: position.applyMatrix4(localToLevel).toArray(),
      normal,
    }
  })
  return {
    closed,
    points: anchors.map((a) => a.referencePosition),
    anchors,
    boundary: {
      ...config,
      edge: start,
      spans: total,
      range: closed ? ('loop' as const) : ('edge' as const),
    },
    surfaceTargets: [id],
  }
}
