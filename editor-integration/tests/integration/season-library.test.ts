import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type AnyNodeId, nodeRegistry, registerNode, useScene } from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { positionAssembly } from '../../apps/editor/lib/assemblies'
import { assemblyPayload, validateAssembly } from '../../apps/editor/lib/assembly-schema'
import { componentChoices, replaceComponent } from '../../apps/editor/lib/backlot/replace-component'
import { seasonAssembly, seasonSets } from '../../apps/editor/lib/backlot/season-sets'
import { builtinRecords } from '../../apps/editor/lib/model-assets/builtins'
import { ModelAssetStore } from '../../apps/editor/lib/model-assets/store'
import { initialTaxonomy, validateTaxonomy } from '../../apps/editor/lib/model-assets/taxonomy'

const records = builtinRecords.filter((r) => r.id.startsWith('season-'))
const snapshot = nodeRegistry._snapshot()
const original = useScene.getState()
const read = (url: string) => readFileSync(join(import.meta.dir, '../../apps/editor/public', url))
const request = globalThis.requestAnimationFrame
const cancel = globalThis.cancelAnimationFrame
beforeAll(() => {
  globalThis.cancelAnimationFrame = () => {}
  globalThis.requestAnimationFrame = (cb) => {
    cb(0)
    return 0
  }
  for (const def of builtinPlugin.nodes ?? []) if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(() => {
  globalThis.cancelAnimationFrame = cancel
  globalThis.requestAnimationFrame = request
  snapshot()
  useScene.setState(original)
  useScene.temporal.getState().clear()
})
test('all seasonal singles have actual GLBs with distinct hashes, slots, dimensions and local thumbnails', () => {
  expect(records.length).toBeGreaterThanOrEqual(137)
  expect(new Set(records.map((r) => r.hash)).size).toBe(records.length)
  for (const r of records) {
    expect(r.metadata.name).toMatch(/^[\p{Script=Han}]+$/u)
    expect(builtinRecords.filter((x) => x.metadata.name === r.metadata.name)).toHaveLength(1)
    expect(r.metadata.englishName.length).toBeGreaterThan(0)
    expect(initialTaxonomy.nodes.some((n) => n.id === r.metadata.category)).toBe(true)
    expect(r.facts.dimensions.every((v) => v >= 0.001 && v < 12)).toBe(true)
    expect(r.facts.materials.some((m) => m.startsWith('slot_'))).toBe(true)
    const glb = read(r.asset.src)
    expect(createHash('sha256').update(glb).digest('hex')).toBe(r.hash)
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    expect(json.images?.some((i: { uri?: string }) => i.uri) ?? false).toBe(false)
    expect(read(r.asset.thumbnail).toString('ascii', 8, 12)).toBe('WEBP')
  }
})
test('new folders merge into a previously saved custom category tree without writing over it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'season-folders-'))
  try {
    const old = initialTaxonomy.nodes
      .filter((n) => !['oak-thanksgiving', 'oak-rocks'].includes(n.id))
      .map((n) =>
        n.id === 'oak-holiday'
          ? { ...n, id: 'my-holiday', name: '我的节庆' }
          : n.parentId === 'oak-holiday'
            ? { ...n, parentId: 'my-holiday' }
            : n,
      )
    const path = join(dir, 'taxonomy.json')
    const saved = { nodes: old, revision: 21, catalogIds: { 'oak-holiday': 'my-holiday' } }
    writeFileSync(path, JSON.stringify(saved))
    const store = new ModelAssetStore(dir, builtinRecords)
    const { nodes } = store.taxonomy()
    validateTaxonomy(nodes)
    expect(nodes.find((n) => n.id === 'oak-thanksgiving')?.parentId).toBe('my-holiday')
    expect(nodes.some((n) => n.id === 'oak-rocks')).toBe(true)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(saved)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
test('all composed sets survive save and transformed copy with editable windows, doors and no strings', () => {
  expect(seasonSets.filter((p) => p.roofs.length)).toHaveLength(4)
  for (const plan of seasonSets) {
    const graph = seasonAssembly(plan, builtinRecords)
    validateAssembly(graph)
    assemblyPayload.parse({ name: plan.name, graph: JSON.parse(JSON.stringify(graph)) })
    const copy = positionAssembly(graph, { x: 3, z: -4, degrees: 18 })
    validateAssembly(copy)
    expect(read(`/backlot/season/${plan.key}.webp`).toString('ascii', 8, 12)).toBe('WEBP')
    for (const node of Object.values(copy.nodes)) {
      expect(node.type).not.toContain('string-light')
      expect(nodeRegistry.get(node.type)?.schema.safeParse(node).success).toBe(true)
      if (node.type === 'door' || node.type === 'window') {
        const wall = copy.nodes[node.wallId as AnyNodeId]
        if (wall?.type !== 'wall') throw Error(plan.name)
        expect(node.parentId).toBe(wall.id)
        expect(node.position[0] - node.width / 2).toBeGreaterThanOrEqual(0)
        expect(node.position[0] + node.width / 2).toBeLessThanOrEqual(
          Math.hypot(wall.start[0] - wall.end[0], wall.start[1] - wall.end[1]),
        )
      }
    }
  }
})
test('replacing the decorated fir carries its ornaments and preserves a single undo step', () => {
  const graph = seasonAssembly(seasonSets.find((p) => p.key === 'set-tree')!, records)
  const tree = Object.values(graph.nodes).find((n) => n.type === 'item' && n.children.length > 1)
  if (tree?.type !== 'item') throw Error('tree missing')
  const choices = componentChoices(tree, builtinRecords)
  expect(choices.some((r) => r.id === 'season-noel-cookie')).toBe(false)
  expect(choices.some((r) => r.id === 'season-fir-sisal')).toBe(false)
  const snow = choices.find((r) => r.id === 'season-fir-snow')!
  useScene.setState({ ...graph, readOnly: false })
  useScene.temporal.getState().clear()
  replaceComponent(useScene.getState(), tree.id, snow)
  const next = useScene.getState().nodes[tree.id]
  if (next?.type !== 'item') throw Error('missing')
  expect(next.asset.id).toBe(snow.id)
  expect(next.children).toEqual(tree.children)
  for (const id of tree.children) {
    const child = useScene.getState().nodes[id as AnyNodeId],
      old = graph.nodes[id as AnyNodeId]
    if (child?.type !== 'item' || old?.type !== 'item') throw Error('missing ornament')
    expect(child.position[1] / next.asset.dimensions[1]).toBeCloseTo(
      old.position[1] / tree.asset.dimensions[1],
    )
  }
  useScene.temporal.getState().undo()
  expect(useScene.getState().nodes[tree.id]).toEqual(tree)
})

test('the shelf supports objects on the board below the suspension points', () => {
  const shelf = records.find((r) => r.id === 'season-modern-shelf')!
  expect(shelf.asset.surface?.height).toBeCloseTo(0.067, 3)
  expect(shelf.asset.surface!.height).toBeLessThan(shelf.facts.dimensions[1])
})
