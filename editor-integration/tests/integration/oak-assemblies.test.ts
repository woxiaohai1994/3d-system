import { afterAll, beforeAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AnyNodeDefinition,
  type AnyNodeId,
  nodeRegistry,
  registerNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { planLightContext } from '../../../string-lights-plugin/src/plan-light'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import { placeAssembly, positionAssembly } from '../../apps/editor/lib/assemblies'
import { assemblyPayload, validateAssembly } from '../../apps/editor/lib/assembly-schema'
import { oakAssembly, oakScenes } from '../../apps/editor/lib/backlot/oak-scenes'
import { replaceComponent } from '../../apps/editor/lib/backlot/replace-component'
import { apiGraphSchema } from '../../apps/editor/lib/graph-schema'
import { builtinRecords } from '../../apps/editor/lib/model-assets/builtins'

const original = useScene.getState()
const restore = nodeRegistry._snapshot()
const raf = globalThis.requestAnimationFrame,
  cancel = globalThis.cancelAnimationFrame
beforeAll(() => {
  globalThis.requestAnimationFrame = (cb) => {
    cb(0)
    return 0
  }
  globalThis.cancelAnimationFrame = () => {}
  for (const def of [
    ...(builtinPlugin.nodes ?? []),
    stringLightDefinition as unknown as AnyNodeDefinition,
  ])
    if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(() => {
  globalThis.requestAnimationFrame = raf
  globalThis.cancelAnimationFrame = cancel
  useScene.setState(original)
  useScene.temporal.getState().clear()
  restore()
})
const load = (key: string) =>
  oakAssembly(
    key,
    JSON.parse(
      readFileSync(
        join(import.meta.dir, '../../apps/editor/public/backlot/oak/parts', `${key}.json`),
        'utf8',
      ),
    ),
    builtinRecords,
  )
test('all imported sets are complete standalone assemblies with editable nodes', () => {
  expect(oakScenes).toHaveLength(50)
  let installed = 0
  for (const { key } of oakScenes) {
    const assembly = load(key)
    const nodes = Object.values(assembly.nodes)
    expect(nodes.filter((n) => n.type === 'item').length).toBeGreaterThan(1)
    expect(nodes.some((n) => n.type === 'item' && n.asset.id === `oak-${key}`)).toBe(false)
    for (const node of nodes) {
      if (node.type === 'item') {
        expect(node.name).toMatch(/^[\p{Script=Han}]+$/u)
        expect(node.name).toBe(node.asset.name)
      }
    }
    validateAssembly(assembly)
    const data = JSON.parse(JSON.stringify(assembly))
    assemblyPayload.parse({ name: key, graph: data })
    const copy = positionAssembly(data, { x: 10, z: -4, degrees: 35 })
    validateAssembly(copy)
    for (const n of Object.values(copy.nodes) as unknown[]) {
      if (!isStringLight(n)) continue
      installed++
      expect(n.anchors.length).toBe(n.points.length)
      for (const a of n.anchors) expect(Object.hasOwn(copy.nodes, a.nodeId)).toBe(true)
    }
    expect(Object.keys(copy.nodes).some((k) => Object.hasOwn(assembly.nodes, k))).toBe(false)
  }
  expect(installed).toBe(72)
}, 90000)
test('two copies preserve independent lights, table contents, and history', () => {
  const a = load('L01')
  const scene = SiteNode.parse({
    polygon: {
      type: 'polygon',
      points: [
        [-80, -80],
        [80, -80],
        [80, 80],
        [-80, 80],
      ],
    },
  })
  useScene.setState({ nodes: { [scene.id]: scene }, rootNodeIds: [scene.id], readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  placeAssembly(a, { x: 0, z: 0, degrees: 0 })
  placeAssembly(a, { x: 18, z: 6, degrees: 90 })
  const graph = useScene.getState()
  const all = Object.values(graph.nodes)
  const lights = (all as unknown[]).filter(isStringLight)
  expect(lights).toHaveLength(22)
  for (const light of lights) expect(light.anchors.length).toBeGreaterThan(0)
  const tables = all.filter((n) => n.type === 'item' && n.asset.id === 'oak-F01')
  expect(tables).toHaveLength(2)
  for (const table of tables)
    if (table.type === 'item') expect(table.children.length).toBeGreaterThan(0)
  apiGraphSchema.parse(
    JSON.parse(JSON.stringify({ nodes: graph.nodes, rootNodeIds: graph.rootNodeIds })),
  )
  history.undo()
  expect(Object.values(useScene.getState().nodes).filter(isStringLight)).toHaveLength(11)
}, 30000)

test('substituting one wedding chair survives graph validation and undo', () => {
  const assembly = load('W01')
  useScene.setState({ nodes: assembly.nodes, rootNodeIds: assembly.rootNodeIds, readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  const chairs = () =>
    Object.values(useScene.getState().nodes).filter(
      (n) => n.type === 'item' && n.asset.id === 'oak-WG02',
    )
  expect(chairs()).toHaveLength(30)
  const target = chairs()[0]!
  const stool = builtinRecords.find((r) => r.id === 'oak-F03')!
  replaceComponent(useScene.getState(), target.id, stool)
  expect(chairs()).toHaveLength(29)
  const node = useScene.getState().nodes[target.id]
  expect(node).toMatchObject({ id: target.id, parentId: target.parentId, asset: { id: 'oak-F03' } })
  expect(useScene.temporal.getState().pastStates).toHaveLength(1)
  const graph = { nodes: useScene.getState().nodes, rootNodeIds: assembly.rootNodeIds }
  assemblyPayload.parse({ name: '婚礼', graph: JSON.parse(JSON.stringify(graph)) })
  history.undo()
  expect(chairs()).toHaveLength(30)
})

test('a wedding canopy span follows only the post that moved', () => {
  const { nodes } = positionAssembly(load('W02'), { x: 4, z: 7, degrees: 30 })
  const light = (Object.values(nodes) as unknown[])
    .filter(isStringLight)
    .find((n) => n.name === '上方弧线')!
  const host = nodes[light.anchors[0]!.nodeId as AnyNodeId]
  if (host?.type !== 'item') throw Error('Missing pole')
  const read = () => planLightContext(light, (id) => nodes[id as AnyNodeId], nodes).points!(light)
  const before = read()
  host.position[1] += 0.4
  const after = read()
  expect(after[0]![1] - before[0]![1]).toBeCloseTo(0.4, 5)
  expect(after[1]![1]).toBeCloseTo(before[1]![1], 5)
})
