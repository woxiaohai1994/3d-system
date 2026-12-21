import { lightObstacle } from './placement-check'
import { stringLightDefinition } from './definition'
import { type AnyNode, segmentIntersectsVolume } from '@pascal-app/core'

import { expect, test } from 'bun:test'
import {
  DoorNode,
  LevelNode,
  SlabNode,
  WallNode,
  levelPassages,
  spatialGridManager,
  useScene,
} from '@pascal-app/core'
import { makeLayout } from './layout'
import { StringLightNode, type Vec3 } from './schema'
import { divideSpan } from './light-path'
import { removeSupport } from './support-operations'
import { lightPlanDependencies } from './plan-light'

test('doorway clears only drops reaching the entrance, reacting to room, height, position and removal', () => {
  const initial = useScene.getState()
  const level = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({ parentId: level.id, start: [-4, 0], end: [4, 0], height: 3.5 })
  const door = DoorNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [4, 1.1, 0],
    height: 2.2,
    width: 1.5,
  })
  const hosts = { [level.id]: level, [wall.id]: wall }
  const light = StringLightNode.parse({
    fixture: 'curtain',
    points: [
      [-3.92, 3.36, 1.4],
      [3.92, 3.36, 1.4],
    ],
    curve: 'straight',
    dropLength: 2.84,
    parentId: level.id,
  })
  const full = makeLayout({ ...light, skipDoorways: false })
  try {
    const scene = { ...hosts, [door.id]: door }
    useScene.setState({ nodes: scene })
    expect(levelPassages(scene, level.id)).toHaveLength(1)
    expect(lightPlanDependencies(light, scene)).toContain(door.id)
    const open = makeLayout(light)
    expect(open.cable).toEqual(full.cable)
    expect(open.skippedColumns).toBe(11)
    expect(open.bulbs.every((b) => Math.abs(b.position[0]) > 0.8)).toBe(true)
    expect(makeLayout({ ...light, fixture: 'icicle', dropLength: 0.6 }).skippedColumns).toBe(0)
    expect(makeLayout({ ...light, position: [0, 0, 2] }).skippedColumns).toBe(0)
    expect(
      makeLayout(StringLightNode.parse({ ...light, parentId: LevelNode.parse({ level: 1 }).id }))
        .skippedColumns,
    ).toBe(0)
    useScene.setState({
      nodes: { ...scene, [door.id]: DoorNode.parse({ ...door, position: [2.5, 1.1, 0] }) },
    })
    const moved = makeLayout(light)
    expect(moved.bulbs.some((b) => Math.abs(b.position[0]) < 0.1)).toBe(true)
    expect(moved.bulbs.every((b) => Math.abs(b.position[0] + 1.5) > 0.8)).toBe(true)
    useScene.setState({ nodes: hosts })
    expect(makeLayout(light).bulbs).toEqual(full.bulbs)
    useScene.setState({
      nodes: { ...scene, [wall.id]: WallNode.parse({ ...wall, start: [0, -4], end: [0, 4] }) },
    })
    expect(makeLayout({ ...light, rotation: [0, -Math.PI / 2, 0] }).skippedColumns).toBe(11)
  } finally {
    useScene.setState(initial)
  }
})
test('partial raised porch, a skipped span and editing knots preserve the clearance and the top wire', () => {
  const level = LevelNode.parse({ level: 0 })
  const slab = SlabNode.parse({
    parentId: level.id,
    elevation: 0.5,
    polygon: [
      [-4, -2],
      [-0.5, -2],
      [-0.5, 2],
      [-4, 2],
    ],
  })
  const points: Vec3[] = [
    [-3, 3, 0],
    [-1, 3, 0],
    [1, 3, 0],
    [3, 3, 0],
  ]
  const light = StringLightNode.parse({
    fixture: 'curtain',
    parentId: level.id,
    points,
    curve: 'straight',
    dropLength: 4,
    skippedSpans: [1],
    floorGap: 0.14,
  })
  spatialGridManager.handleNodeCreated(slab, level.id)
  try {
    const layout = makeLayout(light)
    expect(layout.bulbs.every((b) => Math.abs(b.position[0]) >= 0.999)).toBe(true)
    const bottom = (side: number) =>
      Math.min(...layout.bulbs.filter((b) => side * b.position[0] > 0).map((b) => b.position[1]))
    expect(layout.hemHeight).toBeCloseTo(2.86)
    expect(layout.effectiveDropLength).toBeCloseTo(2.86)
    expect(makeLayout({ ...light, dropLength: 2.5 }).effectiveDropLength).toBeCloseTo(2.5)
    expect(bottom(-1)).toBeCloseTo(0.64)
    expect(bottom(1)).toBeCloseTo(0.14)
    expect(layout.length).toBeCloseTo(6)
    const split = divideSpan(light, 1)
    expect(split.skippedSpans).toEqual([1, 2])
    expect(removeSupport({ ...light, ...split }, 2).skippedSpans).toEqual([1])
    expect(divideSpan(light, 0).skippedSpans).toEqual([2])
  } finally {
    spatialGridManager.handleNodeDeleted(slab.id, slab.type, level.id)
  }
})

test('plan and obstacle volumes honor their input scene even when the live scene has no door', () => {
  const level = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({ parentId: level.id, start: [-4, 0], end: [4, 0], height: 3.5 })
  const door = DoorNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [4, 1.1, 0],
    height: 2.2,
    width: 1.5,
  })
  const light = StringLightNode.parse({
    fixture: 'curtain',
    points: [
      [-3, 3, 0.2],
      [3, 3, 0.2],
    ],
    curve: 'straight',
    dropLength: 2.6,
    parentId: level.id,
    dropSpacing: 0.15,
  })
  const hosts: Record<string, AnyNode> = {
    [level.id]: level,
    [wall.id]: wall,
    [light.id]: light as unknown as AnyNode,
  }
  const open = { ...hosts, [door.id]: door }
  const blocks = (nodes: Record<string, AnyNode>, x: number) =>
    lightObstacle(light, nodes, new Set()).some((part) =>
      segmentIntersectsVolume(part, {
        position: [x, 0, 0.2],
        dimensions: [0.6, 2, 0.5],
        rotation: [0, 0, 0],
      }),
    )
  expect(blocks(hosts, 0)).toBe(true)
  expect(blocks(open, 0)).toBe(false)
  expect(blocks(open, 2)).toBe(true)
  const plan = (nodes: Record<string, AnyNode>) => {
    const group = stringLightDefinition.floorplan!(light, {
      sceneNodes: nodes,
      resolve: (id: string) => nodes[id],
    } as Parameters<NonNullable<typeof stringLightDefinition.floorplan>>[1])
    if (group?.kind !== 'group') throw new Error('expected a floorplan group')
    return group.children.some((g) => g.kind === 'circle' && Math.abs(g.cx) < 0.3)
  }
  expect(plan(hosts)).toBe(true)
  expect(plan(open)).toBe(false)
})

test('even, wave, alternating and icicle drops share station spacing and keep each top mount', () => {
  const light = StringLightNode.parse({
    fixture: 'icicle',
    points: [
      [0, 3, 0],
      [2, 3, 0],
    ],
    curve: 'straight',
    dropSpacing: 0.25,
    dropLength: 1,
  })
  for (const [hemStyle, bottom] of [
    ['even', [2, 2, 2]],
    ['wave', [2.42, 2.35, 2.2]],
    ['alternating', [2, 2.44, 2]],
    ['icicle', [2.36, 2, 2.58]],
  ] as const) {
    const layout = makeLayout({ ...light, hemStyle })
    const ends = layout.bulbs.filter((b) => b.weight === 1)
    expect(ends).toHaveLength(9)
    bottom.forEach((y, i) => {
      expect(ends[i]!.position[1]).toBeCloseTo(y)
      expect(ends[i]!.position[0]).toBeCloseTo(i * 0.25)
    })
  }
})
