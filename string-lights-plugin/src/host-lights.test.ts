import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  LevelNode,
  SiteNode,
  WallNode,
  useScene,
} from '@pascal-app/core'
import { batchShape } from './batch-shape'
import { changeLayouts } from './commands'
import { installedLights, hostForSelection } from './installed'
import { buildCable } from './layout'
import { batchLighting, lockLights } from './light-layers'
import { straightForm } from './line-form'
import { StringLightNode } from './schema'

const site = SiteNode.parse({})
const building = BuildingNode.parse({ parentId: site.id })
const level = LevelNode.parse({ parentId: building.id })
const wall = WallNode.parse({ parentId: level.id, start: [0, 0], end: [4, 0] })
const other = WallNode.parse({ parentId: level.id, start: [0, 2], end: [4, 2] })
const strand = (targets: string[], z: number) =>
  StringLightNode.parse({
    parentId: level.id,
    surfaceTargets: targets,
    curve: 'straight',
    points: [
      [0, 2, z],
      [4, 2, z],
    ],
    colors: ['#112233'],
    spacing: 0.2,
    lineForm: { ...straightForm, from: 0.05 * z, to: 1 - 0.08 * z, snap: false },
  })
const a = strand([wall.id], 1)
const shared = strand([other.id, wall.id], 2)
const b = strand([other.id], 3)
const nodes = Object.fromEntries(
  [site, building, level, wall, other, a, b, shared].map((n) => [n.id, n]),
) as Record<AnyNodeId, AnyNode>

test('the selected host stays the scope when switching from all to a shared span', () => {
  const index = installedLights(nodes)
  expect(hostForSelection(index, [wall.id], '')).toBe(wall.id)
  expect(hostForSelection(index, [a.id, shared.id], other.id)).toBe(wall.id)
  expect(hostForSelection(index, [shared.id], wall.id)).toBe(wall.id)
  expect(hostForSelection(index, [shared.id], other.id)).toBe(other.id)
  expect(hostForSelection(index, [a.id, b.id], wall.id)).toBeUndefined()
  expect(index.byHost.get(wall.id)).toEqual([a, shared])
})

test('batch shape and density retain separate trim ranges and one undo restores all selected shapes', () => {
  const initial = useScene.getState(),
    before = globalThis.requestAnimationFrame,
    cancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  try {
    useScene.setState({ nodes, rootNodeIds: [site.id], readOnly: false })
    useScene.temporal.getState().clear()
    const onWall = () => installedLights(useScene.getState().nodes).byHost.get(wall.id)!
    changeLayouts(onWall(), (n) => batchShape(n, { kind: 'wave' }))
    for (const n of onWall()) {
      const src = n.id === a.id ? a : shared
      expect(n.lineForm).toEqual({ ...src.lineForm!, kind: 'wave' })
      expect(buildCable(n)[0]).toEqual(buildCable(src)[0]!)
      expect(buildCable(n).at(-1)).toEqual(buildCable(src).at(-1))
    }
    useScene.temporal.getState().undo()
    expect(onWall()).toEqual([a, shared])
    lockLights([shared], true)
    changeLayouts(onWall(), (n) => batchShape(n, { kind: 'drape' }))
    changeLayouts(onWall(), () => ({ spacing: 0.17, distribution: 'spacing' }))
    batchLighting(onWall(), { colors: ['#ffffff'] })
    expect(onWall().map((l) => [l.lineForm?.kind, l.spacing, l.colors[0]])).toEqual([
      ['drape', 0.17, '#ffffff'],
      ['straight', 0.2, '#112233'],
    ])
    expect(installedLights(useScene.getState().nodes).all.find((l) => l.id === b.id)).toEqual(b)
  } finally {
    useScene.setState(initial)
    useScene.temporal.getState().clear()
    globalThis.requestAnimationFrame = before
    globalThis.cancelAnimationFrame = cancel
  }
})

test('changing the profile pins hand-placed intermediate supports and preserves endpoints', () => {
  const light = StringLightNode.parse({
    ...a,
    points: [
      [0, 2, 1],
      [1.3, 2.02, 1],
      [4, 2, 1],
    ],
    lineForm: undefined,
  })
  for (const kind of ['wave', 'swag', 'zigzag', 'drape', 'straight'] as const) {
    const n = { ...light, ...batchShape(light, { kind }) }
    expect(n.points).toEqual(light.points)
    const cable = buildCable(n)
    for (const point of light.points)
      expect(cable.some((p) => p.every((v, i) => Math.abs(v - point[i]!) < 1e-6))).toBeTrue()
  }
})
