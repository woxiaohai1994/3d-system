import { afterAll, beforeAll, expect, test } from 'bun:test'
import { nodeRegistry, registerNode } from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { InstancedMesh } from 'three'
import { buildLightGeometry, geometryKey } from '../../../string-lights-plugin/src/geometry'
import { createLightFade, lampLevel } from '../../../string-lights-plugin/src/light-fade'
import { StringLightNode } from '../../../string-lights-plugin/src/schema'
import { buildHomes } from '../../apps/editor/lib/backlot/build'
import {
  activeLots,
  districts,
  makePlan,
  readPlan,
  tag,
} from '../../apps/editor/lib/backlot/catalog'
import { editBuilding, members, variant } from '../../apps/editor/lib/backlot/edit'
import { lightingFromSun } from '../../apps/editor/lib/backlot/weather'
import { apiGraphSchema } from '../../apps/editor/lib/graph-schema'

let restore: () => void
beforeAll(() => {
  restore = nodeRegistry._snapshot()
  for (const def of builtinPlugin.nodes ?? []) if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(() => restore())

for (const district of districts) {
  test(district.key + ' supports a full street and a single editable lot', () => {
    for (const onlyLot of [undefined, 0, 1, 2]) {
      const plan = makePlan('street', district.key)
      if (onlyLot !== undefined) plan.onlyLot = onlyLot
      const graph = buildHomes(plan)
      expect(apiGraphSchema.safeParse(JSON.parse(JSON.stringify(graph))).success).toBe(true)
      const houses = Object.values(graph.nodes).filter((n) => n.type === 'building')
      expect(houses.map((n) => variant(n)?.design)).toEqual(activeLots(plan))
      const site = graph.nodes[graph.rootNodeIds[0]!]!
      expect(site.metadata.backlot).toBeUndefined()
      expect(readPlan({ ...site, metadata: { backlot: { ...plan, hour: 24 } } })).toBeUndefined()
    }
  })
}

test('native time, manual sun and recorded sun all use the same light thresholds', () => {
  expect([-0.3, 0, 0.95, 0.35, 0, -0.7].map((h) => lampLevel(lightingFromSun(h)))).toEqual([
    1, 0.68, 0, 0, 0.68, 1,
  ])
})
test('light intensity starts after sunset and switches directions without a jump', () => {
  const fade = createLightFade(0)
  for (let i = 0; i < 4; i++) expect(fade(1, 0.06)).toBe(0)
  let intensity = 0
  for (let i = 0; i < 10; i++) intensity = fade(1, 0.06)
  expect(intensity).toBeGreaterThan(0)
  expect(fade(0, 0)).toBe(intensity)
  for (let i = 0; i < 20; i++) intensity = fade(0, 0.06)
  expect(intensity).toBe(0)
})

test('retargeting a palette preserves mesh and GPU buffer identities', () => {
  const a = StringLightNode.parse({
    points: [
      [0, 0, 0],
      [3, 0, 0],
    ],
    colors: ['#ff0000'],
  })
  const b = { ...a, colors: ['#00ff00'] }
  const c = { ...a, colors: ['#0000ff'] }
  expect(geometryKey(a)).toEqual(geometryKey({ ...b, brightness: 0.1 }))
  expect(geometryKey(a)).not.toEqual(geometryKey({ ...b, spacing: a.spacing + 0.05 }))
  const g = buildLightGeometry(a)
  try {
    const mesh = g.group.children.find(
      (o) => o instanceof InstancedMesh && o.instanceColor,
    ) as InstancedMesh
    const buffer = mesh.instanceColor
    g.updateLighting(b, 1, 0)
    expect(g.colors()[0]).toBe('#ff0000')
    g.animate(1.39)
    const midway = g.colors()[0]
    expect(midway).not.toBe('#ff0000')
    expect(midway).not.toBe('#00ff00')
    g.updateLighting(c, 1.39, 0)
    expect(g.colors()[0]).toBe(midway)
    g.animate(2.3)
    expect(g.colors()[0]).toBe('#0000ff')
    expect(g.isTransitioning()).toBe(false)
    expect(g.group.children).toContain(mesh)
    expect(mesh.instanceColor).toBe(buffer)
  } finally {
    g.dispose()
  }
})
test('vegetation follows the selected building without rewriting site weather', () => {
  const graph = buildHomes(makePlan('street'))
  const site = graph.nodes[graph.rootNodeIds[0]!]!
  const building = graph.nodes[site.children![0]!]!
  for (const season of [3, 0]) {
    for (const edit of editBuilding(graph.nodes, building, { season }))
      Object.assign(graph.nodes[edit.id]!, edit.data)
    const trees = members(graph.nodes, building.id).filter((n) => tag(n)?.role === 'leaf')
    expect(trees.length).toBeGreaterThan(0)
    expect(trees.every((n) => 'leafless' in n && n.leafless === (season === 3))).toBe(true)
    expect(site.metadata.legacySky).toBeUndefined()
  }
})
