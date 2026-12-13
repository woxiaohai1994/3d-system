import type { AnyNode } from '@pascal-app/core'
import {
  BuildingNode,
  CeilingNode,
  DoorNode,
  ItemNode,
  LevelNode,
  RoofNode,
  RoofSegmentNode,
  SlabNode,
  WallNode,
  WindowNode,
} from '@pascal-app/core/schema'
import type { Assembly } from '../assemblies'
import type { ModelRecord } from '../model-assets/contracts'
import { componentAsset } from './replace-component'
import plans from './season-sets.json'

export const seasonSets = plans
type Plan = (typeof plans)[number]

export function seasonAssembly(plan: Plan, records: ModelRecord[]): Assembly {
  const root = BuildingNode.parse({ name: plan.name, metadata: { oakScene: plan.key } })
  const nodes: Assembly['nodes'] = { [root.id]: root }
  function add<T extends AnyNode>(parent: { id: string; children: string[] }, node: T): T {
    node.parentId = parent.id as T['parentId']
    parent.children.push(node.id)
    nodes[node.id] = node
    return node
  }
  const level = add(root, LevelNode.parse({ name: plan.name, level: 0 }))
  for (const f of plan.floors) {
    const { x, z, w, d } = f
    const polygon = [
      [x - w / 2, z - d / 2],
      [x + w / 2, z - d / 2],
      [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2],
    ]
    add(
      level,
      SlabNode.parse({
        name: '铺装',
        polygon,
        elevation: 0.012,
        thickness: 0.09,
        slots: { surface: `library:${f.finish}` },
      }),
    )
  }
  for (const w of plan.walls) {
    const wall = add(
      level,
      WallNode.parse({
        name: '墙体',
        start: w.start,
        end: w.end,
        height: w.h,
        thickness: 0.18,
        frontSide: 'exterior',
        backSide: 'interior',
        slots: { exterior: `library:${w.paint}`, interior: 'library:preset-cream' },
      }),
    )
    for (const op of w.holes) {
      const base = {
        wallId: wall.id,
        width: op.w,
        height: op.h,
        position: [op.at, op.y, 0],
        frameDepth: 0.225,
      }
      const garage = op.kind === 'garage'
      if (garage || op.kind === 'door') {
        add(
          wall,
          DoorNode.parse({
            ...base,
            name: garage ? '车库卷门' : '平开门',
            doorType: garage ? 'garage-sectional' : 'hinged',
            doorCategory: garage ? 'garage' : 'interior',
            trackStyle: garage ? 'overhead' : 'none',
            slots: {
              panel: garage ? 'library:flooring-garagedoor' : 'library:wood-woodplank19',
              frame: 'library:preset-charcoal',
            },
          }),
        )
      } else {
        add(
          wall,
          WindowNode.parse({
            ...base,
            name: op.kind === 'clerestory' ? '高侧窗' : '全景窗',
            columnRatios: Array(Math.max(2, Math.round(op.w / 1.12))).fill(1),
            rowRatios: [1],
            frameThickness: 0.055,
            slots: { frame: 'library:preset-charcoal' },
          }),
        )
      }
    }
  }
  for (const { x, z, w, d, h, style, pitch } of plan.roofs) {
    add(
      level,
      CeilingNode.parse({
        name: '天花板',
        height: h - 0.05,
        polygon: [
          [x - w / 2, z - d / 2],
          [x + w / 2, z - d / 2],
          [x + w / 2, z + d / 2],
          [x - w / 2, z + d / 2],
        ],
        slots: { surface: 'library:preset-softwhite' },
      }),
    )
    const roof = add(
      level,
      RoofNode.parse({
        name: '屋顶',
        position: [x, h, z],
        topMaterialPreset: 'library:preset-charcoal',
        wallMaterialPreset: 'library:preset-softwhite',
        edgeMaterialPreset: 'library:preset-charcoal',
      }),
    )
    add(
      roof,
      RoofSegmentNode.parse({
        name: '屋面',
        roofType: style,
        width: w,
        depth: d,
        pitch,
        wallHeight: 0.14,
        overhang: 0.33,
      }),
    )
  }
  const byId = new Map(records.map((r) => [r.id, r]))
  const items: ItemNode[] = []
  for (const { key, x, y, z, angle, scale, parent } of plan.items) {
    const record = byId.get(`season-${key}`)
    if (record?.status !== 'published')
      throw Error(`组合缺少「${record?.metadata.name ?? '装饰件'}」，请先在模型库恢复该模型。`)
    const host = parent === null ? level : items[parent]!
    const followsShape =
      host.type === 'item' && y < (host.asset.surface?.height ?? Infinity) - 0.001
    items.push(
      add(
        host,
        ItemNode.parse({
          name: record.metadata.name,
          asset: componentAsset(record),
          position: [x, y, z],
          rotation: [0, angle, 0],
          scale: [scale, scale, scale],
          metadata: { oakScene: plan.key, ...(followsShape ? { followsShape: true } : {}) },
        }),
      ),
    )
  }
  return { nodes, materials: {}, rootNodeIds: [root.id] }
}
