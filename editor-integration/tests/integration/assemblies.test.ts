import { afterAll, beforeAll, expect, test } from 'bun:test'
import {
  type AnyNodeDefinition,
  nodeRegistry,
  registerNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import {
  type Assembly,
  collectAssembly,
  placeAssembly,
  positionAssembly,
} from '../../apps/editor/lib/assemblies'
import { assemblyPayload, validateAssembly } from '../../apps/editor/lib/assembly-schema'
import { buildHomes } from '../../apps/editor/lib/backlot/build'
import { makePlan } from '../../apps/editor/lib/backlot/catalog'
import { apiGraphSchema } from '../../apps/editor/lib/graph-schema'

const raf = globalThis.requestAnimationFrame,
  cancel = globalThis.cancelAnimationFrame
let restore: () => void
const before = useScene.getState()
beforeAll(() => {
  globalThis.requestAnimationFrame = (callback) => {
    callback(0)
    return 0
  }
  globalThis.cancelAnimationFrame = () => {}
  restore = nodeRegistry._snapshot()
  for (const def of [
    ...(builtinPlugin.nodes ?? []),
    stringLightDefinition as unknown as AnyNodeDefinition,
  ])
    if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(() => {
  globalThis.requestAnimationFrame = raf
  globalThis.cancelAnimationFrame = cancel
  useScene.setState(before)
  useScene.temporal.getState().clear()
  restore()
})

test('placing the same asset twice is independent, undoable and does not replace the site', () => {
  const graph = buildHomes(makePlan('oak')) as unknown as Assembly
  const root = Object.values(graph.nodes).find((n) => n.type === 'building')!
  const asset = collectAssembly(graph, [root.id])
  const json = JSON.stringify(asset)
  expect(assemblyPayload.safeParse({ name: 'Oak', graph: JSON.parse(json) }).success).toBe(true)
  const site = SiteNode.parse({
    name: 'untouched',
    metadata: { custom: 'keep' },
    polygon: {
      type: 'polygon',
      points: [
        [-60, -45],
        [60, -45],
        [60, 45],
        [-60, 45],
      ],
    },
  })
  useScene.setState({ nodes: { [site.id]: site }, rootNodeIds: [site.id], readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  const [a] = placeAssembly(asset, { x: -15, z: 0, degrees: 0 })
  const [b] = placeAssembly(asset, { x: 15, z: 2, degrees: 90 })
  expect(useScene.temporal.getState().pastStates.length).toBe(2)
  expect(useScene.getState().nodes[site.id]?.metadata).toEqual(site.metadata)
  expect(a).not.toBe(b)
  history.undo()
  expect(useScene.getState().nodes[a!]).toBeDefined()
  expect(useScene.getState().nodes[b!]).toBeUndefined()
  history.redo()
  const scene = useScene.getState()
  expect(scene.nodes[b!]).toBeDefined()
  expect(Object.values(scene.nodes).some(isStringLight)).toBe(false)
  expect(JSON.stringify(asset)).toBe(json)
  const { nodes, rootNodeIds } = useScene.getState()
  expect(apiGraphSchema.safeParse(JSON.parse(JSON.stringify({ nodes, rootNodeIds }))).success).toBe(
    true,
  )
  useScene.setState({ readOnly: true })
  expect(() => placeAssembly(asset, { x: 1, z: 1, degrees: 0 })).toThrow()
  useScene.setState({ readOnly: false })
})
test('selected column copies independently and missing references are rejected', () => {
  const source = buildHomes(makePlan('street')) as unknown as Assembly
  const post = Object.values(source.nodes).find((n) => n.type === 'column')!
  const asset = collectAssembly(source, [post.id])
  const copy = positionAssembly(asset, { x: 1, z: 2, degrees: 90 })
  expect(Object.values(copy.nodes).some(isStringLight)).toBe(false)
  const root = copy.nodes[copy.rootNodeIds[0]!]!
  const column = Object.values(copy.nodes).find((n) => n.type === 'column')!
  if (root.type !== 'building') throw new Error('missing building')
  expect(root.position[0] + column.position[2]).toBeCloseTo(1)
  expect(root.position[2] - column.position[0]).toBeCloseTo(2)
  expect(column.id).not.toBe(post.id)
  expect(() => validateAssembly(copy)).not.toThrow()
  delete copy.nodes[column.id]
  expect(() => validateAssembly(copy)).toThrow()
})
test('rotating a street keeps lot spacing and assigns isolated materials', () => {
  const source = buildHomes(makePlan('street')) as unknown as Assembly
  const ids = Object.values(source.nodes)
    .filter((n) => n.type === 'building')
    .map((n) => n.id)
  const wall = Object.values(source.nodes).find((n) => n.type === 'wall')!
  Object.assign(wall, { slots: { exterior: 'scene:mat_example' } })
  source.materials = {
    mat_example: { id: 'mat_example', name: 'sample', material: { preset: 'custom' } },
  }
  const asset = collectAssembly(source, ids)
  const copy = positionAssembly(asset, { x: 10, z: 9, degrees: 90 })
  const positions = Object.values(copy.nodes)
    .filter((n) => n.type === 'building')
    .map((b) => b.position)
  expect(positions.every((p) => Math.abs(p[0] - 10) < 1e-6)).toBe(true)
  expect(positions.map((p) => p[2]).sort((a, b) => a - b)).toEqual([-13, 9, 31])
  const [material] = Object.keys(copy.materials!)
  expect(material).not.toBe('mat_example')
  expect(JSON.stringify(copy.nodes)).toContain('scene:' + material)
  expect(JSON.stringify(copy.nodes)).not.toContain('scene:mat_example')
})
