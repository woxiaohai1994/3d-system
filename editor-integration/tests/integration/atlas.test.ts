import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type AnyNodeDefinition, nodeRegistry, registerNode, useScene } from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { treesPlugin } from '@pascal-app/plugin-trees'
import { updateLights } from '../../../string-lights-plugin/src/commands'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { installedLights } from '../../../string-lights-plugin/src/installed'
import { isStringLight } from '../../../string-lights-plugin/src/schema'
import { type Assembly, collectAssembly, positionAssembly } from '../../apps/editor/lib/assemblies'
import {
  assemblyPayload,
  lightHosts,
  validateAssembly,
} from '../../apps/editor/lib/assembly-schema'
import {
  arrangement,
  composeAtlas,
  parts,
  roots,
  scenes,
  selectedParts,
} from '../../apps/editor/lib/backlot/atlas'

import { installedPart, replaceArea } from '../../apps/editor/lib/backlot/atlas-area'

const priorFrame = globalThis.requestAnimationFrame
const priorCancel = globalThis.cancelAnimationFrame
afterAll(() => {
  globalThis.requestAnimationFrame = priorFrame
  globalThis.cancelAnimationFrame = priorCancel
})
beforeAll(() => {
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}

  for (const def of [
    ...(builtinPlugin.nodes ?? []),
    ...(treesPlugin.nodes ?? []),
    stringLightDefinition,
  ])
    if (!nodeRegistry.has(def.kind)) registerNode(def as AnyNodeDefinition)
})
const root = resolve(import.meta.dir, '../../apps/editor/public')
const cache = new Map<string, Assembly>()
function read(key: string) {
  const previous = cache.get(key)
  if (previous) return previous
  const filename = `${root}/backlot/atlas/${key}`
  expect(existsSync(`${filename}.jpg`)).toBe(true)
  const g = JSON.parse(readFileSync(`${filename}.json`, 'utf8')) as Assembly
  validateAssembly(g)
  for (const n of Object.values(g.nodes)) {
    if (n.type === 'item') expect(existsSync(root + n.asset.src)).toBe(true)
  }
  cache.set(key, g)
  return g
}
function assemble(keys: string[], mode: 'all' | 'dense' | 'none' = 'all', theme = '') {
  const selection = arrangement(keys)
  return composeAtlas(selection, selectedParts(selection).map(read), '庭院', mode, theme)
}
test('all combinations in the catalogue serialize with native lights and real hosts', () => {
  const used = new Set<string>()
  for (const { id, parts: keys } of scenes) {
    const g = assemble(keys, 'all', id)
    const saved = assemblyPayload.parse({ name: id, graph: JSON.parse(JSON.stringify(g)) })
    const restored = saved.graph as Assembly
    validateAssembly(restored)
    const list = installedLights(restored.nodes)
    expect(list.all.length).toBeGreaterThan(0)
    for (const light of list.all) {
      for (const h of lightHosts(light))
        expect(list.byHost.get(h)?.some((r) => r.id === light.id)).toBe(true)
    }
    for (const k of keys) used.add(k)
  }
  for (const group of Object.values(parts)) {
    for (const code of Object.keys(group)) {
      const original = read(code)
      expect(used.has(code)).toBe(true)
      expect(Object.values(original.nodes).some((n) => isStringLight(n))).toBe(true)
    }
  }
  expect(new Set(scenes.map((row) => row.parts.join())).size).toBe(scenes.length)
}, 90000)
test('skip optional scenery, suppress lamps and keep their installation zones', () => {
  const keys = ['A05', 'G04', '', '', 'I01']
  const dense = assemble(keys, 'dense')
  const bare = assemble(keys, 'none')
  expect(installedLights(bare.nodes).all.length).toBe(0)
  expect(installedLights(dense.nodes).all.length).toBeGreaterThan(0)
  expect(Object.values(bare.nodes).some((n) => n.metadata.lightZones)).toBe(true)
  expect(() => assemble(['A05', 'B01'])).toThrow()
})
test('two rotated copies have independent hosts, colors and brightness', () => {
  const g = assemble(['A03', 'G06', 'B01', 'T02', 'I04'])
  const left = positionAssembly(g, { x: -30, z: 0, degrees: 45 })
  const right = positionAssembly(g, { x: 30, z: 0, degrees: 0 })
  const a = installedLights(left.nodes).all[0]!
  const b = installedLights(right.nodes).all[0]!
  expect(a.id).not.toEqual(b.id)
  expect(lightHosts(a)).not.toEqual(lightHosts(b))
  const prev = useScene.getState()
  try {
    useScene.setState({
      nodes: { ...left.nodes, ...right.nodes },
      rootNodeIds: [...left.rootNodeIds, ...right.rootNodeIds],
      readOnly: false,
    })
    updateLights([a.id], { colors: ['#313131'], brightness: 1.32 })
    const after = installedLights(useScene.getState().nodes).all
    expect(after.find((n) => n.id === a.id)?.colors).toEqual(['#313131'])
    expect(after.find((n) => n.id === b.id)).toEqual(b)
  } finally {
    useScene.setState(prev)
  }
})

test('replace each area, keep every unrelated object and lamp, and undo in one step', () => {
  const prev = useScene.getState()
  const graph = assemble(['A15', 'G06', 'B06', 'T04', 'I04'])
  const id = graph.rootNodeIds[0]!
  const house = graph.nodes[id]
  if (house?.type !== 'building') throw Error()
  const history = useScene.temporal.getState()
  try {
    useScene.setState({ ...graph, readOnly: false, collections: {} })
    for (const [area, key] of [
      ['front', 'G04'],
      ['back', 'B05'],
      ['street', 'T01'],
      ['inside', 'I09'],
    ] as const) {
      history.clear()
      const old = installedPart(house, area)
      replaceArea(house.id, area, old, key, read(key))
      const nodes = useScene.getState().nodes
      const after = nodes[house.id]
      if (after?.type !== 'building') throw Error()
      expect(installedPart(after, area)).toBe(key)
      validateAssembly({ ...graph, nodes })
      for (const n of Object.values(graph.nodes)) {
        if (n.type === 'building' || n.type === 'level') continue
        if (n.metadata.atlasPart === old) expect(nodes[n.id]).toBeUndefined()
        else if (!n.metadata.atlasPart || n.metadata.atlasPart !== old) expect(nodes[n.id]).toBe(n)
      }
      expect(useScene.temporal.getState().pastStates.length).toBe(1)
      history.undo()
      expect(useScene.getState().nodes).toEqual(graph.nodes)
    }
    replaceArea(house.id, 'back', 'B06', '')
    expect(
      Object.values(useScene.getState().nodes).some((n) => n.metadata.atlasPart === 'B06'),
    ).toBe(false)
    replaceArea(house.id, 'back', '', 'B09', read('B09'))
    validateAssembly({ ...graph, nodes: useScene.getState().nodes })
    expect(() => replaceArea(house.id, 'back', 'B06', 'B08', read('B08'))).toThrow()
  } finally {
    useScene.setState(prev)
    history.clear()
  }
})

test('replacement keeps a bare installation bare and refuses to orphan custom lights', () => {
  const old = useScene.getState()
  try {
    const bare = assemble(['A04', 'G04'], 'none')
    const main = bare.nodes[bare.rootNodeIds[0]!]
    if (main?.type !== 'building') throw Error()
    useScene.setState({ ...bare, readOnly: false, collections: {} })
    replaceArea(main.id, 'front', 'G04', 'G01', read('G01'))
    expect(installedLights(useScene.getState().nodes).all.length).toBe(0)
    const g = assemble(['A14', 'G06'])
    const home = g.nodes[g.rootNodeIds[0]!]
    if (home?.type !== 'building') throw Error()
    const light = installedLights(g.nodes).all.find((n) => n.metadata.atlasPart === 'G06')!
    delete light.metadata.atlasPart
    useScene.setState({ ...g, readOnly: false, collections: {} })
    expect(() => replaceArea(home.id, 'front', 'G06', 'G01', read('G01'))).toThrow(/额外灯串/)
    expect(useScene.getState().nodes).toEqual(g.nodes)
  } finally {
    useScene.setState(old)
    useScene.temporal.getState().clear()
  }
})

test('the original courtyard owns neither a moved chair copy nor a saved partial assembly', () => {
  const prev = useScene.getState()
  try {
    const source = assemble(['A01', '', 'B01'])
    const g = positionAssembly(source, { x: 9, z: -3, degrees: 90 })
    const { house, ground } = roots(g)
    const all = Object.values(g.nodes)
    const chair = all.find((n) => n.name === '餐椅22')
    const slab = all.find((n) => n.name === '餐区露台20')
    if (chair?.type !== 'item' || slab?.type !== 'slab') throw Error('missing dining set')
    expect(house.metadata.atlasMembers).toContain(chair.id)
    expect(roots(source).house.metadata.atlasMembers).not.toContain(chair.id)
    const partial = collectAssembly(g, [chair.id])
    const saved = roots(partial).house
    expect(installedPart(saved, 'home')).toBe('')
    expect(installedPart(saved, 'back')).toBe('')
    const id = 'item_clonedchair'
    g.nodes[id] = { ...structuredClone(chair), id, position: [1, 0, -1], supportSlabId: slab.id }
    ground.children.push(id)
    useScene.setState({ ...g, readOnly: false, collections: {} })
    replaceArea(house.id, 'back', 'B01', 'B02', read('B02'))
    const graph = { ...g, nodes: useScene.getState().nodes }
    expect(graph.nodes[chair.id]).toBeUndefined()
    expect(graph.nodes[slab.id]).toBeUndefined()
    const reread = assemblyPayload.parse({ name: '保存', graph: JSON.parse(JSON.stringify(graph)) })
      .graph as Assembly
    validateAssembly(reread)
    const copy = reread.nodes[id]
    if (copy?.type !== 'item') throw Error('missing manual copy')
    expect(copy.position).toEqual([1, 0, -1])
    expect(copy.supportSlabId).toBeUndefined()
    replaceArea(house.id, 'back', 'B02', 'B01', read('B01'))
    replaceArea(house.id, 'back', 'B01', '')
    expect(useScene.getState().nodes[id]).toBeDefined()
  } finally {
    useScene.setState(prev)
    useScene.temporal.getState().clear()
  }
})

test('every home has the same optional slots, including a placed copy and an empty lot', () => {
  const prev = useScene.getState()
  try {
    for (const code of Object.keys(parts.home)) {
      const keys = [code, 'G06', 'B06', 'T04', 'I04']
      expect(selectedParts(arrangement(keys))).toEqual(keys)
      const raw = assemble(keys)
      const g = positionAssembly(raw, { x: 3, z: 8, degrees: 90 })
      const { house } = roots(g)
      expect(installedPart(house, 'home')).toBe(code)
      useScene.setState({ ...g, collections: {}, readOnly: false })
      for (const [area, before, after] of [
        ['front', 'G06', 'W01'],
        ['back', 'B06', 'B05'],
        ['street', 'T04', 'T03'],
        ['inside', 'I04', 'I01'],
      ] as const) {
        replaceArea(house.id, area, before, after, read(after))
        const h = useScene.getState().nodes[house.id]
        if (h?.type !== 'building') throw Error()
        expect(installedPart(h, area)).toBe(after)
        expect(installedPart(h, 'home')).toBe(code)
      }
      const final = { ...g, nodes: useScene.getState().nodes }
      const saved = assemblyPayload.parse({ name: code, graph: JSON.parse(JSON.stringify(final)) })
      validateAssembly(saved.graph as Assembly)
      expect(roots(saved.graph as Assembly).house.metadata.atlasParts).toEqual([
        code,
        'W01',
        'B05',
        'T03',
        'I01',
      ])
      expect(roots(assemble([code], 'none')).house.metadata.atlasMembers).toEqual([])
      useScene.temporal.getState().clear()
    }
    expect(() => selectedParts(arrangement(['L09', 'G06']))).toThrow()
  } finally {
    useScene.setState(prev)
    useScene.temporal.getState().clear()
  }
}, 90000)
