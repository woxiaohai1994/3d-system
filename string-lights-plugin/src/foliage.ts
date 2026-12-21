import { completeSteps, spreadSteps } from './spread'
import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import {
  createSceneSurfaceProximityQuery,
  createSceneSurfaceQuery,
  sceneSurfaceBounds,
} from '@pascal-app/editor/surfaces'
import { layeredSurfaceParts } from '@pascal-app/viewer'
import { Line3, Matrix4, type Mesh, type Object3D, Quaternion, Ray, Sphere, Vector3 } from 'three'
import { seededRandom } from './bulb-colors'
import { cellCount, sampleCell } from './bush-coverage'
import { lampCollisionBounds } from './geometry'
import { type LightSettings, MAX_SUPPORTS, type Vec3 } from './schema'

export type Foliage = 'tree' | 'bush' | 'wreath' | 'vine'
export type Cover = NonNullable<LightSettings['foliage']>
export const isFoliage = (type?: string): type is Foliage =>
  !!type && ['tree', 'bush', 'wreath', 'vine'].includes(type)
export function coverDefaults(kind: Foliage): Cover {
  return {
    bottom: kind === 'tree' ? 0.06 : 0.1,
    top: kind === 'tree' ? 0.92 : 0.9,
    inset: 0.024,
    density: 1,
  }
}

// Match only the leaf submeshes of this host. Even a second tree with the
// same materials must remain a collision obstacle.
export function foliageFilter(id: string, kind: Foliage) {
  const host = sceneRegistry.nodes.get(id)
  const node = useScene.getState().nodes[id as AnyNodeId]
  const leaves = new Set<Object3D>()
  const classify = (object: Object3D) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    const material: Mesh['material'] =
      mesh.userData.pascalItemMaterialCapture?.authoredMaterials ?? mesh.material
    const materials = Array.isArray(material) ? material : [material]
    if (
      materials.every((m) => {
        if (String(node?.type) === 'trees:tree' && 'windNode' in m && m.windNode) return true
        const name = String(m.userData.sourceMaterialName ?? m.name).toLowerCase()
        if (kind === 'wreath' && name === 'matte') return true
        if (/^slot_(冷杉|橄榄|松针|鼠尾草)$/.test(name)) return true
        const key = name + ' ' + mesh.name.toLowerCase()
        return (
          !/bark|trunk|stem|wood|metal|ribbon|ball|树干/.test(key) &&
          /needle|leav|leaf|foliage|松针|枝叶|树叶/.test(key)
        )
      })
    )
      leaves.add(object)
  }
  // Instanced trees expose detached pick meshes through the native provider.
  // Collect identities only within this host, never exempt the entire forest.
  if (String(node?.type) === 'trees:tree')
    sceneSurfaceBounds({
      targetIds: [id],
      accept: (o) => {
        classify(o)
        return false
      },
    })
  else host?.traverseVisible(classify)
  if (host && !leaves.size && node?.type === 'item') {
    for (const part of layeredSurfaceParts(host)) {
      const material = (part as Mesh).material
      const materials = Array.isArray(material) ? material : [material]
      if (
        materials.some((m) =>
          /bark|trunk|stem|树干|树皮/i.test(
            String(m.userData.sourceMaterialName ?? m.name) + ' ' + part.name,
          ),
        )
      )
        continue
      leaves.add(part)
    }
  }
  return (object: Object3D) => leaves.has(object)
}

export function foliageSpace(id: string, levelId: string, kind: Foliage, host: Object3D) {
  host.updateWorldMatrix(true, true)
  const accept = foliageFilter(id, kind)
  const scope = { targetIds: [id], levelId, accept }
  const frame = new Matrix4().compose(
    host.getWorldPosition(new Vector3()),
    host.getWorldQuaternion(new Quaternion()),
    new Vector3(1, 1, 1),
  )
  const inverse = frame.clone().invert()
  const box = sceneSurfaceBounds(scope, inverse)
  if (!box) throw new Error('没有识别到可布灯的枝叶，请改用贝塞尔路径。')
  return { frame, inverse, scope, box, accept }
}

export function traceFoliage(...args: Parameters<typeof foliageSteps>) {
  return completeSteps(foliageSteps(...args))
}

export function* foliageSteps(
  id: string,
  levelId: string,
  kind: Foliage,
  product: LightSettings,
  cover: Cover,
  editing?: string | null,
) {
  const host = sceneRegistry.nodes.get(id),
    parent = sceneRegistry.nodes.get(levelId)
  if (!host || !parent) throw new Error('请等模型载入后再布灯。')
  if (cover.top - cover.bottom < 0.05) throw new Error('请拉开上下边界。')
  parent.updateWorldMatrix(true, false)
  const { frame, scope, box, accept } = foliageSpace(id, levelId, kind, host)
  yield
  const leaves = createSceneSurfaceQuery({ ...scope, batch: true })
  const obstacles = createSceneSurfaceProximityQuery({
    levelId,
    excludeIds: editing ? [editing] : undefined,
    includeMotion: true,
    accept: (o) => !accept(o),
  })
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  const radial = kind === 'tree' || kind === 'bush'
  const primary = size.x > size.z ? 'x' : 'z'
  const normal = primary === 'x' ? 'z' : 'x'
  const along = kind === 'vine' && size.y > size[primary] ? 'y' : primary
  const across = along === 'y' ? primary : 'y'
  const depth = size.length() + 0.01
  const cells = kind === 'bush' ? cover.cells : undefined
  if (cells && !cells.length) throw new Error('请在枝叶上保留一些亮灯区域。')
  const coverage =
    (kind === 'wreath' ? 1 : cover.top - cover.bottom) * (cells ? cells.length / cellCount : 1)
  const area = Math.max(0.001, size[primary] * size.y * coverage)
  const density = cover.density ?? 1
  const typical = Math.min(
    MAX_SUPPORTS / 1.8,
    ((radial ? 8 : 6) * Math.sqrt(area)) / Math.max(0.04, product.spacing),
  )
  const count = Math.min(MAX_SUPPORTS, Math.max(4, Math.round(typical * density)))
  const bounds = lampCollisionBounds(product).getBoundingSphere(new Sphere())
  const radius = bounds.radius + 0.002

  const random = seededRandom(product.seed)
  const local = parent.matrixWorld.clone().invert()
  const points: Vec3[] = []
  const anchors: LightSettings['anchors'] = []
  const ray = new Ray()
  const probe = new Line3()
  // Sample the visible layer of the actual leaf meshes. A hole in a wreath,
  // a bare trunk or a gap in a garland cannot create a lamp.
  const sites = yield* spreadSteps(
    () => {
      const source = center.clone()
      const dir = new Vector3()
      if (radial) {
        const cell = cells?.[Math.floor(random() * cells.length)]
        const { angle, height: t } =
          cell === undefined
            ? { angle: random() * Math.PI * 2, height: random() }
            : sampleCell(cell, random)
        source.y = box.min.y + size.y * (cover.bottom + t * (cover.top - cover.bottom))
        dir.set(Math.cos(angle) * size.x, 0, Math.sin(angle) * size.z).normalize()
      } else {
        const u = kind === 'vine' ? cover.bottom + random() * (cover.top - cover.bottom) : random()
        source[along] = box.min[along] + size[along] * u
        source[across] = box.min[across] + size[across] * random()
        dir[normal] = normal === 'z' ? 1 : -1
      }
      dir.transformDirection(frame)
      ray.origin.copy(source).applyMatrix4(frame).addScaledVector(dir, depth)
      ray.direction.copy(dir).negate()
      const hit = leaves(ray, radial ? depth : depth * 2)
      if (!hit) return
      const contact = new Vector3(...hit.point)
      const inset = Math.min(cover.inset, radial ? depth - hit.distance : size[normal] * 0.45)
      const socket = contact.clone().addScaledVector(dir, -inset * random() ** 2)

      // Include the approach to the leaves. A tiny bulb can otherwise fit
      // entirely inside an ornament without crossing its triangle shell.
      const approach = contact.clone().addScaledVector(dir, Math.max(0.05, bounds.center.y))
      if (obstacles(probe.set(socket, approach), radius)) return
      return { point: socket.clone().applyMatrix4(local).toArray(), socket, dir }
    },
    count,
    Math.max(product.bulbSize * 1.25, 0.012),
    8,
  )
  for (const { point, socket, dir } of sites) {
    const index = points.length
    points.push(point)
    anchors.push({
      index,
      nodeId: id,
      normal: dir.transformDirection(local).toArray(),
      localPosition: host.worldToLocal(socket).toArray(),
      referencePosition: point,
    })
  }
  if (points.length < 2) throw new Error('选区内可见枝叶不足，请扩大范围或换用小灯珠。')
  return {
    points,
    anchors,
    closed: false,
    tangents: [],
    spanKinds: [],
    spanSag: [],
    foliage: { bottom: cover.bottom, top: cover.top, inset: cover.inset, density, cells },
    cableVisible: false,
    curve: 'straight' as const,
    mode: 'path' as const,
    position: [0, 0, 0] as Vec3,
    rotation: [0, 0, 0] as Vec3,
    sag: 0,
  }
}
