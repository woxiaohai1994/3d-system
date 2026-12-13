import {
  type AnyNode,
  type AnyNodeId,
  computeStairSegmentTransforms,
  createStairFlightFromStair,
  getFloorStackedPosition,
  getLevelElevations,
  pointInPolygon,
  type StairSegmentNode,
} from '@pascal-app/core'
import { Vector3 } from 'three'
import type { MotionBody } from './motion-clearance'

const tolerance = 1e-5

export function createMotionStairs(levelId: string, nodes: Record<string, AnyNode>) {
  const elevations = getLevelElevations(nodes as Record<AnyNodeId, AnyNode>)
  const startLevel = elevations.get(levelId)
  const relativeElevation = (id: string | null) => {
    const level = id ? elevations.get(id) : undefined
    if (!level || level.buildingId !== startLevel?.buildingId) return null
    return level.baseY - (startLevel?.baseY ?? 0)
  }
  const flights = Object.values(nodes).flatMap((stair) => {
    if (stair.type !== 'stair' || stair.stairType !== 'straight') return []
    const offset = relativeElevation(stair.parentId)
    if (offset === null) return []
    const base = getFloorStackedPosition({
      node: stair,
      nodes,
      position: stair.position,
      rotation: stair.rotation,
    })
    const children = stair.children
      .map((id) => nodes[id])
      .filter((child): child is StairSegmentNode => child?.type === 'stair-segment')
    const segments = children.length ? children : [createStairFlightFromStair(stair, nodes)]
    return computeStairSegmentTransforms(segments).flatMap((transform, i) => {
      const segment = segments[i]!
      if (!(segment.width > 0 && segment.length > 0)) return []
      const [x, y, z] = transform.position
      const cos = Math.cos(stair.rotation),
        sin = Math.sin(stair.rotation)
      const yaw = stair.rotation + transform.rotation
      const count =
        segment.segmentType === 'landing' ? 0 : Math.max(1, Math.round(segment.stepCount))
      return [
        {
          id: stair.id,
          y: offset + base[1] + y,
          x: base[0] + x * cos + z * sin,
          z: base[2] - x * sin + z * cos,
          across: new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
          along: new Vector3(Math.sin(yaw), 0, Math.cos(yaw)),
          segment,
          count,
          riser: count ? segment.height / count : 0,
          depth: count ? segment.length / count : segment.length,
        },
      ]
    })
  })
  const upperSlabs = Object.values(nodes).flatMap((slab) => {
    if (slab.type !== 'slab') return []
    const relative = relativeElevation(slab.parentId)
    if (relative === null) return []
    return [{ slab, elevation: relative + slab.elevation }]
  })
  const extentAlong = (body: MotionBody | null, direction: Vector3) => {
    if (!body) return 0
    const local = direction.clone().applyQuaternion(body.rotation.clone().invert())
    return (
      Math.abs(local.x) * body.half.x +
      Math.abs(local.y) * body.half.y +
      Math.abs(local.z) * body.half.z
    )
  }
  return {
    hasStairs: flights.length > 0,
    floorAt(x: number, z: number, current: number, step: number, floor: number) {
      for (const { slab, elevation } of upperSlabs) {
        if (
          elevation <= floor ||
          elevation > current + step + tolerance ||
          elevation < current - step - tolerance
        )
          continue
        if (
          pointInPolygon(x, z, slab.polygon) &&
          !slab.holes.some((hole) => pointInPolygon(x, z, hole))
        )
          floor = elevation
      }
      return floor
    },
    treadAt(position: readonly number[], body: MotionBody | null, current: number, floor: number) {
      let tread: { id: string; y: number; tooNarrow: boolean } | null = null
      for (const flight of flights) {
        const { id, segment, across, along, y, count, depth, riser } = flight
        const center = body?.center ?? new Vector3().fromArray(position)
        const delta = new Vector3(center.x - flight.x, 0, center.z - flight.z)
        const side = Math.abs(across.dot(delta))
        const lateral = extentAlong(body, across)
        const alongCenter = along.dot(delta)
        const longitudinal = extentAlong(body, along)
        if (
          side - lateral > segment.width / 2 + tolerance ||
          alongCenter + longitudinal <= tolerance ||
          alongCenter - longitudinal >= segment.length - tolerance
        )
          continue
        // A raised, unfilled flight leaves space beneath it. Test only its
        // first reachable surface from below, or the body occupying its thickness.
        const top =
          y +
          (count
            ? Math.max(
                1,
                Math.min(count, Math.ceil((alongCenter + longitudinal - tolerance) / depth)),
              ) * riser
            : 0)
        if (top < floor - tolerance) continue
        if (
          !segment.fillToFloor &&
          y > current + tolerance &&
          body &&
          body.center.y + extentAlong(body, new Vector3(0, 1, 0)) < top - segment.thickness
        )
          continue
        // At an attached landing seam the body can straddle both surfaces.
        // Apply flight width on treads. The turn itself is constrained by the
        // modeled handrails and the next flight, if present.
        const tooNarrow =
          count > 0 && top > floor + tolerance && side + lateral > segment.width / 2 + tolerance
        if (
          tread &&
          (top < tread.y - tolerance || (Math.abs(top - tread.y) <= tolerance && !tread.tooNarrow))
        )
          continue
        tread = { id, y: top, tooNarrow }
      }
      return tread
    },
  }
}
