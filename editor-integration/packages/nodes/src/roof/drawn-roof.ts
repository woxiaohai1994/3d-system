import {
  type AnyNode,
  type GridEvent,
  getLevelElevations,
  getRoofSupportWalls,
  type LevelNode,
  type RoofNode,
  type RoofSegmentNode,
  resolveLevelId,
  resolveRoofElevation,
  resolveRoofFootprintTop,
  type WallNode,
} from '@pascal-app/core'
import { snapWallDraftPointDetailed } from '@pascal-app/editor'
import { isStandardRoofWallEligible, resolveRoofWallTopWorldElevation } from './roof-footprint'

type Nodes = Readonly<Record<string, AnyNode>>
type Point = [number, number]
type Corner = [number, number, number]

export const roofSnapRadii = { endpoint: 0.4, intersection: 0.28, midpoint: 0.2, wall: 0.18 }

function snapCorner(point: Point, walls: WallNode[]) {
  return snapWallDraftPointDetailed({ point, walls, step: 0, snapRadii: roofSnapRadii })
}

// In perspective the floor hit can be metres behind the visible corner.
// Only use the higher plane when the ray actually picks a wall there.
export function pickRoofWallTop(
  ray: GridEvent['localRay'],
  levelId: LevelNode['id'],
  nodes: Nodes,
  walls: WallNode[],
) {
  if (!ray || Math.abs(ray.direction[1]) < 1e-6) return null
  const byHeight = new Map<number, WallNode[]>()
  const elevations = getLevelElevations(nodes)
  for (const wall of walls) {
    if (wall.visible === false) continue
    const top = resolveRoofWallTopWorldElevation(levelId, wall, nodes, elevations)
    const group = byHeight.get(top)
    if (group) group.push(wall)
    else byHeight.set(top, [wall])
  }
  let best: { point: Point; y: number; distance: number } | null = null
  for (const [y, group] of byHeight) {
    const distance = (y - ray.origin[1]) / ray.direction[1]
    if (distance < 0 || (best && best.distance <= distance)) continue
    const point: Point = [
      ray.origin[0] + ray.direction[0] * distance,
      ray.origin[2] + ray.direction[2] * distance,
    ]
    if (snapCorner(point, group).snap) best = { point, y, distance }
  }
  return best
}

export function resolveDrawnRoof(
  levelId: LevelNode['id'],
  nodes: Nodes,
  a: Corner,
  b: Corner,
  selectedIds: string[] = [],
) {
  const centerX = (a[0] + b[0]) / 2
  const centerZ = (a[2] + b[2]) / 2
  const length = Math.max(Math.abs(b[0] - a[0]), 1)
  const width = Math.max(Math.abs(b[2] - a[2]), 1)
  const x = length / 2
  const z = width / 2
  const selected = selectedIds.length === 1 && selectedIds[0] ? nodes[selectedIds[0]] : null
  const host =
    selected?.type === 'roof-segment' && selected.parentId ? nodes[selected.parentId] : selected
  const parent = host?.type === 'roof' ? host : null
  const frame = parent ? (resolveLevelId(parent, nodes) as LevelNode['id']) : levelId
  const top =
    parent && parent.support?.kind !== 'walls'
      ? undefined
      : resolveRoofFootprintTop(frame, nodes, [
          [
            [centerX - x, centerZ - z],
            [centerX + x, centerZ - z],
            [centerX + x, centerZ + z],
            [centerX - x, centerZ + z],
          ],
        ])
  const y = parent ? Math.max(parent.position[1], top ?? parent.position[1]) : (top ?? 0)
  const worldY = (getLevelElevations(nodes).get(frame)?.baseY ?? 0) + y
  return { centerX, centerZ, length, width, y, worldY, parent, supported: top !== undefined }
}

// Opt-in fitting for older custom roofs. Keep compound, angled and offset
// segments intact; moving their origin would also move the other sections.
export function fitRoofToWalls(roof: RoofNode, nodes: Nodes) {
  const following = { ...roof, support: { kind: 'walls' as const } }
  const segment = roof.children.length === 1 && roof.children[0] ? nodes[roof.children[0]] : null
  const angle = roof.rotation + (segment?.type === 'roof-segment' ? segment.rotation : 0)
  if (
    segment?.type === 'roof-segment' &&
    segment.roofType !== 'conical' &&
    segment.position.every((v) => v === 0) &&
    Math.abs(Math.sin(2 * angle)) < 1e-6
  ) {
    const levelId = resolveLevelId(roof, nodes) as LevelNode['id']
    const walls = getRoofSupportWalls(levelId, nodes).filter(isStandardRoofWallEligible)
    const swap = Math.abs(Math.sin(angle)) > 0.5
    const dx = (swap ? segment.depth : segment.width) / 2
    const dz = (swap ? segment.width : segment.depth) / 2
    const [x, , z] = roof.position
    const a = snapCorner([x - dx, z - dz], walls)
    const b = snapCorner([x + dx, z + dz], walls)
    if (a.snap && b.snap && b.point[0] - a.point[0] >= 1 && b.point[1] - a.point[1] >= 1) {
      const fit = resolveDrawnRoof(
        levelId,
        nodes,
        [a.point[0], 0, a.point[1]],
        [b.point[0], 0, b.point[1]],
      )
      if (fit.supported) {
        const data: Pick<RoofSegmentNode, 'width' | 'depth'> = {
          width: swap ? fit.width : fit.length,
          depth: swap ? fit.length : fit.width,
        }
        return [
          {
            id: roof.id,
            data: {
              support: following.support,
              position: [fit.centerX, fit.y, fit.centerZ] as Corner,
            },
          },
          { id: segment.id, data },
        ]
      }
    }
  }
  return [
    {
      id: roof.id,
      data: {
        support: following.support,
        position: [
          roof.position[0],
          resolveRoofElevation(following, nodes),
          roof.position[2],
        ] as Corner,
      },
    },
  ]
}
