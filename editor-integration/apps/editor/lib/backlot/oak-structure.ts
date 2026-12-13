import type { AnyNode } from '@pascal-app/core'
import {
  CeilingNode,
  DoorNode,
  generateId,
  type ItemNode,
  type LevelNode,
  WallNode,
  WindowNode,
} from '@pascal-app/core/schema'
import { Euler, Matrix4, Vector3 } from 'three'
import type { Assembly } from '../assemblies'
import measuredWindows from '../model-assets/oak-windows.json'
import { palette, type sceneFinishes } from './oak-materials'
import type { OakScene } from './oak-scenes'

const layouts: Record<string, { columns: number; top: number; split: boolean }> = measuredWindows
type Piece = OakScene['items'][number]
function shape(item: ItemNode) {
  const [w, h, d] = item.asset.dimensions.map((v, j) => v * item.scale[j]!) as [
    number,
    number,
    number,
  ]
  const axis = (w >= d ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)).applyEuler(
    new Euler(...item.rotation),
  )
  return {
    width: Math.max(w, d),
    height: h,
    depth: Math.min(w, d),
    dx: Math.round(axis.x),
    dz: Math.round(axis.z),
  }
}

function plant(part: Piece, item: ItemNode, index: number): AnyNode | undefined {
  const category = item.asset.category
  const name = item.asset.name
  const tree = category === 'oak-trees'
  const bush = category === 'oak-bushes' && !/组|丛/.test(name)
  const flower = category === 'oak-blossoms' && /白雏菊|金光菊|鼠尾草/.test(name)
  const grass = category === 'oak-grass' && name === '观赏草'
  if (!tree && !bush && !flower && !grass) return
  const { height } = shape(item)
  const colors = palette[part.key]!
  const common = {
    object: 'node',
    visible: true,
    name,
    metadata: item.metadata,
    position: part.position,
    rotation: [
      0,
      Math.atan2(
        Math.sin(part.rotation[1]),
        Math.cos(part.rotation[1]) * Math.cos(part.rotation[2]),
      ),
      0,
    ],
    height,
    seed: 1 + (index % 8),
  }
  if (flower)
    return {
      ...common,
      id: generateId('flower'),
      type: 'trees:flower',
      preset: name.includes('鼠尾草') ? 'lavender' : 'daisy',
      petalColor: name === '白雏菊' ? '#fdfbf0' : name === '金光菊' ? '#fbc442' : '#9664bf',
    } as unknown as AnyNode
  if (grass)
    return {
      ...common,
      id: generateId('grass'),
      type: 'trees:grass',
      preset: 'fescue',
      bladeColor: `#${colors[0]}`,
    } as unknown as AnyNode
  // The original yard trees have high, open crowns. A full oak canopy hides
  // the wedding arch and darkens the entire lawn at the original spacing.
  const openCrown = name === '庭院乔木'
  const preset = bush
    ? 'bush'
    : /云杉|雪松/.test(name)
      ? 'pine'
      : name === '红枫' || openCrown
        ? 'ash'
        : 'oak'
  return {
    ...common,
    id: generateId('tree'),
    type: 'trees:tree',
    preset,
    size: height < 4 ? 'small' : height < 8 ? 'medium' : 'large',
    foliageDensity: openCrown ? 0.4 : 0.9,
    trunkThickness: openCrown ? 0.65 : 1,
    ...(openCrown ? { branchColor: '#9d795b' } : {}),
    leafless: false,
    leafColor: colors[0] === 'ffffff' ? '#a5cc83' : `#${colors[0]}`,
  } as unknown as AnyNode
}

export function adaptStructure(
  scene: OakScene,
  items: ItemNode[],
  level: LevelNode,
  nodes: Assembly['nodes'],
  inverses: Matrix4[],
  finishes: ReturnType<typeof sceneFinishes>,
) {
  const converted = new Map<number, AnyNode>()
  const walls: WallNode[] = []
  const parents = new Set(scene.items.map((p) => p.parent))
  function add(n: AnyNode) {
    n.parentId = level.id
    nodes[n.id] = n
    ;(level.children as string[]).push(n.id)
  }
  function wallFor(i: number, header = false) {
    const item = items[i]!,
      part = scene.items[i]!
    const { width, height, depth, dx, dz } = shape(item)
    const [x, y, z] = part.position
    const colors = palette[part.key]!
    const outer = part.role === 'wall'
    const interior = finishes.color('内墙', header ? 'bcb4a2' : (colors[1] ?? colors[0]!))
    const wall = WallNode.parse({
      name: outer ? '外墙' : '隔墙',
      metadata: header ? { ...item.metadata, oakRole: 'partition' } : item.metadata,
      start: [x - (dx * width) / 2, z - (dz * width) / 2],
      end: [x + (dx * width) / 2, z + (dz * width) / 2],
      height,
      thickness: header ? 0.16 : depth,
      supportSlabId: 'ground',
      supportOffset: y,
      frontSide: outer ? 'exterior' : 'interior',
      backSide: 'interior',
      slots: { exterior: outer ? finishes.color('外墙', colors[0]!) : interior, interior },
    })
    add(wall)
    walls.push(wall)
    return wall
  }
  for (const [i, part] of scene.items.entries()) {
    const item = items[i]!
    if (part.parent != null || parents.has(i)) continue
    if (
      item.asset.category === 'oak-walls' &&
      (part.role === 'wall' || part.role === 'partition')
    ) {
      converted.set(i, wallFor(i))
      continue
    }
    // Only the unbroken rectangular ceiling panels are boxes. Keep the
    // perforated floors and the decorative floor panels in the original sets.
    if (
      part.role === 'ceiling' &&
      item.asset.category === 'oak-floors' &&
      part.rotation.every((v) => v === 0)
    ) {
      const [x, y, z] = part.position
      const [w, h, d] = item.asset.dimensions
      const a = (w * part.scale[0]) / 2,
        b = (d * part.scale[2]) / 2
      const ceiling = CeilingNode.parse({
        name: '天花板',
        metadata: item.metadata,
        height: y + 0.01,
        polygon: [
          [x - a, z - b],
          [x + a, z - b],
          [x + a, z + b],
          [x - a, z + b],
        ],
        slots: { surface: finishes.color('天花板', palette[part.key]![0]!) },
      })
      level.height = Math.max(level.height ?? 0, y + h * part.scale[1])
      add(ceiling)
      converted.set(i, ceiling)
      continue
    }
    const vegetation = plant(part, item, i)
    if (vegetation) {
      add(vegetation)
      converted.set(i, vegetation)
    }
  }
  for (const [i, part] of scene.items.entries()) {
    if (
      !['window', 'door', 'patio', 'entry', 'garage'].includes(part.role) ||
      parents.has(i) ||
      part.parent != null
    )
      continue
    const item = items[i]!
    if (!['oak-windows', 'oak-outside', 'oak-inside', 'oak-garage'].includes(item.asset.category))
      continue
    const [x, y, z] = part.position
    const { width, height, dx, dz } = shape(item)
    const interior = part.role === 'door'
    const window = part.role === 'window'
    const garage = part.role === 'garage'
    let match: { wall: WallNode; u: number; distance: number } | undefined
    for (const wall of walls) {
      const ax = wall.end[0] - wall.start[0],
        az = wall.end[1] - wall.start[1]
      const span = Math.hypot(ax, az)
      if (Math.abs(dx * az - dz * ax) > 0.001) continue
      const u = ((x - wall.start[0]) * ax + (z - wall.start[1]) * az) / span
      const distance = Math.abs((x - wall.start[0]) * az - (z - wall.start[1]) * ax) / span
      const bottom = y - wall.supportOffset!
      if (
        distance > 0.17 ||
        u < width / 2 - 0.02 ||
        u > span - width / 2 + 0.02 ||
        bottom < -0.12 ||
        bottom + height > wall.height! + 0.1
      )
        continue
      if (!match || match.distance > distance) match = { wall, u, distance }
    }
    // Imported interior doors can include the lintel in a gap between two partitions.
    if (!match && interior) match = { wall: wallFor(i, true), u: width / 2, distance: 0 }
    if (!match) continue
    const { wall, u } = match
    const bottom = window ? Math.max(0, y - wall.supportOffset!) : 0
    const h = Math.min(
      wall.height! - bottom - 0.005,
      interior ? 2.26 : y + height - wall.supportOffset! - bottom,
    )
    const colors = palette[part.key]!
    const v = bottom + h / 2
    const common = {
      name: item.name,
      metadata: item.metadata,
      wallId: wall.id,
      parentId: wall.id,
      width: width - (interior ? 0.1 : 0.06),
      height: h,
      position: [u, v, 0],
      frameDepth: wall.thickness! + 0.04,
    }
    const frame = finishes.color(
      '边框',
      colors[window || part.role === 'patio' ? 0 : 1] ?? colors[0]!,
    )
    const layout = layouts[part.key]
    const opening = window
      ? WindowNode.parse({
          ...common,
          frameThickness: 0.065,
          columnRatios: Array(layout?.columns ?? 1).fill(1),
          rowRatios: layout?.top ? [layout.top, 100 - layout.top] : [1],
          splitTopRow: layout?.split,
          columnDividerThickness: 0.054,
          rowDividerThickness: layout?.split ? 0.052 : 0.064,
          slots: { frame },
        })
      : DoorNode.parse({
          ...common,
          doorCategory: garage ? 'garage' : 'interior',
          doorType: garage ? 'garage-sectional' : part.role === 'patio' ? 'sliding' : 'hinged',
          trackStyle: garage ? 'overhead' : 'none',
          slots: { frame, panel: finishes.color('门板', colors[0]!) },
        })
    nodes[opening.id] = opening
    wall.children.push(opening.id)
    converted.set(i, opening)
    const angle = -Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0])
    inverses[i] = new Matrix4()
      .makeRotationY(angle)
      .setPosition(wall.start[0], wall.supportOffset!, wall.start[1])
      .multiply(new Matrix4().makeTranslation(u, v, 0))
      .invert()
  }
  return converted
}
