import { afterAll, beforeAll, expect, test } from 'bun:test'
import {
  type AnyNodeDefinition,
  type AnyNodeId,
  nodeRegistry,
  registerNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { updateLights } from '../../../string-lights-plugin/src/commands'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { bulbEmitters } from '../../../string-lights-plugin/src/emitters'
import { buildLightGeometry } from '../../../string-lights-plugin/src/geometry'
import { makeLayout } from '../../../string-lights-plugin/src/layout'
import oak from '../../apps/editor/lib/backlot/oak7.json'
import { groupsFor } from '../../../string-lights-plugin/src/groups'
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
import { upgradeHomes } from '../../apps/editor/lib/backlot/edit'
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

test('old plan becomes per-building settings without modifying input; repeated loads are stable', () => {
  const old = buildHomes(makePlan('oak'))
  const site = old.nodes[old.rootNodeIds[0]!]!
  const plan = makePlan('oak')
  plan.lots[0]!.washAngle = 78
  site.metadata = { backlot: plan }
  for (const n of Object.values(old.nodes))
    if (n !== site)
      n.metadata = { maple: { lot: 0, ...(n.metadata.assemblyPart ?? n.metadata.lighting ?? {}) } }
  const upgraded = upgradeHomes(old)
  expect(site.metadata.backlot).toBe(plan)
  expect(upgraded.nodes[site.id]!.metadata.backlot).toBeUndefined()
  expect(upgraded.nodes[site.children![0]!]!.metadata.wallWash).toMatchObject({ angle: 78 })
  expect(upgradeHomes(upgraded)).toBe(upgraded)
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
  const left = groupsFor(scene.nodes, a).get('eave')!,
    right = groupsFor(scene.nodes, b).get('eave')!
  expect(left.length).toBeGreaterThan(0)
  expect(left.length).toBe(right.length)
  const old = right[0]!.brightness
  const first = left[0]!
  expect(() => updateLights([first.id, 'missing'], { brightness: 8 })).toThrow()
  expect(useScene.getState().nodes[first.id as AnyNodeId] as unknown).toEqual(first)
  updateLights(
    left.map((l) => l.id),
    { brightness: 8 },
  )
  for (const l of left)
    expect(useScene.getState().nodes[l.id as AnyNodeId]).toMatchObject({
      brightness: 8,
      bulbSize: l.bulbSize,
      colors: l.colors,
    })
  expect(useScene.getState().nodes[right[0]!.id as AnyNodeId]).toMatchObject({ brightness: old })
  expect(JSON.stringify(asset)).toBe(json)
  const { nodes, rootNodeIds } = useScene.getState()
  expect(apiGraphSchema.safeParse(JSON.parse(JSON.stringify({ nodes, rootNodeIds }))).success).toBe(
    true,
  )
  useScene.setState({ readOnly: true })
  expect(() => placeAssembly(asset, { x: 1, z: 1, degrees: 0 })).toThrow()
  useScene.setState({ readOnly: false })
})
test('selected column brings its own light, and all references follow copies', () => {
  const source = buildHomes(makePlan('street')) as unknown as Assembly
  const post = Object.values(source.nodes).find((n) => n.type === 'column')!
  const asset = collectAssembly(source, [post.id])
  const copy = positionAssembly(asset, { x: 1, z: 2, degrees: 90 })
  const light = (Object.values(copy.nodes) as unknown[]).find(isStringLight)!
  const root = copy.nodes[copy.rootNodeIds[0]!]!
  const column = Object.values(copy.nodes).find((n) => n.type === 'column')!
  if (root.type !== 'building') throw new Error('missing building')
  expect(root.position[0] + column.position[2]).toBeCloseTo(1)
  expect(root.position[2] - column.position[0]).toBeCloseTo(2)
  expect(light.quickMount).toBe('column')
  expect(light.anchors.length).toBeGreaterThan(50)
  expect(
    light.anchors.every(
      (a) => copy.nodes[a.nodeId as AnyNodeId]?.type === 'column' && a.nodeId !== post.id,
    ),
  ).toBe(true)
  expect(light.surfaceTargets).toEqual([light.anchors[0]!.nodeId])
  expect(() => validateAssembly(copy)).not.toThrow()
  delete copy.nodes[light.surfaceTargets[0] as AnyNodeId]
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

test('Oak survey preserves every bulb and wraps around the same hosts after copying', () => {
  const graph = buildHomes(makePlan('oak')) as unknown as Assembly
  const all = (Object.values(graph.nodes) as unknown[]).filter(isStringLight)
  expect(all).toHaveLength(oak.lights.length)
  for (const [i, reference] of oak.lights.entries()) {
    const n = all[i]!
    expect(makeLayout(n).bulbs.length).toBe(reference.points.length)
    if (reference.channel !== 'column' && reference.channel !== 'tree') continue
    expect(n.anchors).toHaveLength(reference.points.length)
    const g = buildLightGeometry(n)
    try {
      const emitters = bulbEmitters(g, 'mini', n.bulbSize)!
      let error = 0
      for (const [j, p] of reference.points.entries()) {
        error = Math.max(
          error,
          Math.hypot(...p.map((v, k) => v - emitters.centers.array[j * 3 + k]!)),
        )
      }
      expect(error).toBeLessThan(1e-6)
    } finally {
      g.dispose()
    }
  }
  const tree = all[oak.lights.findIndex((l) => l.channel === 'tree')]!
  const owner = tree.anchors[0]!.nodeId
  const copy = positionAssembly(collectAssembly(graph, [owner as AnyNodeId]), {
    x: 0,
    z: 0,
    degrees: 90,
  })
  const runs = (Object.values(copy.nodes) as unknown[]).filter(isStringLight)
  expect(runs).toHaveLength(oak.lights.filter((l) => l.channel === 'tree').length)
  for (const n of runs)
    expect(
      n.anchors.every(
        (a) => a.nodeId !== owner && copy.nodes[a.nodeId as AnyNodeId]?.type === 'item',
      ),
    ).toBe(true)
})
