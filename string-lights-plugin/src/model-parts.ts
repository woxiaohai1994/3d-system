import { sceneRegistry } from '@pascal-app/core'
import { Box3, Matrix4, type Mesh, type Object3D, Vector3 } from 'three'
import { hasDrops } from './drop-path'
import { parseLightSettings, type LightSettings, type Vec3 } from './schema'
import { clearPathSettings } from './drafting'

export type PartKind = 'window' | 'door' | 'rail' | 'eave'
export type ModelPart = { key: string; label: string; kind: PartKind; object: Object3D }

export function namedPart(name: string): PartKind | undefined {
  const key = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_.\-\d]+/g, ' ')
    .toLowerCase()
  if (/handle|hinge|knob|shutter|curtain|锁|把手|合页|窗帘|百叶|窗台/.test(key)) return
  if (/窗框|窗户|落地窗|外窗|^窗|\b(window|windows|windowframe)\b/.test(key)) return 'window'
  if (/门框|入户门|房门|^门|\b(door|doorframe|doorway)\b/.test(key)) return 'door'
  if (/横杆|围栏|栏杆|栅栏|扶手|\b(rail|railing|fence|handrail)\b/.test(key)) return 'rail'
  if (/檐口|屋檐|雨槽|檐沟|\b(eave|eaves|gutter|fascia)\b/.test(key)) return 'eave'
}

export function modelParts(root: Object3D) {
  const parts: ModelPart[] = []
  function visit(obj: Object3D, path: string) {
    if (!obj.visible) return
    const label = (obj.name || '').trim().slice(0, 100)
    const kind = namedPart(label)
    if (kind && !obj.userData.isHelper && !('isInstancedMesh' in obj)) {
      const box = localBox(obj)
      if (!box.isEmpty() && box.getSize(new Vector3()).length() > 0.001) {
        parts.push({ kind, object: obj, key: path.slice(0, 200), label })
        return
      }
    }
    obj.children.forEach((child, i) => visit(child, path + '.' + i))
  }
  root.updateWorldMatrix(true, true)
  root.children.forEach((child, i) => visit(child, String(i)))
  return parts
}

function localBox(root: Object3D) {
  const box = new Box3(),
    inverse = root.matrixWorld.clone().invert()
  root.traverseVisible((child) => {
    const mesh = child as Mesh
    if (
      !mesh.isMesh ||
      !mesh.geometry ||
      mesh.userData.isHelper ||
      mesh.userData.isCollider ||
      mesh.userData.isPickProxy
    )
      return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    if (mesh.geometry.boundingBox)
      box.union(
        mesh.geometry.boundingBox
          .clone()
          .applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)),
      )
  })
  return box
}

export function partAt(parts: ModelPart[], hit?: Object3D | null) {
  for (let o = hit; o; o = o.parent) {
    const match = parts.find((p) => p.object === o)
    if (match) return match
  }
}

export function anchoredPath(id: string, levelId: string, world: Vector3[], normal: Vector3) {
  const host = sceneRegistry.nodes.get(id),
    parent = sceneRegistry.nodes.get(levelId)
  if (!host || !parent) throw Error('请等待模型加载完成。')
  parent.updateWorldMatrix(true, false)
  const inv = parent.matrixWorld.clone().invert()
  const points = world.map((p) => p.clone().applyMatrix4(inv).toArray() as Vec3)
  const anchors = points.map((point, index) => ({
    nodeId: id,
    index,
    localPosition: host.worldToLocal(world[index]!.clone()).toArray() as Vec3,
    referencePosition: point,
    normal: normal.clone().transformDirection(inv).toArray() as Vec3,
  }))
  return { points, anchors, surfaceTargets: [id] }
}

// Measure in the named object's axes, then transform its corners through the complete import hierarchy.
export function partCorners(part: ModelPart, flip: boolean, distance: number, topOnly = false) {
  const root = part.object
  root.updateWorldMatrix(true, true)
  const box = localBox(root)
  const center = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3())
  const axes = [0, 1, 2].map((i) => {
    const v = new Vector3().setFromMatrixColumn(root.matrixWorld, i)
    return { v: v.clone().normalize(), i, len: v.length() * size.getComponent(i) }
  })
  const [up, ...horizontal] = axes.sort((a, b) => Math.abs(b.v.y) - Math.abs(a.v.y))
  const [width, depth] = horizontal.sort((a, b) => b.len - a.len)
  if (!up || !width || !depth || width.len < 0.04) throw Error('部件过小，请在实物表面画线。')
  if (up.v.y < 0) up.v.negate()
  const normal = depth.v.clone().multiplyScalar(flip ? -1 : 1)
  center.applyMatrix4(root.matrixWorld).addScaledVector(normal, depth.len / 2 + distance)
  const w = width.len / 2,
    h = up.len / 2
  const point = (x: number, y: number) =>
    center.clone().addScaledVector(width.v, x).addScaledVector(up.v, y)
  const frame = part.kind === 'window' || part.kind === 'door'
  if (frame && h < 0.02) throw Error('部件高度不足，请改用表面画线。')
  const edge = frame ? h : part.kind === 'rail' ? h : -h
  const world = [point(-w, edge), point(w, edge)]
  if (frame && !topOnly) {
    world.unshift(point(-w, -h))
    world.push(point(w, -h))
  }
  return { world, normal, closed: part.kind === 'window' && !topOnly }
}
export function partPath(
  id: string,
  levelId: string,
  part: ModelPart,
  flip: boolean,
  product: LightSettings,
) {
  const { world, normal, closed } = partCorners(part, flip, product.cableRadius, hasDrops(product))
  return parseLightSettings({
    ...clearPathSettings(product),
    mode: 'path',
    curve: 'straight',
    cableVisible: true,
    closed,
    modelPart: { key: part.key, label: part.label },
    ...anchoredPath(id, levelId, world, normal),
  })
}
