import {
  type AnyNode,
  collectRoofSurfaces,
  intersectsPassage,
  levelBaseElevationAt,
  levelPassages,
  levelRoofSurfaces,
  spatialGridManager,
} from '@pascal-app/core'
import { Euler, Quaternion, Vector3 } from 'three'
import { eaveRoof, otherEaveLights } from './eave-clearance'
import { layoutLevel } from './layout-level'
import { isStringLight, type LightSettings, type Vec3 } from './schema'
import { followsPartitions } from './wall-gaps'

export function hasDrops(value: Pick<LightSettings, 'fixture'>) {
  return value.fixture === 'curtain' || value.fixture === 'icicle'
}

// Keep the query inputs out of saved lights. Door and floor edits invalidate
// the layout even if neither end of the top wire moved.
export function layoutDependencies(value: LightSettings, nodes: Readonly<Record<string, unknown>>) {
  if (!isStringLight(value) || !value.parentId) return []
  const level = value.parentId
  const scene = nodes as Record<string, AnyNode>
  const drops = hasDrops(value)
  const partitions = followsPartitions(value)
  const hosts = new Set(value.fixture === 'clip' ? value.anchors.map((a) => a.nodeId) : [])
  const roof = eaveRoof(value, scene)
  if (value.quickMount === 'wall')
    for (const entry of levelRoofSurfaces(level, scene)) {
      hosts.add(entry.roof.id)
      hosts.add(entry.segment.id)
      if (entry.roof.parentId) hosts.add(entry.roof.parentId)
    }
  if (roof) {
    hosts.add(roof.id)
    const surfaces = collectRoofSurfaces(roof, scene)
    if (value.quickMount === 'eave')
      for (const { light } of otherEaveLights(scene, surfaces, new Set(value.surfaceTargets)))
        hosts.add(light.id)
    for (const entry of surfaces) {
      hosts.add(entry.roof.id)
      hosts.add(entry.segment.id)
      if (entry.roof.parentId) hosts.add(entry.roof.parentId)
    }
  }
  if (!drops && !partitions) return [...hosts].flatMap((id) => (scene[id] ? [scene[id]!] : []))
  return Object.values(scene).filter(
    (n) =>
      hosts.has(n.id) ||
      (!!(value.frameSeat || value.boundary?.taut || value.quickMount === 'path') &&
        n.type === 'block' &&
        n.parentId === level) ||
      n.id === level ||
      ((n.type === 'door' || (partitions && n.type === 'window')) &&
        n.parentId &&
        scene[n.parentId]?.parentId === level) ||
      ((n.type === 'wall' ||
        ((drops || value.frameSeat || value.boundary?.taut || value.quickMount === 'path') &&
          n.type === 'slab')) &&
        n.parentId === level) ||
      (drops && (n.type === 'level' || n.type === 'site' || n.type === 'building')),
  )
}

export function dropQuery(value: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  const level = layoutLevel(value, nodes)
  const doors = level && value.skipDoorways !== false ? levelPassages(nodes, level) : []
  const rotation = new Euler(...value.rotation)
  const translation = new Vector3(...value.position)
  const down = new Vector3(0, -1, 0).applyQuaternion(
    new Quaternion().setFromEuler(rotation).invert(),
  )
  const clear = Math.max(value.floorGap ?? 0.08, value.bulbSize / 2 + 0.005)
  return {
    down,
    height(mount: Vec3, requested: number, tangent: Vec3) {
      const top = new Vector3(...mount).applyEuler(rotation).add(translation).toArray()
      let floor = 0
      if (level) {
        const support = spatialGridManager.getPointedSupportSurface(level, top, [0, -1, 0])
        floor = support.slabId
          ? support.elevation
          : levelBaseElevationAt(nodes, level, top[0], top[2])
      }
      const height = Math.min(requested, top[1] - floor - clear)
      if (height <= 0.01) return 0
      if (doors.length) {
        const direction = new Vector3(...tangent).applyEuler(rotation)
        for (const door of doors) {
          const along = Math.abs(door.along[0] * direction.x + door.along[2] * direction.z)
          if (along < 0.7 * Math.hypot(direction.x, direction.z)) continue
          if (intersectsPassage(door, top, top[1] - height, 1.8, Math.max(0.08, value.bulbSize)))
            return null
        }
      }
      return height
    },
  }
}

export const hems = {
  even: [1],
  icicle: [0.64, 1, 0.42, 0.8, 0.55, 0.92],
  wave: [0.58, 0.65, 0.8, 0.94, 1, 0.94, 0.8, 0.65],
  alternating: [1, 0.56],
}
export function dropFactor(style: keyof typeof hems, index: number) {
  const rhythm = hems[style]
  return rhythm[index % rhythm.length]!
}
