import { type AnyNodeId, capturePointAttachment } from '@pascal-app/core'
import { BuildingNode, ItemNode, LevelNode } from '@pascal-app/core/schema'
import { bulbLook } from '@xiaohai/pascal-string-lights/layout'
import { StringLightNode, type Vec3 } from '@xiaohai/pascal-string-lights/schema'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import catalog from '../../public/backlot/oak/catalog.json'
import type { Assembly } from '../assemblies'
import type { ModelRecord } from '../model-assets/contracts'
import { looks, oakPrivate } from '../model-assets/oak-library'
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
type Strand = {
  name: string
  points: Vec3[]
  head: Parameters<typeof bulbLook>[0]
  spacing: number
  color: string
  brightness?: number
  sags: number[]
  channel: string
  host?: number
  hosts?: number[]
}
export type OakScene = { items: Piece[]; lights: Strand[] }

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
  const items = scene.items.map((part) => {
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
  const inverses = scene.items.map((p) => pose(p).invert())
  const converted = adaptStructure(scene, items, level, nodes, inverses, finishes)
  for (const [i, item] of items.entries()) {
    if (converted.has(i)) continue
    item.slots = finishes.slots(scene.items[i]!.key)
    const parent = scene.items[i]!.parent
    if (parent != null) {
      const host = items[parent]!
      const relative = inverses[parent]!.clone().multiply(pose(scene.items[i]!))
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
  for (const s of scene.lights) {
    const anchors = s.points.flatMap((p, index) => {
      const owner = s.hosts?.[index] ?? s.host
      if (owner == null || owner < 0) return []
      const host = converted.get(owner) ?? items[owner]!
      const localPosition = new Vector3(...p).applyMatrix4(inverses[owner]!).toArray()
      return [
        {
          index,
          nodeId: host.id,
          localPosition,
          referencePosition: p,
          attachment: capturePointAttachment(host, localPosition, nodes),
        },
      ]
    })
    const light = StringLightNode.parse({
      ...bulbLook(s.head, s.head === 'c9'),
      name: s.name.replace(/\.\d+$/, ''),
      parentId: level.id,
      points: s.points,
      anchors,
      spacing: s.spacing,
      colors: [s.color],
      brightness: s.brightness ?? 1.6,
      spanSag: s.sags,
      curve: s.sags.some((d) => d > 0) ? 'sag' : 'straight',
      sag: 0,
      ...(s.head === 'silver' ? { bulbSize: 0.006, cableRadius: 0.0008 } : {}),
      metadata: { lighting: { channel: s.channel } },
    })
    nodes[light.id as AnyNodeId] = light as unknown as Assembly['nodes'][AnyNodeId]
    ;(level.children as string[]).push(light.id)
  }
  return { nodes, materials, rootNodeIds: [building.id] }
}
