import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  DoorNode,
  LevelNode,
  SiteNode,
  WallNode,
  WindowNode,
  ZoneNode,
} from '@pascal-app/core'
import type { ReferencePlan } from './reference-image'

type Point = [number, number]
export type Alignment = { x: number; z: number; degrees: number; scale: number }
const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05
export function buildPlanChanges(
  plan: ReferencePlan,
  levelId: LevelNode['id'],
  existing: AnyNode[],
  a: Alignment,
) {
  if (!Object.values(a).every(Number.isFinite) || a.scale <= 0)
    throw Error('请输入有效的尺度和对齐位置')
  const rad = (a.degrees * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad)
  const point = ([x, z]: Point): Point => [
    a.x + a.scale * (x * c - z * s),
    a.z + a.scale * (x * s + z * c),
  ]
  const additions: AnyNode[] = []
  const metadata = {
    referenceDimensions: plan.scale === 'estimated' && a.scale === 1 ? 'estimated' : 'calibrated',
  }
  let conflictingWalls = 0
  const walls = existing.filter((n): n is WallNode => n.type === 'wall' && n.parentId === levelId)
  const lines = plan.walls.map((w) => {
    const start = point(w.start),
      end = point(w.end)
    const match = walls.find(
      (n) =>
        !n.curveOffset &&
        ((near(n.start, start) && near(n.end, end)) || (near(n.start, end) && near(n.end, start))),
    )
    const length = Math.hypot(end[0] - start[0], end[1] - start[1])
    const ux = (end[0] - start[0]) / length,
      uz = (end[1] - start[1]) / length
    const along = (p: Point) => (p[0] - start[0]) * ux + (p[1] - start[1]) * uz
    const off = (p: Point) => Math.abs((p[0] - start[0]) * uz - (p[1] - start[1]) * ux)
    const overlap =
      !match &&
      walls.some(
        (w) =>
          !w.curveOffset &&
          off(w.start) < 0.05 &&
          off(w.end) < 0.05 &&
          Math.min(length, Math.max(along(w.start), along(w.end))) -
            Math.max(0, Math.min(along(w.start), along(w.end))) >
            0.05,
      )
    const wall = match ?? WallNode.parse({ parentId: levelId, start, end, metadata })
    if (overlap) conflictingWalls++
    else if (!match) {
      additions.push(wall)
      walls.push(wall)
    }
    return {
      wall,
      start,
      end,
      matched: !!match,
      conflict: overlap,
      reversed: near(wall.end, start),
    }
  })
  const regions = plan.rooms.map((r) => {
    const polygon = r.polygon.map(point)
    const matched = [...existing, ...additions].some(
      (n) =>
        n.type === 'zone' &&
        n.parentId === levelId &&
        n.polygon.length === polygon.length &&
        polygon.every((pt) => n.polygon.some((q) => near(pt, q))),
    )
    if (!matched)
      additions.push(
        ZoneNode.parse({ parentId: levelId, name: r.name, polygon, metadata, spaceRole: 'room' }),
      )
    return { name: r.name, polygon, matched }
  })
  let skipped = 0
  const openings = plan.openings.map((o) => {
    const { wall, reversed, conflict, start, end } = lines[o.wall]!
    const position: Point = [
      start[0] + (end[0] - start[0]) * o.fraction,
      start[1] + (end[1] - start[1]) * o.fraction,
    ]
    const marker = { kind: o.kind, position, skipped: true }
    if (conflict) {
      skipped++
      return marker
    }
    const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
    const x = length * (reversed ? 1 - o.fraction : o.fraction),
      width = o.width * a.scale
    if (
      x - width / 2 < 0 ||
      x + width / 2 > length ||
      [...existing, ...additions].some(
        (n) =>
          (n.type === 'door' || n.type === 'window') &&
          n.parentId === wall.id &&
          Math.abs(n.position[0] - x) < (n.width + width) / 2,
      )
    ) {
      skipped++
      return marker
    }
    const fields = {
      wallId: wall.id,
      parentId: wall.id,
      position: [x, o.kind === 'door' ? 1.05 : 1.45, 0],
      width,
    }
    additions.push(o.kind === 'door' ? DoorNode.parse(fields) : WindowNode.parse(fields))
    return { ...marker, skipped: false }
  })
  return { lines, regions, openings, additions, skipped, conflictingWalls }
}
export function newPlanScene(plan: ReferencePlan, a: Alignment) {
  const name = plan.scale === 'estimated' && a.scale === 1 ? '户型图（估算尺寸）' : '户型图'
  const site = SiteNode.parse({ name }),
    building = BuildingNode.parse({ parentId: site.id }),
    level = LevelNode.parse({ parentId: building.id, level: 0 })
  const { additions } = buildPlanChanges(plan, level.id, [], a)
  const all: AnyNode[] = [site, building, level, ...additions]
  const nodes = Object.fromEntries(all.map((n) => [n.id, { ...n }])) as Record<AnyNodeId, AnyNode>
  for (const n of all) {
    const parent = n.parentId ? nodes[n.parentId as AnyNodeId] : undefined
    if (parent && 'children' in parent && Array.isArray(parent.children))
      (parent.children as string[]).push(n.id)
  }
  return { name, graph: { rootNodeIds: [site.id], nodes } }
}
