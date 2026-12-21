import { BuildingNode, ItemNode, LevelNode } from '@pascal-app/core/schema'
import type { Vec3 } from '@xiaohai/pascal-string-lights/schema'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import catalog from '../../public/backlot/oak/catalog.json'
import type { Assembly } from '../assemblies'
import type { ModelRecord } from '../model-assets/contracts'
import { looks, oakLighting, oakPrivate } from '../model-assets/oak-library'
import { sceneFinishes } from './oak-materials'
import { adaptStructure } from './oak-structure'
import { componentAsset } from './replace-component'

const categories: Record<string, string> = {
  'oak-homes': '住宅',
  'oak-holidays': '节日住宅',
  'oak-gardens': '庭院',
  'oak-weddings': '婚礼',
  'oak-sets': '摄影布景',
  'oak-exteriors': '住宅外景',
}
export const oakScenes = catalog
  .filter((row) => categories[row.category])
  .map((row) => ({
    ...row,
    name: row.key === '1955' ? '五十年代复古住宅' : row.name,
    section: categories[row.category]!,
  }))

type Piece = {
  key: string
  name: string
  role: string
  position: Vec3
  rotation: Vec3
  scale: Vec3
  parent?: number
}
export type OakScene = { items: Piece[] }

function pose(item: Piece) {
  return new Matrix4()
    .makeRotationFromEuler(new Euler(...item.rotation))
    .setPosition(...item.position)
}

export function oakAssembly(key: string, scene: OakScene, records: ModelRecord[]): Assembly {
  const entry = oakScenes.find((row) => row.key === key)
  if (!entry) throw Error('找不到组合。')
  const building = BuildingNode.parse({ name: entry.name, metadata: { oakScene: key } })
  const level = LevelNode.parse({ parentId: building.id, level: 0, name: `${entry.name} · 布景` })
  building.children.push(level.id)
  const nodes: Assembly['nodes'] = { [building.id]: building, [level.id]: level }
  const materials: NonNullable<Assembly['materials']> = {}
  const finishes = sceneFinishes(materials)
  const byId = new Map(records.map((r) => [r.id, r]))
  // Removing the glow billboards changes each GLB's bottom centre. Correct the
  // assembly only at import; leave stored scenes and the source catalogue intact.
  const parts = scene.items.map((part) => {
    const kit = oakLighting.get(part.key)
    if (!kit) return part
    const position = new Vector3()
      .fromArray(kit.delta)
      .multiply(new Vector3(...part.scale))
      .applyMatrix4(pose(part))
      .toArray()
    return { ...part, position }
  })
  const items = parts.map((part) => {
    const id = `oak-${looks[part.key]?.key ?? part.key}`
    const record = byId.get(id) ?? oakPrivate.get(id)
    if (record?.status !== 'published')
      throw Error(`组合缺少「${record?.metadata.name ?? '场景组件'}」，请先在模型库恢复该模型。`)
    const asset = componentAsset(record)
    return ItemNode.parse({
      name: record.metadata.name,
      asset,
      position: part.position,
      rotation: part.rotation,
      scale: part.scale,
      metadata: { oakRole: part.role, oakScene: key },
    })
  })
  const inverses = parts.map((p) => pose(p).invert())
  const converted = adaptStructure(
    { ...scene, items: parts },
    items,
    level,
    nodes,
    inverses,
    finishes,
  )
  for (const [i, item] of items.entries()) {
    if (converted.has(i)) continue
    item.slots = finishes.slots(scene.items[i]!.key)
    const parent = scene.items[i]!.parent
    if (parent != null) {
      const host = items[parent]!
      const relative = inverses[parent]!.clone().multiply(pose(parts[i]!))
      item.position = new Vector3().setFromMatrixPosition(relative).toArray()
      const r = new Euler().setFromQuaternion(new Quaternion().setFromRotationMatrix(relative))
      item.rotation = [r.x, r.y, r.z]
      item.parentId = host.id
      host.children.push(item.id)
    } else {
      item.parentId = level.id
      level.children.push(item.id)
    }
    nodes[item.id] = item
  }
  return { nodes, materials, rootNodeIds: [building.id] }
}
