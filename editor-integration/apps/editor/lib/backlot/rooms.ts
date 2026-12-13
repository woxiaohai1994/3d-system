import { detectSpacesForLevel, resolveAutoZonePolygon } from '@pascal-app/core'
import type { ItemNode, LevelNode, SlabNode, WallNode, ZoneNode } from '@pascal-app/core/schema'
import { type Entry, type Kind, tag } from './catalog'

type Point = [number, number]
type Rect = [number, number, number, number]
export type Room = {
  name: string
  level: LevelNode
  boundary: Point[]
  obstacles: Rect[]
  start: Point
  aim: Point
  floor: number
}
const box = ([x, z, X, Z]: Rect): Point[] => [
  [x, z],
  [X, z],
  [X, Z],
  [x, Z],
]
const radius = 0.187
// Oak7's finished wall and furniture footprints, in source metres. The
// walkable floor and obstacles are separate from the editable render meshes.
const suites: [string, Rect, number, Point, Rect[], string][] = [
  [
    '样板客厅',
    [0, -3, 3, 0],
    0.15,
    [2.69, -2.45],
    [
      [0, -2.82, 0.229, -0.18],
      [0.37, -0.98, 2.67, -0.06],
      [0.7, -3, 2.39, -2.57],
      [1, -1.95, 2, -1.48],
      [0.18, -2.68, 0.6, -2.26],
      [0.245, -1.4, 0.615, -1.04],
    ],
    'rooms',
  ],
  [
    '样板卧室',
    [0, -6.15, 3, -3.15],
    0.15,
    [0.48, -5.41],
    [
      [0, -5.97, 0.229, -3.33],
      [0.709, -5.027, 2.967, -3.165],
      [0.58, -6.115, 2.14, -5.654],
    ],
    'bedroom',
  ],
  [
    '样板厨房',
    [0, -9.3, 3, -6.3],
    0.15,
    [2.7, -8.99],
    [
      [0.014, -9.235, 0.669, -6.34],
      [0.6, -7.135, 2.97, -6.31],
    ],
    'kitchen',
  ],
  [
    '挑空客厅',
    [5.75, -2.05, 10.75, 3.15],
    0.45,
    [9.57, -0.95],
    [
      [5.75, -2.05, 6.24, 3.15],
      [6.24, -1.15, 6.43, 1.38],
      [6.57, -1.93, 8.8, -1.02],
      [7.03, -0.28, 8.14, 0.41],
      [8.025, 1.283, 8.878, 2.22],
    ],
    'great',
  ],
  [
    '二楼会客厅',
    [11.08, -2.42, 14.95, 3.15],
    3.51,
    [11.75, 1.2],
    [
      [13.78, -1.38, 14.68, 0.77],
      [12.519, -0.86, 13.174, 0.26],
      [14.17, 1.02, 14.57, 1.42],
    ],
    'loft',
  ],
]
const oakPoint = ([x, y]: Point): Point => [x - 8, -y - 4.35]
const oakRect = ([x, y, X, Y]: Rect): Rect => [x - 8, -Y - 4.35, X - 8, -y - 4.35]
function center(points: Point[]): Point {
  return points.reduce<Point>(
    (a, p) => [a[0] + p[0] / points.length, a[1] + p[1] / points.length],
    [0, 0],
  )
}
export function canStand(room: Room, [x, z]: Point) {
  let inside = false
  for (let i = 0; i < room.boundary.length; i++) {
    const [a, b] = room.boundary[i]!,
      [c, d] = room.boundary[(i + 1) % room.boundary.length]!
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b)) inside = !inside
    const k = Math.max(
      0,
      Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)),
    )
    if (Math.hypot(x - a - k * (c - a), z - b - k * (d - b)) < radius) return false
  }
  if (!inside) return false
  return room.obstacles.every(
    ([a, b, c, d]) => Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - z, 0, z - d)) >= radius,
  )
}
// Short substeps prevent crossing a thin obstruction after a slow frame.
// Resolve axes independently, so a diagonal movement slides along a wall.
export function stepInside(room: Room, [x, z]: Point, dx: number, dz: number): Point {
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.07))
  for (let i = 0; i < count; i++) {
    if (canStand(room, [x + dx / count, z])) x += dx / count
    if (canStand(room, [x, z + dz / count])) z += dz / count
  }
  return [x, z]
}
function furniture(nodes: Entry[], level: string): Rect[] {
  const boxes: Rect[] = []
  for (const n of nodes) {
    if (!n.visible || n.parentId !== level) continue
    if (n.type === 'wall') {
      const {
        start: [x, z],
        end: [a, b],
        thickness = 0.18,
      } = n as WallNode
      if (Math.abs(a - x) < 0.001 || Math.abs(z - b) < 0.001)
        boxes.push([
          Math.min(x, a) - thickness / 2,
          Math.min(z, b) - thickness / 2,
          Math.max(x, a) + thickness / 2,
          Math.max(z, b) + thickness / 2,
        ])
    }
    if (n.type !== 'item') continue
    const {
      position: [x, y, z],
      asset,
      rotation,
      scale,
    } = n as ItemNode
    if (y > 1.8 || !asset?.dimensions || asset.dimensions[1] < 0.08) continue
    // Architectural shells, parcel meshes and distant scenery have empty interiors.
    // Treating their entire AABB as furniture would close the whole level.
    if (asset.id.startsWith('oak7-') && Math.max(...asset.dimensions) > 6) continue
    const c = Math.abs(Math.cos(rotation[1])),
      s = Math.abs(Math.sin(rotation[1]))
    const w = asset.dimensions[0] * Math.abs(scale?.[0] ?? 1),
      d = asset.dimensions[2] * Math.abs(scale?.[2] ?? 1)
    const a = (w * c + d * s) / 2,
      b = (d * c + w * s) / 2
    boxes.push([x - a, z - b, x + a, z + b])
  }
  return boxes
}
function freeSpot(room: Room) {
  if (canStand(room, room.start)) return true
  const xs = room.boundary.map((p) => p[0]),
    zs = room.boundary.map((p) => p[1])
  const x = Math.min(...xs),
    z = Math.min(...zs),
    w = Math.max(...xs) - x,
    d = Math.max(...zs) - z
  for (let i = 1; i <= 12; i++)
    for (let j = 1; j <= 12; j++) {
      const p: Point = [x + (w * j) / 13, z + (d * (13 - i)) / 13]
      if (canStand(room, p)) {
        room.start = p
        return true
      }
    }
  return false
}
export function roomsFor(nodes: Entry[], plan?: { kind: Kind }) {
  const out: Room[] = []
  const levels = nodes.filter((n) => n.visible && n.type === 'level') as LevelNode[]
  const byRole = (role: string) => nodes.find((n) => n.visible && tag(n)?.role === role)
  if (plan?.kind === 'oak' && levels[0]) {
    for (const [name, rect, floor, entry, blocks, role] of suites) {
      const shell = byRole(role === 'loft' ? 'floor' : role === 'great' ? 'base' : 'stage')
      if (!shell) continue
      const obstacles = byRole(role) ? blocks.map(oakRect) : []
      if (role === 'great' && byRole('inside1')) obstacles.push(oakRect([6.07, 1.27, 7.86, 3.07]))
      if (role === 'rooms' && byRole('inside1')) obstacles.push(oakRect([0.08, -2.75, 1.07, -1.74]))
      const boundary = box(oakRect(rect))
      out.push({
        name,
        level: levels[0],
        floor,
        obstacles,
        boundary,
        start: oakPoint(entry),
        aim: center(boundary),
      })
    }
  }
  for (const level of levels) {
    const blocks = furniture(nodes, level.id)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const roomStart = out.length
    if (plan?.kind === 'street') {
      const stair = nodes.find((n) => n.type === 'stair') as
        | (Entry & { position: [number, number, number] })
        | undefined
      if (stair)
        blocks.push([
          stair.position[0] - 0.68,
          stair.position[2] - 4.58,
          stair.position[0] + 0.68,
          stair.position[2] + 0.04,
        ])
    }
    for (const n of nodes) {
      if (!n.visible || n.parentId !== level.id) continue
      if (n.type === 'zone') {
        const zone = n as ZoneNode
        if (zone.polygon?.length >= 3) {
          const boundary = resolveAutoZonePolygon(zone, (id) => byId.get(id))
          const aim = center(boundary)
          out.push({
            name: zone.name,
            level,
            boundary,
            obstacles: blocks,
            floor: 0,
            start: boundary[0]!,
            aim,
          })
        }
      }
      if (n.type === 'slab' && ['mainFloor', 'upperFloor'].includes(tag(n)?.role ?? '')) {
        const slab = n as SlabNode
        const common = { level, boundary: slab.polygon, obstacles: blocks, floor: slab.elevation }
        if (level.level === 0) {
          out.push({ ...common, name: '起居室', start: [0.15, -0.7], aim: [-2.4, -3.8] })
          out.push({ ...common, name: '餐厨区', start: [1.75, -3.15], aim: [-2.45, -7.23] })
        } else out.push({ ...common, name: '楼上卧室', start: [0.32, -1.2], aim: [-2.8, -6.5] })
      }
    }
    if (!plan && out.length === roomStart) {
      const walls = nodes.filter(
        (n) => n.parentId === level.id && n.visible && n.type === 'wall',
      ) as WallNode[]
      const { spaces } = detectSpacesForLevel(level.id, walls)
      for (const space of spaces) {
        if (space.isExterior || space.polygon.length < 3) continue
        const boundary = space.polygon
        out.push({
          name: (level.name || '楼层') + ' · 房间 ' + (out.length - roomStart + 1),
          level,
          boundary,
          obstacles: blocks,
          floor: 0,
          start: boundary[0]!,
          aim: center(boundary),
        })
      }
    }
  }
  return out.filter(freeSpot)
}
