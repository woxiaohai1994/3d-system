import {
  LevelNode,
  WallNode,
  CeilingNode,
  spatialGridManager as grid,
  registerNode,
  nodeRegistry,
  useScene,
} from '@pascal-app/core'
import { stringLightDefinition } from './definition'
import { StringLightNode } from './schema'
import { expect, test } from 'bun:test'
import type { AnyNode, AnyNodeDefinition } from '@pascal-app/core'
test('native grid respects hung lights in floor, wall and ceiling placement', () => {
  const before = useScene.getState()
  const lv = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({
    parentId: lv.id,
    start: [-4, 0],
    end: [4, 0],
    height: 3,
    thickness: 0.2,
  })
  const ceiling = CeilingNode.parse({
    parentId: lv.id,
    height: 3,
    polygon: [
      [-5, -5],
      [5, -5],
      [5, 5],
      [-5, 5],
    ],
  })
  if (!nodeRegistry.get(stringLightDefinition.kind))
    registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
  const light = StringLightNode.parse({
    parentId: lv.id,
    curve: 'straight',
    points: [
      [-2, 2.2, 0.16],
      [2, 2.2, 0.16],
    ],
  })
  const nodes = Object.fromEntries([lv, wall, ceiling, light].map((n) => [n.id, n]))
  try {
    useScene.setState({ nodes: nodes as unknown as Record<string, AnyNode> })
    grid.handleNodeCreated(wall, lv.id)
    grid.handleNodeCreated(ceiling, lv.id)
    const check = (name: string, v: { valid: boolean }, valid: boolean) =>
      expect(v.valid, name).toBe(valid)
    check('chair below', grid.canPlaceOnFloor(lv.id, [0, 0, 0.16], [0.6, 1, 0.6], [0, 0, 0]), true)
    check(
      'tall cabinet',
      grid.canPlaceOnFloor(lv.id, [0, 0, 0.16], [0.6, 2.3, 0.6], [0, 0, 0]),
      false,
    )
    check(
      'tall cabinet to the side',
      grid.canPlaceOnFloor(lv.id, [0, 0, 2.5], [0.6, 2.3, 0.6], [0, 0, 0]),
      true,
    )
    check(
      'rotated tall cabinet',
      grid.canPlaceOnFloor(lv.id, [0, 0, 1], [2, 2.3, 0.1], [0, Math.PI / 2, 0]),
      false,
    )
    check(
      'wall object',
      grid.canPlaceOnWall(lv.id, wall.id, 4, 2, [0.5, 0.6, 0.2], 'wall-side', 'front'),
      false,
    )
    check(
      'back side',
      grid.canPlaceOnWall(lv.id, wall.id, 4, 2, [0.5, 0.6, 0.2], 'wall-side', 'back'),
      true,
    )
    check(
      'hanging from ceiling',
      grid.canPlaceOnCeiling(ceiling.id, [0, 0, 0.16], [0.4, 0.95, 0.4], [0, 0, 0]),
      false,
    )
    check(
      'short ceiling mount',
      grid.canPlaceOnCeiling(ceiling.id, [0, 0, 0.16], [0.4, 0.3, 0.4], [0, 0, 0]),
      true,
    )
  } finally {
    grid.handleNodeDeleted(wall.id, wall.type, lv.id)
    grid.handleNodeDeleted(ceiling.id, ceiling.type, lv.id)
    useScene.setState(before)
  }
})
