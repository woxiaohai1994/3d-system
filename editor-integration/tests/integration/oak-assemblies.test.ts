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
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { installedLights } from '../../../string-lights-plugin/src/installed'
import { readLightZones } from '../../../string-lights-plugin/src/light-zones'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import { useLightDraft } from '../../../string-lights-plugin/src/store'
import { previewZone } from '../../../string-lights-plugin/src/zone-install'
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
  let windows = 0,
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
    expect(Object.values(copy.nodes).some(isStringLight)).toBe(false)
    expect(Object.keys(copy.nodes).some((k) => Object.hasOwn(assembly.nodes, k))).toBe(false)
  }
  expect({ windows, doors, plants, walls, ceilings }).toEqual({
    windows: 287,
    doors: 182,
    plants: 1401,
    walls: 481,
    ceilings: 54,
  })
}, 90000)
test('two copies preserve independent table contents, and history', () => {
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
  expect(all.some(isStringLight)).toBe(false)
  const tables = all.filter((n) => n.type === 'item' && n.asset.id === 'oak-F01')
  expect(tables).toHaveLength(2)
  for (const table of tables)
    if (table.type === 'item') expect(table.children.length).toBeGreaterThan(0)
  apiGraphSchema.parse(
    JSON.parse(JSON.stringify({ nodes: graph.nodes, rootNodeIds: graph.rootNodeIds })),
  )
  history.undo()
  expect(Object.values(useScene.getState().nodes).filter((n) => n.type === 'item' && n.asset.id === 'oak-F01')).toHaveLength(1)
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

const rebuilt = [
  ['楼梯松枝灯', ['stair']],
  ['壁炉花环与袜子', ['ring', 'bough']],
  ['圣诞树与礼盒', ['trunk', 'canopy', 'crown-1', 'crown-2', 'crown-3']],
] as const

test('catalogue drops survive schema parsing and preview each zone without preinstalled lights', () => {
  const initial = useLightDraft.getState()
  try {
    const graph = load('scene5')
    const level = Object.values(graph.nodes).find((n) => n.type === 'level')!
    for (const [name, ids] of rebuilt) {
      const record = builtinRecords.find((r) => r.metadata.name === name)!
      const item = ItemNode.parse({
        asset: record.asset,
        parentId: level.id,
        name,
        position: [3, 1, 5],
        rotation: [0, Math.PI / 2, 0],
        scale: [1.25, 1.25, 1.25],
      })
      expect(readLightZones(item).map((z) => z.id)).toEqual([...ids])
      const nodes = { ...graph.nodes, [item.id]: item }
      useScene.setState({ nodes, rootNodeIds: graph.rootNodeIds, readOnly: false })
      expect(installedLights(nodes).byHost.has(item.id)).toBe(false)
      for (const z of readLightZones(item)) {
        previewZone(item.id, z.id)
        const draft = useLightDraft.getState().settings
        expect(draft.lightZone).toMatchObject({ id: z.id, rule: z.rule })
        expect(draft.surfaceTargets).toEqual([item.id])
        if ('points' in z) {
          const [x, y, depth] = z.points[0]!
          expect(draft.points[0]![0]).toBeCloseTo(3 + 1.25 * depth, 5)
          expect(draft.points[0]![1]).toBeCloseTo(1 + 1.25 * y, 5)
          expect(draft.points[0]![2]).toBeCloseTo(5 - 1.25 * x, 5)
        }
      }
    }
  } finally {
    useLightDraft.setState(initial, true)
  }
})

test('Oak room copies keep the mounting zones without preinstalled lights', () => {
  for (const key of ['scene5', 'scene6']) {
    const graph = positionAssembly(load(key), { x: 22, z: 5, degrees: 35 })
    expect(installedLights(graph.nodes).all).toHaveLength(0)
    for (const [name, ids] of rebuilt) {
      const host = Object.values(graph.nodes).find((n) => n.type === 'item' && n.asset.name === name)
      if (host?.type !== 'item') throw Error(`No Oak host ${name}`)
      expect(readLightZones(host).map((zone) => zone.id)).toEqual([...ids])
    }
  }
}, 30000)
