import { afterAll, beforeAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import {
  type AnyNode,
  LevelNode,
  nodeRegistry,
  RoofNode,
  RoofSegmentNode,
  registerNode,
  WallNode,
  ZoneNode,
} from '@pascal-app/core'
import { cloneSceneGraph } from '@pascal-app/core/clone-scene-graph'
import { builtinPlugin } from '@pascal-app/nodes'
import { missingEaves } from '../../../string-lights-plugin/src/eaves'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import { buildHomes, oakKeys } from '../../apps/editor/lib/backlot/build'
import { makePlan, tag } from '../../apps/editor/lib/backlot/catalog'
import { editBuilding, members, variant } from '../../apps/editor/lib/backlot/edit'
import { canStand, roomsFor, stepInside } from '../../apps/editor/lib/backlot/rooms'
import { apiGraphSchema } from '../../apps/editor/lib/graph-schema'

let restore: () => void
beforeAll(() => {
  restore = nodeRegistry._snapshot()
  for (const def of builtinPlugin.nodes ?? []) if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(() => restore())
for (const kind of ['street', 'oak'] as const)
  test(kind + ' builds a complete, serializable set without scene cameras', () => {
    const plan = makePlan(kind)
    const graph = buildHomes(plan)
    const all = Object.values(graph.nodes)
    expect(apiGraphSchema.safeParse(JSON.parse(JSON.stringify(graph))).success).toBe(true)
    expect(all.some((n) => n.type === 'scene-camera')).toBe(false)
    expect(all.filter((n) => n.type === 'building').length).toBe(plan.lots.length)
    for (const n of all) {
      if (n.parentId) expect(graph.nodes[n.parentId]?.children).toContain(n.id)
      expect(isStringLight(n)).toBe(false)
    }
    for (const [i] of plan.lots.entries()) {
      const rooms = roomsFor(
        members(graph.nodes, all.filter((n) => n.type === 'building')[i]!.id),
        plan,
      )
      expect(rooms.length).toBe(kind === 'oak' ? 5 : i === 1 ? 2 : 3)
      for (const room of rooms) {
        expect(canStand(room, room.start)).toBe(true)
        for (const [x, z] of [
          [40, 0],
          [-40, 0],
          [0, 40],
          [0, -40],
          [10, 10],
        ] as const) {
          expect(canStand(room, stepInside(room, room.start, x, z))).toBe(true)
        }
      }
    }
  })
test('local Oak models are packed GLBs, including independent apartment furniture', () => {
  for (const key of oakKeys) {
    const file = readFileSync(
      new URL('../../apps/editor/public/backlot/oak7/' + key + '.glb', import.meta.url),
    )
    expect(file.toString('ascii', 0, 4)).toBe('glTF')
    expect(file.readUInt32LE(8)).toBe(file.length)
  }
  expect(oakKeys).toContain('bedroom')
  expect(oakKeys).toContain('kitchen')
})
test('wall detection gives existing projects a walkable room and blocks tunnelling', () => {
  const level = LevelNode.parse({ level: 0 })
  const vertices = [
    [0, 0],
    [0, 4],
    [6, 4],
    [6, 0],
  ]
  const walls = vertices.map((start, i) =>
    WallNode.parse({ parentId: level.id, start, end: vertices[(i + 1) % 4] }),
  )
  const [room] = roomsFor([level, ...walls])
  expect(room).toBeDefined()
  room!.obstacles.push([2, 0, 2.01, 4])
  expect(stepInside(room!, [1, 2], 4, 0)[0]).toBeLessThan(2)
})
test('clone remaps wall-derived room boundaries', () => {
  const wall = WallNode.parse({ start: [0, 0], end: [3, 0] })
  const zone = ZoneNode.parse({
    name: 'A',
    polygon: [
      [0, 0],
      [3, 0],
      [3, 3],
    ],
    boundaryWallIds: [wall.id],
  })
  const { nodes } = cloneSceneGraph({
    nodes: { [wall.id]: wall, [zone.id]: zone },
    rootNodeIds: [wall.id, zone.id],
  })
  const copy = Object.values(nodes)
  expect((copy.find((n) => n.type === 'zone') as ZoneNode).boundaryWallIds).toEqual([
    copy.find((n) => n.type === 'wall')!.id,
  ])
})
test('season and local finishes do not overwrite a hand-edited light or adjacent home', () => {
  const { nodes, rootNodeIds } = buildHomes(makePlan('street'))
  const site = nodes[rootNodeIds[0]!]!
  const building = nodes[site.children![0]!]!
  const own = members(nodes, building.id)
  expect(own.filter(isStringLight)).toHaveLength(0)
  const ramp = own.find((n) => tag(n)?.role === 'garage' && n.type === 'roof')!
  const roofNodes = nodes as unknown as Record<string, AnyNode>
  const garage = missingEaves(roofNodes, null, [ramp.id], 4)[0]!
  garage.visible = false
  nodes[garage.id] = garage
  nodes[garage.parentId!]!.children!.push(garage.id)
  const changes = editBuilding(nodes, building, {
    season: 3,
    festival: 2,
    paint: 'preset-charcoal',
    shape: 'hip',
  })
  expect(changes.some(c=>c.id===garage.id)).toBe(false)
  expect(changes.every((c) => own.some((n) => n.id === c.id))).toBe(true)
  expect(variant(building)?.season).toBe(2)
  expect(missingEaves(roofNodes, null, [ramp.id],4).length).toBeGreaterThan(0)
})
test('hang on only the selected roof once, retaining wall-relative anchors', () => {
  const level = LevelNode.parse({ level: 0 })
  const roof = RoofNode.parse({ parentId: level.id, position: [4, 3, -1] })
  const segment = RoofSegmentNode.parse({
    parentId: roof.id,
    rotation: Math.PI / 2,
    roofType: 'gable',
  })
  const nodes: Record<string, AnyNode> = { [level.id]: level, [roof.id]: roof, [segment.id]: segment }
  const [wire] = missingEaves(nodes, null, [segment.id])
  expect(wire?.points.length).toBe(3)
  expect(wire!.anchors.every((a) => a.nodeId === segment.id)).toBe(true)
  Object.assign(nodes, { [wire!.id]: wire })
  expect(missingEaves(nodes, level.id, [])).toHaveLength(0)
  const rest = missingEaves(nodes, level.id, [], 4)
  expect(rest).toHaveLength(3)
  for (const r of rest) Object.assign(nodes, { [r.id]: r })
  expect(missingEaves(nodes, level.id, [], 4)).toHaveLength(0)
  expect(
    rest.find((r) => (r.metadata.lighting as { side: number }).side === 2)?.points,
  ).toHaveLength(3)
})
test('switching the Oak garage does not change unrelated decor', () => {
  const { nodes, rootNodeIds } = buildHomes(makePlan('oak'))
  const site = nodes[rootNodeIds[0]!]!
  const building = nodes[site.children![0]!]!
  for (const c of editBuilding(nodes, building, { shape: 'hip' })) {
    const n = nodes[c.id]!
    expect(tag(n)?.festival).toBeUndefined()
  }
})
