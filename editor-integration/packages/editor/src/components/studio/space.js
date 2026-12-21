import { sceneRegistry, surfaceHeightAt, terrainFieldOf, useScene } from '@pascal-app/core'
import {
  createSurfaceQuery,
  setSurfaceRaycastLayers,
  temporarilyHideInstances,
} from '@pascal-app/viewer'
import { Box3, Raycaster, Vector3 } from 'three'
import { getHoveredRoofSegmentOutlineProxy } from '../../lib/roof-hover-outline-proxy'
import { sceneSurfaceTargets } from '../../lib/scene-surface-query'
import {
  buildFirstPersonColliderWorldFromRegistry,
  floorBelow,
} from '../editor/first-person/build-collider-world'

export function stageSpace(site, center, invalidateShadow) {
  const field = terrainFieldOf(site)
  const colliders = buildFirstPersonColliderWorldFromRegistry()
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 1.8)
  const cx = center.x,
    cz = center.z
  const inside = (x, z) =>
    Number.isFinite(x + z) && Math.abs(x - cx) < 1000 && Math.abs(z - cz) < 1000
  const cache = new Map()
  const probe = new Raycaster(new Vector3(), new Vector3(), 0, 0.21)
  const horizontal = [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 0, 1),
    new Vector3(0, 0, -1),
  ]
  const surfaces = colliders?.meshes ?? []
  function nearby(x, z, margin) {
    return surfaces.filter((m) => {
      const b = m.geometry.boundingBox
      return (
        b &&
        b.min.x <= x + margin &&
        b.max.x >= x - margin &&
        b.min.z <= z + margin &&
        b.max.z >= z - margin
      )
    })
  }
  function floor(x, z) {
    const key = Math.round(x * 100) * 1000000 + Math.round(z * 100)
    if (cache.has(key)) return cache.get(key)
    const ground = field ? surfaceHeightAt(field, x, z) : 0
    down.ray.origin.set(x, ground + 1.75, z)
    const y = floorBelow(down, down.ray.origin, nearby(x, z, 0)) ?? ground
    const result = { y: y - ground > 0.58 ? ground : y, blocked: y - ground > 0.58 }
    if (cache.size > 60000) cache.clear()
    cache.set(key, result)
    return result
  }
  function canWalk(x, z) {
    if (!inside(x, z)) return false
    const point = floor(x, z)
    if (point.blocked) return false
    if (point.clear !== undefined) return point.clear
    const obstacles = nearby(x, z, 0.21).filter(
      (o) =>
        o.geometry.boundingBox.max.y > point.y + 0.35 &&
        o.geometry.boundingBox.min.y < point.y + 1.68,
    )
    probe.ray.origin.set(x, point.y + 0.75, z)
    point.clear =
      !obstacles.length ||
      !horizontal.some((dir) => {
        probe.ray.direction.copy(dir)
        return probe.intersectObjects(obstacles, false).length > 0
      })
    return point.clear
  }
  const subjectLabels = {
    wall: '墙面',
    slab: '地板',
    door: '门',
    window: '窗户',
    stair: '楼梯',
    roof: '屋顶',
    fence: '围栏',
    ceiling: '天花板',
    column: '立柱',
    'trees:tree': '树木',
    'trees:flower': '花卉',
    'trees:grass': '草丛',
  }
  const layoutBoxes = [],
    covers = []
  const nodes = useScene.getState().nodes
  for (const { id, object } of sceneSurfaceTargets()) {
    const type = nodes[id].type
    if (!object.visible || type === 'scene-camera') continue
    const box = new Box3().setFromObject(object)
    if (box.isEmpty()) continue
    if (['wall', 'item', 'procedural-item', 'stair', 'fence', 'slab', 'roof'].includes(type))
      layoutBoxes.push({ box, type })
    if (type !== 'slab' && type !== 'stair') covers.push({ id, box })
  }
  const query = createSurfaceQuery()
  const sight = new Raycaster()
  const occluded = new Set()
  function clearSight(cam, focus, subject, preview) {
    if (preview) occluded.clear()
    if (!focus) return () => {}
    sight.ray.origin.copy(cam.position)
    sight.ray.direction.subVectors(focus, cam.position)
    const far = Math.min(subject ? Infinity : 0.42, sight.ray.direction.length() - 0.12)
    sight.ray.direction.normalize()
    const aimedId = subject?.startsWith('#[') ? JSON.parse(subject.slice(1))[0] : null
    const candidates = []
    for (const { id, box } of covers) {
      const object = sceneRegistry.nodes.get(id)
      if (
        !object?.visible ||
        id === aimedId ||
        box.distanceToPoint(cam.position) > far ||
        !sight.ray.intersectsBox(box)
      )
        continue
      candidates.push({ id, object })
    }
    const hidden = new Set()
    if (candidates.length)
      query(sight.ray, candidates, {
        far,
        batch: true,
        onSurface: ({ targetId }) => {
          const object = sceneRegistry.nodes.get(targetId)
          if (object && targetId !== aimedId) hidden.add(object)
        },
      })
    if (hidden.size) invalidateShadow?.()
    const restoreInstances = hidden.size ? temporarilyHideInstances(hidden) : null
    for (const o of hidden) {
      o.visible = false
      if (preview) occluded.add(o)
    }
    return () => {
      restoreInstances?.()
      for (const o of hidden) o.visible = true
      if (hidden.size) invalidateShadow?.()
    }
  }
  function pick(ray) {
    // Re-read the registered roots: lazy assets may mount after opening the set.
    const targets = sceneSurfaceTargets().filter(({ id }) => nodes[id]?.type !== 'scene-camera')
    setSurfaceRaycastLayers(ray.layers)
    let area = null
    const surface = query(ray.ray, targets, {
      pointer: {
        caster: ray,
        onHit(hit) {
          if (!area || hit.distance < area.distance) area = hit
        },
      },
      batch: true,
      near: ray.near,
      far: ray.far,
      exclude: occluded,
    })
    const hit = area && (!surface || area.distance < surface.distance) ? area : surface
    if (!hit) return null
    const id = hit.targetId
    return {
      id,
      key: '#' + JSON.stringify([id, hit.localPoint, hit.point]),
      object: getHoveredRoofSegmentOutlineProxy(id) ?? sceneRegistry.nodes.get(id),
      distance: hit.distance,
    }
  }
  function resolve(key) {
    const [id, local, position] = JSON.parse(key.slice(1))
    const obj = sceneRegistry.nodes.get(id)
    return obj ? obj.localToWorld(new Vector3(...local)) : new Vector3(...position)
  }
  function layout(c, w, h, pt, scale) {
    c.fillStyle = '#223831'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#60796c'
    const grid = scale * Math.max(1, Math.ceil(6 / scale))
    for (let x = (w / 2) % grid; x < w; x += grid)
      for (let y = (h / 2) % grid; y < h; y += grid) c.fillRect(x, y, 1, 1)
    for (const { box, type } of layoutBoxes) {
      const a = pt(box.min),
        b = pt(box.max)
      c.fillStyle =
        type === 'wall' ? '#a89980' : type === 'roof' || type === 'slab' ? '#c1b69825' : '#7082799a'
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
    }
  }
  return {
    cx,
    cz,
    inside,
    height: (x, z) => floor(x, z).y,
    canWalk,
    clearSight,
    pick,
    resolve,
    layout,
    name(key) {
      const node = nodes[JSON.parse(key.slice(1))[0]]
      return (
        node?.name?.trim() || node?.asset?.name?.trim() || subjectLabels[node?.type] || '场景物品'
      )
    },
    dispose: () => colliders?.dispose(),
  }
}
