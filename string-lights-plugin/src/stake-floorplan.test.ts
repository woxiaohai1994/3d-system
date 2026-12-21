import { expect, test } from 'bun:test'
import {
  type AnyNode,
  LevelNode,
  SlabNode,
  spatialGridManager as grid,
  useScene,
} from '@pascal-app/core'
import { defaultBoundary, stakePaths } from './boundary-layout'
import { stringLightDefinition } from './definition'
import { floorplanStakeHits } from './floorplan'
import { makeLayout } from './layout'
import { StringLightNode, type Vec3 } from './schema'

function scene() {
  const level = LevelNode.parse({ level: 0 })
  const grass = SlabNode.parse({
    parentId: level.id,
    polygon: [
      [-4, 0],
      [4, 0],
      [4, 12],
      [-4, 12],
    ],
    elevation: 0.003,
  })
  const walk = SlabNode.parse({
    parentId: level.id,
    polygon: [
      [-1, 0],
      [1, 0],
      [1, 9],
      [-1, 9],
    ],
    elevation: 0.04,
  })
  const nodes: Record<string, AnyNode> = { [level.id]: level, [grass.id]: grass, [walk.id]: walk }
  return { level, grass, walk, nodes }
}

test('floorplan grid hit stays on the level-local walk over lawn and forwards the actual world pick', () => {
  const { level, grass, walk, nodes } = scene()
  const before = useScene.getState()
  const bridge = SlabNode.parse({
    parentId: level.id,
    polygon: [
      [-2, 2],
      [2, 2],
      [2, 8],
      [-2, 8],
    ],
    holes: [
      [
        [-1, 3],
        [1, 3],
        [1, 6],
        [-1, 6],
      ],
    ],
    elevation: 0.1,
  })
  try {
    useScene.setState({ nodes: { ...nodes, [bridge.id]: bridge } })
    for (const slab of [walk, grass, bridge]) grid.handleNodeCreated(slab, level.id)
    const position: Vec3 = [101, 0, -4]
    const query = (x: number, z: number) =>
      floorplanStakeHits(level.id, { localPosition: [x, 0, z], position })
    expect(query(-0.7, 4)).toEqual([{ targetId: walk.id, point: position }])
    expect(query(0, 7)).toEqual([{ targetId: bridge.id, point: position }])
    expect(query(3, 6)).toEqual([{ targetId: grass.id, point: position }])
    expect(query(-5, 0)).toEqual([])
  } finally {
    for (const slab of [walk, grass, bridge]) grid.handleNodeDeleted(slab.id, slab.type, level.id)
    useScene.setState(before)
  }
})

test('the two preview rows use real layout counts at both spacings without multiplying saved siblings', () => {
  const { level, walk, nodes } = scene()
  for (const spacing of [0.32, 0.44]) {
    const paths = stakePaths(nodes, walk.id, defaultBoundary, spacing)
    const [left, right] = paths.map((row) =>
      StringLightNode.parse({
        ...row,
        parentId: level.id,
        fixture: 'stake',
        quickMount: 'path',
        curve: 'straight',
        metadata: { lightDraft: true },
        spacing,
      }),
    )
    const main = { ...left!, boundary: defaultBoundary }
    const saved = { ...right!, metadata: {} }
    const geometry = (row: StringLightNode, others: StringLightNode[]) => {
      const plan = stringLightDefinition.floorplan!(row, {
        sceneNodes: nodes,
        resolve: (id: string) => nodes[id],
        siblings: others as unknown as AnyNode[],
      } as Parameters<NonNullable<typeof stringLightDefinition.floorplan>>[1])
      if (plan?.kind !== 'group') throw Error('Expected a floorplan group')
      return plan.children
        .filter((c) => c.kind === 'circle' && c.r !== 0.09)
        .map((c) => (c.kind === 'circle' ? [c.cx, c.cy] : []))
    }
    const dots = (row: StringLightNode) =>
      makeLayout(row, nodes).bulbs.map((b) => [b.position[0], b.position[2]])
    const lhs = dots(left!),
      rhs = dots(right!)
    expect(lhs.length).toBeGreaterThan(10)
    expect(lhs).toHaveLength(rhs.length)
    expect(geometry(main, [right!, saved])).toEqual([...lhs, ...rhs])
    expect(geometry(left!, [saved])).toEqual(lhs)
    expect(geometry(saved, [main])).toEqual(rhs)
  }
})
