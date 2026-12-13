import { afterAll, beforeAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AnyNodeDefinition,
  type AnyNodeId,
  ItemNode,
  nodeRegistry,
  registerNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { treesPlugin } from '@pascal-app/plugin-trees'
import {
  captureLightAnchor,
  resolveLightAnchor,
} from '../../../string-lights-plugin/src/attachment'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { planLightContext } from '../../../string-lights-plugin/src/plan-light'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import { placeAssembly, positionAssembly } from '../../apps/editor/lib/assemblies'
import { assemblyPayload, validateAssembly } from '../../apps/editor/lib/assembly-schema'
import { changeFinish, finishChoices } from '../../apps/editor/lib/backlot/oak-materials'
import { oakAssembly, oakScenes } from '../../apps/editor/lib/backlot/oak-scenes'
import { componentChoices, replaceComponent } from '../../apps/editor/lib/backlot/replace-component'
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
    ...(treesPlugin.nodes ?? []),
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
  let installed = 0,
    windows = 0,
    doors = 0,
    plants = 0,
    walls = 0,
    ceilings = 0
  for (const { key } of oakScenes) {
    const assembly = load(key)
    const nodes = Object.values(assembly.nodes)
    expect(nodes.filter((n) => n.type === 'item').length).toBeGreaterThan(1)
    expect(nodes.some((n) => n.type === 'item' && n.asset.id === `oak-${key}`)).toBe(false)
    for (const node of nodes) {
      const def = nodeRegistry.get(node.type)
      expect(def?.schema.safeParse(node).success).toBe(true)
      if (node.type === 'ceiling') ceilings++
      if (node.type === 'wall') walls++
      if (node.type.startsWith('trees:')) plants++
      if (node.type === 'window' || node.type === 'door') {
        if (node.type === 'window') windows++
        else doors++
        const wall = assembly.nodes[node.parentId as AnyNodeId]
        if (wall?.type !== 'wall') throw Error(`Missing wall ${key}`)
        expect(node.wallId).toBe(wall.id)
        expect(wall.children).toContain(node.id)
        const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
        expect(node.position[0] - node.width / 2).toBeGreaterThanOrEqual(-1e-5)
        expect(node.position[0] + node.width / 2).toBeLessThanOrEqual(length + 1e-5)
        expect(node.position[1] - node.height / 2).toBeGreaterThanOrEqual(-1e-5)
        expect(node.position[1] + node.height / 2).toBeLessThanOrEqual(wall.height! + 1e-5)
      }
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
    for (const n of Object.values(copy.nodes)) {
      if (!('slots' in n)) continue
      for (const ref of Object.values(n.slots ?? {})) {
        if (typeof ref !== 'string' || !ref.startsWith('scene:')) continue
        expect(Object.hasOwn(copy.materials!, ref.slice(6))).toBe(true)
        expect(Object.hasOwn(assembly.materials!, ref.slice(6))).toBe(false)
      }
    }
    for (const n of Object.values(copy.nodes) as unknown[]) {
      if (!isStringLight(n)) continue
      installed++
      expect(n.anchors.length).toBe(n.points.length)
      for (const a of n.anchors) expect(Object.hasOwn(copy.nodes, a.nodeId)).toBe(true)
    }
    expect(Object.keys(copy.nodes).some((k) => Object.hasOwn(assembly.nodes, k))).toBe(false)
  }
  expect({ installed, windows, doors, plants, walls, ceilings }).toEqual({
    installed: 72,
    windows: 287,
    doors: 182,
    plants: 1401,
    walls: 481,
    ceilings: 54,
  })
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

test('window light holds both jambs after saving, copying, changing style, resizing and undoing', () => {
  const graph = positionAssembly(JSON.parse(JSON.stringify(load('L01'))), {
    x: 7,
    z: 4,
    degrees: 35,
  })
  const light = (Object.values(graph.nodes) as unknown[])
    .filter(isStringLight)
    .find((l) => l.name === '窗前星星')!
  const host = graph.nodes[light.anchors[0]!.nodeId as AnyNodeId]
  if (host?.type !== 'window') throw Error('No window')
  for (const a of light.anchors) expect(a.attachment?.nodeId).toBe(host.id)
  const get = (nodes: typeof graph.nodes) =>
    planLightContext(light, (id) => nodes[id as AnyNodeId], nodes).points!(light)
  const initial = get(graph.nodes)
  for (const [i, p] of initial.entries())
    for (const j of [0, 1, 2]) expect(p[j]!).toBeCloseTo(light.points[i]![j]!, 5)
  const corners = [-1, 1].map((sign) =>
    captureLightAnchor(
      { ...light.anchors[0]!, localPosition: [(sign * host.width) / 2, host.height / 2, 0.08] },
      graph.nodes,
    ),
  )
  useScene.setState({ ...graph, readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  useScene.getState().updateNode(host.id, {
    width: host.width * 0.7,
    height: host.height * 0.8,
    windowType: 'sliding',
    columnRatios: [1, 2, 1],
  })
  const resized = useScene.getState().nodes
  const after = get(resized)
  expect(after[2]![0] - after[0]![0]).toBeCloseTo((initial[2]![0] - initial[0]![0]) * 0.7, 5)
  for (const corner of corners) {
    const [x, y, z] = resolveLightAnchor(corner, resized).point
    expect(Math.abs(x)).toBeCloseTo(host.width * 0.35, 5)
    expect(y).toBeCloseTo(host.height * 0.4, 5)
    expect(z).toBeCloseTo(0.08, 5)
  }
  history.undo()
  expect(get(useScene.getState().nodes)).toEqual(initial)
})

test('a finish changes only the selected instance, undo restores its slots, swapping clears them', () => {
  const graph = load('H01')
  const sample = Object.values(graph.nodes).find(
    (n) => n.type === 'item' && finishChoices(n.asset.src).length > 1,
  )
  if (sample?.type !== 'item') throw Error('No finish family')
  const variants = finishChoices(sample.asset.src)
  useScene.setState({ ...graph, readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  changeFinish(sample.id, variants[1]!)
  const changed = useScene.getState().nodes[sample.id]!
  if (changed.type !== 'item') throw Error()
  expect(changed.asset.src).toBe(sample.asset.src)
  expect(changed.position).toEqual(sample.position)
  expect(Object.keys(changed.slots ?? {}).length).toBeGreaterThan(0)
  const state = useScene.getState()
  assemblyPayload.parse({
    name: '材质',
    graph: JSON.parse(
      JSON.stringify({
        nodes: state.nodes,
        rootNodeIds: state.rootNodeIds,
        materials: state.materials,
      }),
    ),
  })
  expect(useScene.temporal.getState().pastStates).toHaveLength(1)
  history.undo()
  expect(useScene.getState().nodes[sample.id]).toEqual(sample)
  history.redo()
  replaceComponent(useScene.getState(), sample.id, builtinRecords.find((r) => r.id === 'oak-F03')!)
  const swapped = useScene.getState().nodes[sample.id]!
  if (swapped.type !== 'item') throw Error()
  expect(swapped.slots).toBeUndefined()
})

test('a replaced support retains the strand, follows scale and undoes in one step', () => {
  const graph = load('W02')
  const light = (Object.values(graph.nodes) as unknown[])
    .filter(isStringLight)
    .find((l) => l.name === '上方弧线')!
  const anchor = light.anchors[0]!
  const post = graph.nodes[anchor.nodeId as AnyNodeId]
  if (post?.type !== 'item') throw Error()
  useScene.setState({ ...graph, readOnly: false })
  const history = useScene.temporal.getState()
  history.resume()
  history.clear()
  const replacement = builtinRecords.find((r) => r.id === 'oak-F03')!
  replaceComponent(useScene.getState(), post.id, replacement)
  const state = useScene.getState()
  const changed: unknown = state.nodes[light.id as AnyNodeId]
  if (!isStringLight(changed)) throw Error()
  const mount = changed.anchors[0]!
  expect(mount.attachment?.parameters.src).toBe(replacement.asset.src)
  const ratio = replacement.asset.dimensions![1] / post.asset.dimensions[1]
  const expected = anchor.localPosition[1] * ratio
  expect(resolveLightAnchor(mount, state.nodes).point[1]).toBeCloseTo(expected, 5)
  const host = state.nodes[post.id]!
  if (host.type !== 'item') throw Error()
  const scaled = {
    ...state.nodes,
    [host.id]: { ...host, scale: [1, host.scale[1] * 2, 1] as [number, number, number] },
  }
  expect(resolveLightAnchor(mount, scaled).point[1]).toBeCloseTo(expected * 2, 5)
  expect(useScene.temporal.getState().pastStates).toHaveLength(1)
  history.undo()
  expect(useScene.getState().nodes[light.id as AnyNodeId]).toEqual(light)
})

test('all alternate finishes retain their declared slots and local texture files', async () => {
  const { looks, oakSources } = await import('../../apps/editor/lib/model-assets/oak-library')
  const { sceneFinishes } = await import('../../apps/editor/lib/backlot/oak-materials')
  const { MaterialSchema } = await import('@pascal-app/core')
  const { createMaterial } = await import('../../packages/viewer/src/lib/materials')
  const materials = {}
  const mapper = sceneFinishes(materials)
  const unique = new Set<string>()
  for (const [key, look] of Object.entries(looks)) {
    const base = oakSources.get(look.key)!
    expect(base.asset.src).toContain('/oak/shared/')
    const slots = mapper.slots(key)
    const glb = readFileSync(join(import.meta.dir, '../../apps/editor/public', base.asset.src))
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    expect(json.materials.map((m: { name: string }) => m.name)).toEqual(
      Object.keys(look.slots).map((id) => `slot_${id}`),
    )
    if (key === 'A07') expect(json.extensionsUsed).toContain('KHR_materials_emissive_strength')
    for (const [role, ref] of Object.entries(slots ?? {})) {
      const data = materials[ref.slice(6) as keyof typeof materials] as { material: unknown }
      const m = MaterialSchema.parse(data.material)
      expect(look.slots[role]).not.toBe(looks[look.key]!.slots[role])
      if (m.texture) {
        unique.add(m.texture.url)
        expect(
          readFileSync(join(import.meta.dir, '../../apps/editor/public', m.texture.url)).toString(
            'hex',
            0,
            8,
          ),
        ).toBe('89504e470d0a1a0a')
      } else if (m.unlit) {
        expect(createMaterial(m).type).toBe('MeshBasicNodeMaterial')
        expect(createMaterial(m)).not.toBe(createMaterial({ ...m, unlit: false }))
      }
    }
  }
  expect(unique.size).toBeGreaterThan(0)
})

test('published replacements track classification, mounting and availability for standalone items', () => {
  const chair = builtinRecords.find((r) => r.id === 'oak-WG02')!
  const stool = builtinRecords.find((r) => r.id === 'oak-F03')!
  const arch = builtinRecords.find((r) => r.id === 'oak-WG01')!
  const node = ItemNode.parse({ asset: chair.asset, position: [2, 0, 3], scale: [1.1, 1.2, 1.3] })
  const added = { ...stool, id: 'new', asset: { ...stool.asset, id: 'new' } }
  const mounted = {
    ...added,
    id: 'mounted',
    asset: { ...added.asset, id: 'mounted', attachTo: 'wall-side' as const },
  }
  const initial = [chair, arch, stool, mounted]
  expect(componentChoices(node, initial)).toEqual([chair, stool])
  expect(componentChoices(node, [...initial, added])).toEqual([chair, stool, added])
  for (const status of ['draft', 'deleted'] as const)
    expect(componentChoices(node, [...initial, { ...added, status }])).toEqual([chair, stool])
  useScene.setState({ nodes: { [node.id]: node }, rootNodeIds: [node.id], readOnly: false })
  expect(() => replaceComponent(useScene.getState(), node.id, mounted)).toThrow('安装方式')
  replaceComponent(useScene.getState(), node.id, stool)
  expect(useScene.getState().nodes[node.id]).toMatchObject({
    position: node.position,
    scale: node.scale,
    asset: { id: stool.id },
  })
})
