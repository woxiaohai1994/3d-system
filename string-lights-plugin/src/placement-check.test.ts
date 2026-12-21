import { afterEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  LevelNode,
  nodeRegistry,
  registerNode,
  sceneRegistry,
  spatialGridManager,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { validateSurfaceSupport } from '@pascal-app/editor/surfaces'
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { checkLightChange, commitLight } from './commands'
import { stringLightDefinition } from './definition'
import { buildLightGeometry, geometryKey } from './geometry'
import { makeLayout } from './layout'
import { assertLightLayout } from './placement-check'
import { layoutOnHost } from './quick-layout'
import { StringLightNode } from './schema'
import { lightExclusionIds, lightSurfaceScope } from './surface-scope'

const original = useScene.getState()
const level = LevelNode.parse({ level: 1 })
const wall = WallNode.parse({
  parentId: level.id,
  start: [0, 0],
  end: [5, 0],
  height: 3.2,
  thickness: 0.2,
})
const win = WindowNode.parse({
  parentId: wall.id,
  wallId: wall.id,
  position: [2, 1.6, 0],
  width: 1.6,
  height: 1.8,
})
const base = { [level.id]: level, [wall.id]: wall, [win.id]: win }
const run = StringLightNode.parse({ ...layoutOnHost(base, win.id), parentId: level.id })
const nodes = { ...base, [run.id]: run as unknown as AnyNode }
afterEach(() => {
  sceneRegistry.nodes.delete(level.id)
  sceneRegistry.nodes.delete(wall.id)
  sceneRegistry.nodes.delete(run.id)
  useScene.setState(original)
  useScene.temporal.getState().clear()
})

test('icicles can share a frame with another string and survive a partial wall intersection', () => {
  useScene.setState({ nodes })
  const top = layoutOnHost(base, win.id, true, 0, undefined, undefined, undefined, {
    range: 'top',
    clip: false,
    side: 1,
  })
  const next = StringLightNode.parse({
    ...top,
    parentId: level.id,
    fixture: 'icicle',
    orientation: 'down',
  })
  const group = new Group()
  const geometry = buildLightGeometry(run)
  const obstruction = new Mesh(new BoxGeometry(0.1, 1, 0.4), new MeshBasicMaterial())
  group.add(geometry.group)
  sceneRegistry.nodes.set(level.id, group)
  sceneRegistry.nodes.set(run.id, geometry.group)
  try {
    expect(lightExclusionIds()).toContain(run.id)
    expect(() => assertLightLayout(next)).not.toThrow()
    expect(lightSurfaceScope(next, level.id).excludeIds).toBe(lightExclusionIds())
    const { bulbs } = makeLayout(next)
    expect(bulbs.length).toBeGreaterThan(1)
    obstruction.position.fromArray(bulbs[Math.floor(bulbs.length / 2)]!.mount)
    group.add(obstruction)
    sceneRegistry.nodes.set(wall.id, obstruction)
    const bounds = new Box3().setFromObject(obstruction)
    const inside = bulbs.filter((b) => bounds.containsPoint(new Vector3(...b.mount)))
    expect(inside.length).toBeGreaterThan(0)
    expect(inside.length).toBeLessThan(bulbs.length)
    const installed = commitLight(next, level.id)
    expect(installed.points).toEqual(next.points)
    expect(makeLayout(installed).bulbs).toHaveLength(bulbs.length)
    useScene.setState({ nodes: base })
    expect(lightExclusionIds()).toEqual([])
  } finally {
    geometry.dispose()
    obstruction.geometry.dispose()
    obstruction.material.dispose()
  }
})

test('native wall placement still sees light obstacles and wall bounds independently of light placement', () => {
  const restore = nodeRegistry._snapshot()
  if (!nodeRegistry.get(stringLightDefinition.kind))
    registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
  const points = [
    [1, 1.4, 0.105],
    [3, 1.4, 0.105],
  ]
  const old = StringLightNode.parse({ parentId: level.id, points, curve: 'straight' })
  const next = StringLightNode.parse({
    ...old,
    id: undefined,
    anchors: points.map((p, index) => ({
      nodeId: wall.id,
      index,
      localPosition: p,
      referencePosition: p,
    })),
  })
  useScene.setState({
    nodes: { [level.id]: level, [wall.id]: wall, [old.id]: old as unknown as AnyNode },
  })
  sceneRegistry.nodes.set(level.id, new Group())
  try {
    spatialGridManager.handleNodeCreated(wall, level.id)
    expect(validateSurfaceSupport(level.id, wall.id, [1, 1.4, 0.105], 0.005).conflictIds).toContain(
      old.id,
    )
    expect(() => assertLightLayout(next)).not.toThrow()
    expect(validateSurfaceSupport(level.id, wall.id, [1, 8, 0.105], 0.005).valid).toBe(false)
    const installed = commitLight(next, level.id)
    expect(installed.anchors.every((anchor) => anchor.nodeId === wall.id)).toBe(true)
  } finally {
    spatialGridManager.handleNodeDeleted(wall.id, wall.type, level.id)
    restore()
  }
})

test('empty paths, missing levels and curtains with no visible drops never enter the scene', () => {
  useScene.setState({ nodes: base })
  const before = useScene.getState().nodes
  const duplicate = [
    [1, 2, 3],
    [1, 2, 3],
  ]
  expect(() => assertLightLayout(StringLightNode.parse({ points: duplicate }))).toThrow('路径')
  expect(() => commitLight({ points: duplicate }, level.id)).toThrow('路径')
  expect(() => commitLight(run, 'level_deleted')).toThrow('楼层')
  expect(() =>
    commitLight(
      {
        fixture: 'curtain',
        curve: 'straight',
        points: [
          [0, 0, 0],
          [2, 0, 0],
        ],
      },
      level.id,
    ),
  ).toThrow('垂挂')
  expect(useScene.getState().nodes).toBe(before)
})

test('lighting edits preserve saved anchor order and never enumerate the scene or query geometry', () => {
  const lamp = StringLightNode.parse({ ...run, missingSupports: [0] })
  lamp.anchors = lamp.anchors.map(({ normal, ...anchor }) => ({
    normal: normal ?? [0, 0, 1],
    ...anchor,
    attachment: { nodeId: win.id, kind: 'frame', parameters: {} },
  }))
  const saved = geometryKey(lamp)
  let scans = 0
  const tracked = new Proxy(
    { ...nodes, [lamp.id]: lamp as unknown as AnyNode },
    {
      ownKeys: (target) => {
        scans++
        return Reflect.ownKeys(target)
      },
    },
  )
  useScene.setState({ nodes: tracked })
  let probes = 0
  const group = new Group()
  group.updateWorldMatrix = () => {
    probes++
  }
  sceneRegistry.nodes.set(level.id, group)
  scans = 0
  for (const patch of [
    { colors: ['#ff8877'] },
    { effect: 'twinkle', effectSpeed: 2 },
    { brightness: 0.5 },
    {},
  ]) {
    const { node } = checkLightChange(lamp.id, patch)
    expect(node).toMatchObject(patch)
    expect(node.anchors).toBe(lamp.anchors)
    expect(node.points).toBe(lamp.points)
    expect(node.missingSupports).toEqual([0])
    expect(geometryKey(node)).toBe(saved)
  }
  expect(checkLightChange(lamp.id, { colorRule: 'random' }).node.colorRule).toBe('random')
  expect(() => checkLightChange(lamp.id, { colors: [] })).toThrow()
  expect(() => checkLightChange(lamp.id, { effect: 'invalid' })).toThrow()
  expect(scans).toBe(0)
  expect(probes).toBe(0)
  expect(() =>
    checkLightChange(lamp.id, {
      colors: ['#ff2233'],
      points: [
        [1, 0, 0],
        [1, 0, 0],
      ],
    }),
  ).toThrow('路径')
  const mixed = { colors: ['#ff2233'], spacing: 0.22, position: [0, 0.1, 0] }
  const changed = checkLightChange(lamp.id, mixed).node
  expect(changed).toMatchObject(mixed)
  expect(geometryKey(changed)).not.toBe(saved)
})
