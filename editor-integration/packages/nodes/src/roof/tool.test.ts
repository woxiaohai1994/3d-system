import { afterEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  getRoofSupportWalls,
  LevelNode,
  RoofNode,
  RoofSegmentNode,
  resolveRoofElevation,
  resolveRoomRoofFootprint,
  type SceneApi,
  WallNode,
} from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { fitRoofToWalls, pickRoofWallTop, resolveDrawnRoof } from './drawn-roof'
import { commitRoofFootprint, commitRoofPlacement } from './tool'

const originalDefaults = useEditor.getState().toolDefaults

afterEach(() => useEditor.setState({ toolDefaults: originalDefaults }))

function setup() {
  const level = LevelNode.parse({ level: 0, height: 3 })
  const upper = LevelNode.parse({ level: 1, height: 3 })
  const polygon: Array<[number, number]> = [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ]
  const walls = polygon.map((start, index) =>
    WallNode.parse({
      parentId: level.id,
      start,
      end: polygon[(index + 1) % polygon.length],
      height: 2.5,
    }),
  )
  level.children = walls.map((wall) => wall.id)
  const nodes = Object.fromEntries([level, upper, ...walls].map((node) => [node.id, node]))
  const created: Array<{ node: AnyNode; parentId?: AnyNodeId }> = []
  const sceneApi = { nodes: () => nodes, createMany: (ops) => created.push(...ops) } as SceneApi
  return { upper, nodes, created, sceneApi }
}

test('room creation follows walls and retains the computed initial Y', () => {
  const { upper, nodes, created, sceneApi } = setup()
  useEditor.getState().setToolDefaults('roof', { roofType: 'gable', support: { kind: 'level' } })
  const target = resolveRoomRoofFootprint(upper.id, nodes, [2, 1])!
  commitRoofFootprint(sceneApi, upper.id, target, false)
  const roof = created.find(({ node }) => node.type === 'roof')!
  expect(roof.parentId).toBe(upper.id)
  expect(roof.node).toMatchObject({ support: { kind: 'walls' }, position: [2, -0.5, 1.5] })
})

test('drawn roofs follow the lower wall top even when below the active floor', () => {
  const { upper, created, sceneApi } = setup()
  useEditor.getState().setToolDefaults('roof', { roofType: 'gable', support: { kind: 'walls' } })
  commitRoofPlacement(sceneApi, upper.id, [0, 9, 0], [4, 9, 3], [], false, 'ground')
  const roof = created.find(({ node }) => node.type === 'roof')?.node as RoofNode
  expect(roof).toMatchObject({ support: { kind: 'walls' }, position: [2, -0.5, 1.5] })
})

test("room creation from the walls' own level still parents the roof to the level above", () => {
  const { upper, nodes, created, sceneApi } = setup()
  const level = Object.values(nodes).find((node) => node.type === 'level' && node.id !== upper.id)!
  const target = resolveRoomRoofFootprint(level.id as LevelNode['id'], nodes, [2, 1])!
  commitRoofFootprint(sceneApi, level.id as LevelNode['id'], target, false)
  const roof = created.find(({ node }) => node.type === 'roof')!
  expect(roof.parentId).toBe(upper.id)
  expect(roof.node).toMatchObject({ support: { kind: 'walls' }, position: [2, -0.5, 1.5] })
})

test("room creation on the top floor keeps the roof on the walls' level at their top", () => {
  const { upper, nodes, created, sceneApi } = setup()
  delete nodes[upper.id]
  const level = Object.values(nodes).find((node) => node.type === 'level')!
  const target = resolveRoomRoofFootprint(level.id as LevelNode['id'], nodes, [2, 1])!
  commitRoofFootprint(sceneApi, level.id as LevelNode['id'], target, false)
  const roof = created.find(({ node }) => node.type === 'roof')!
  expect(roof.parentId).toBe(level.id)
  expect(roof.node).toMatchObject({ support: { kind: 'walls' }, position: [2, 2.5, 1.5] })
})

function twoStoreys() {
  const lower = LevelNode.parse({ level: 0, height: 2.5 })
  const upper = LevelNode.parse({ level: 1, height: 2.5 })
  const corners: [number, number][] = [
    [-6, -4.5],
    [6, -4.5],
    [6, 4.5],
    [-6, 4.5],
  ]
  const nodes: Record<string, AnyNode> = { [lower.id]: lower, [upper.id]: upper }
  for (const floor of [lower, upper]) {
    for (const [i, start] of corners.entries()) {
      const wall = WallNode.parse({ parentId: floor.id, start, end: corners[(i + 1) % 4] })
      floor.children.push(wall.id)
      nodes[wall.id] = wall
    }
  }
  const divider = WallNode.parse({ parentId: upper.id, start: [0, -4.5], end: [0, 4.5] })
  upper.children.push(divider.id)
  nodes[divider.id] = divider
  return { nodes, lower, upper }
}

test('two floors and partitions: preview, installed roof, reload and height change agree', () => {
  const { nodes, upper, lower } = twoStoreys()
  const a: [number, number, number] = [-6, 2.5, -4.5],
    b: [number, number, number] = [6, 2.5, 4.5]
  expect(resolveDrawnRoof(lower.id, nodes, a, b).worldY).toBe(2.5)
  expect(resolveDrawnRoof(upper.id, nodes, b, a)).toMatchObject({
    worldY: 5,
    supported: true,
    length: 12,
    width: 9,
  })
  const api = {
    nodes: () => nodes,
    createMany: (ops) => {
      for (const { node, parentId } of ops) nodes[node.id] = { ...node, parentId } as AnyNode
    },
  } as SceneApi
  const id = commitRoofPlacement(api, upper.id, a, b, [], true, 'auto')!
  const roof = nodes[id] as RoofNode
  expect(roof).toMatchObject({ position: [0, 2.5, 0], support: { kind: 'walls' } })
  expect(nodes[roof.children[0]!]).toMatchObject({
    width: 9,
    depth: 12,
    rotation: Math.PI / 2,
    wallHeight: 0,
  })
  const reopened = JSON.parse(JSON.stringify(nodes))
  reopened[upper.id].height = 3
  expect(resolveRoofElevation(reopened[id], reopened)).toBeCloseTo(3)
})

test('empty ground keeps a custom roof and explicit preset curb', () => {
  const { upper, created, sceneApi } = setup()
  useEditor.getState().setToolDefaults('roof', { roofType: 'hip', wallHeight: 0.25 })
  commitRoofPlacement(sceneApi, upper.id, [20, 9, 20], [24, 9, 23], [], false, 'auto')
  expect(created[0]?.node).toMatchObject({ position: [22, 0, 21.5], support: { kind: 'level' } })
  expect(created[1]?.node).toMatchObject({ roofType: 'hip', wallHeight: 0.25 })
})

test('a projected upper wall corner wins over the floor in perspective', () => {
  const { upper, nodes } = twoStoreys()
  const walls = getRoofSupportWalls(upper.id, nodes)
  const hit = pickRoofWallTop(
    { origin: [4.2, 15, 5.8], direction: [-1, -1, -1] },
    upper.id,
    nodes,
    walls,
  )
  expect(hit?.y).toBeCloseTo(5)
  expect(
    pickRoofWallTop({ origin: [32, 15, 32], direction: [0, -1, 0] }, upper.id, nodes, walls),
  ).toBeNull()
})

test('opting an old drawn roof into wall support corrects both edges in one edit', () => {
  const { upper, nodes } = twoStoreys()
  const s = RoofSegmentNode.parse({ width: 11.8, depth: 8.7, roofType: 'gable' })
  const roof = RoofNode.parse({ position: [0.1, 0, 0.15], children: [s.id], parentId: upper.id })
  nodes[s.id] = s
  expect(fitRoofToWalls(roof, nodes)).toMatchObject([
    { id: roof.id, data: { position: [0, 2.5, 0], support: { kind: 'walls' } } },
    { id: s.id, data: { width: 12, depth: 9 } },
  ])
  expect(roof.position).toEqual([0.1, 0, 0.15])
  const oldHip = RoofNode.parse({ ...roof, position: [0, 2.8, 0] })
  expect(
    fitRoofToWalls(oldHip, { ...nodes, [s.id]: { ...s, roofType: 'hip', width: 12, depth: 9 } })[0]
      ?.data,
  ).toMatchObject({ position: [0, 2.5, 0] })
})

test('adding a segment keeps a custom host, and partial coverage stays local', () => {
  const { upper, nodes } = twoStoreys()
  const roof = RoofNode.parse({ position: [0, 3.5, 0], parentId: upper.id })
  nodes[roof.id] = roof
  expect(resolveDrawnRoof(upper.id, nodes, [0, 0, 0], [6, 0, 4.5], [roof.id])).toMatchObject({
    worldY: 6,
    length: 6,
    width: 4.5,
  })
  expect(resolveDrawnRoof(upper.id, nodes, [0, 0, 0], [6, 0, 4.5])).toMatchObject({
    worldY: 5,
    length: 6,
    width: 4.5,
  })
})
