import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  type AnyNodeId,
  ItemNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  useScene,
} from '@pascal-app/core'
import { cloneSceneGraph } from '@pascal-app/core/clone-scene-graph'
import { Euler, Vector3 } from 'three'
import { captureLightAttachments } from './attachment'
import { stringLightDefinition } from './definition'
import { makeLayout } from './layout'
import { zoneLayout, type LightZone } from './light-zones'
import { lightMoveCenter } from './move-handles'
import { planLightContext, snapshotPlanLightSupports } from './plan-light'
import { liveLightContext, resolveLightNode } from './resolved-light'
import { StringLightNode, isStringLight, type Vec3 } from './schema'

const level = LevelNode.parse({ level: 0 })
const host = ItemNode.parse({
  parentId: level.id,
  position: [1, 0, 2],
  asset: { id: 'tree', name: 'Tree', category: 'decor', thumbnail: '', src: '/tree.glb' },
})
const trunk: LightZone = {
  id: 'trunk',
  label: '树干',
  rule: 'wrap',
  origin: [0.4, 0.2, 0.1],
  height: 2.4,
  radius: 0.18,
  turns: 4,
}
const crown: LightZone = {
  id: 'crown',
  label: '树冠',
  rule: 'scatter',
  origin: [0.35, 2.1, 0.1],
  region: [2, 1.5, 1.2],
  count: 24,
}
const nodes = { [level.id]: level, [host.id]: host }
function create(zone: LightZone) {
  const fixture = zone.rule === 'clip' || zone.rule === 'stake' ? zone.rule : 'strand'
  return StringLightNode.parse({ ...zoneLayout(nodes, host.id, zone), parentId: level.id, fixture })
}
function mount(lights: StringLightNode[]) {
  const state: Record<string, AnyNode> = {
    [host.id]: host,
    [level.id]: {
      ...level,
      children: [host.id, ...lights.map((l) => l.id)] as typeof level.children,
    },
  }
  for (const l of lights) state[l.id] = l as unknown as AnyNode
  useScene.setState({
    nodes: state,
    rootNodeIds: [level.id],
    readOnly: false,
    dirtyNodes: new Set(),
  })
  useScene.temporal.getState().resume()
  useScene.temporal.getState().clear()
}
const original = useScene.getState()
let restore: () => void
beforeEach(() => {
  restore = nodeRegistry._snapshot()
  if (!nodeRegistry.get(stringLightDefinition.kind))
    registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
})
afterEach(() => {
  useScene.setState(original)
  useScene.temporal.getState().clear()
  restore()
})
function positions(light: StringLightNode) {
  const world = (v: Vec3) =>
    new Vector3(...v).applyEuler(new Euler(...light.rotation)).add(new Vector3(...light.position))
  return [world(lightMoveCenter(light)), ...makeLayout(light).bulbs.map((b) => world(b.position))]
}
function expectPositions(light: StringLightNode, expected: Vector3[]) {
  const actual = positions(light)
  expect(actual.length).toBeGreaterThan(2)
  expect(actual).toHaveLength(expected.length)
  expect(Math.max(...actual.map((v, i) => v.distanceTo(expected[i]!)))).toBeLessThan(1e-5)
}
test('crown and offset trunk rotate with one host, without drift after snapshot and reload', () => {
  const lights = [trunk, crown].map((zone) => captureLightAttachments(create(zone), nodes))
  mount(lights)
  const position: Vec3 = [5, 0.4, -1]
  const rotation: Vec3 = [0, Math.PI / 2, 0]
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  try {
    let flush: FrameRequestCallback | undefined
    globalThis.requestAnimationFrame = (fn) => {
      flush = fn
      return 1
    }
    globalThis.cancelAnimationFrame = () => {
      flush = undefined
    }
    useScene.getState().updateNode(host.id, { position, rotation })
    flush?.(0)
  } finally {
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
  }
  const moved = useScene.getState().nodes
  const read = (id: string) => moved[id as AnyNodeId]
  for (const light of lights) {
    expect(light.scatterAttachment?.nodeId).toBe(host.id)
    const expected = positions(light).map((v) =>
      v
        .sub(new Vector3(...host.position))
        .applyEuler(new Euler(...rotation))
        .add(new Vector3(...position)),
    )
    expectPositions(resolveLightNode(light, liveLightContext()).node, expected)
    let current = StringLightNode.parse(read(light.id))
    for (let i = 0; i < 2; i++) {
      current = StringLightNode.parse(JSON.parse(JSON.stringify(current)))
      expectPositions(
        resolveLightNode(current, planLightContext(current, read, moved)).node,
        expected,
      )
      current = snapshotPlanLightSupports(current, read, moved)
    }
    expectPositions(current, expected)
  }
})
test('older wraps follow the saved axis origin before and after capture', () => {
  const light = create(trunk)
  const current = {
    ...nodes,
    [host.id]: { ...host, position: [1.41, 0, 2] as Vec3 },
    [light.id]: light as unknown as AnyNode,
  }
  const expected = positions(light).map((v) => v.add(new Vector3(0.41, 0, 0)))
  for (const l of [light, captureLightAttachments(light, current)])
    expectPositions(
      resolveLightNode(
        l,
        planLightContext(l, (id) => current[id], current),
      ).node,
      expected,
    )
})
test('host deletion, undo and redo cover all five zone rules independently of quick mounts', () => {
  const routes = (['attach', 'clip', 'stake'] as const).map(
    (rule): LightZone => ({
      id: rule,
      label: rule,
      rule,
      points: [
        [0, 0, 0],
        [2, 0, 0],
      ],
    }),
  )
  const lights = [trunk, crown, ...routes].map((zone) =>
    captureLightAttachments(create(zone), nodes),
  )
  const independent = StringLightNode.parse({ parentId: level.id })
  mount([...lights, independent])
  const read = (l: StringLightNode) => useScene.getState().nodes[l.id as AnyNodeId]
  useScene.getState().deleteNode(host.id)
  for (const light of lights) expect(read(light)).toBeUndefined()
  expect(read(independent)).toBeDefined()
  useScene.temporal.getState().undo()
  for (const light of lights) expect(read(light)).toEqual(light as unknown as AnyNode)
  useScene.temporal.getState().redo()
  for (const light of lights) expect(read(light)).toBeUndefined()
})

test('a copied zone belongs to the copied host and detaches when copied to another level alone', () => {
  const lights = [trunk, crown].map((zone) => captureLightAttachments(create(zone), nodes))
  mount(lights)
  const { nodes: original, rootNodeIds } = useScene.getState()
  const copy = cloneSceneGraph({ nodes: original, rootNodeIds })
  const hostCopy = Object.values(copy.nodes).find((node) => node.type === 'item')!
  expect(hostCopy.id).not.toBe(host.id)
  const detached = { ...original }
  delete detached[host.id]
  detached[level.id] = {
    ...level,
    children: lights.map((l) => l.id) as unknown as typeof level.children,
  }
  const standalone = cloneSceneGraph({ nodes: detached, rootNodeIds })
  const copiedLights = (input: typeof copy) =>
    (Object.values(input.nodes) as unknown[]).filter(isStringLight)
  expect(copiedLights(copy)).toHaveLength(2)
  for (const light of copiedLights(copy)) {
    expect(light.lightZone?.rule).toBe(light.mode === 'wrap' ? 'wrap' : 'scatter')
    expect(light.scatterAttachment?.nodeId).toBe(hostCopy.id)
    expect(light.surfaceTargets).toEqual([hostCopy.id])
    for (const anchor of light.anchors) expect(anchor.nodeId).toBe(hostCopy.id)
  }
  expect(copiedLights(standalone)).toHaveLength(2)
  for (const light of copiedLights(standalone)) {
    expect(light.surfaceTargets).toEqual([])
    expect(light.anchors).toEqual([])
    expect(light.scatterAttachment).toBeNull()
    expect(light.lightZone).toBeUndefined()
  }
})
