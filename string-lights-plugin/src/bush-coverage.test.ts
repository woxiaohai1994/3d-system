import { expect, test } from 'bun:test'
import { sceneRegistry, useScene, type AnyNode } from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { around, cellCount, sampleCell, dabBush } from './bush-coverage'
import { foliageFilter } from './foliage'
import { makeLayout } from './layout'
import { LightSettings } from './schema'

test('a brush dab can span the seam, never the top or bottom boundary', () => {
  const cells = new Set<number>()
  expect(dabBush(cells, 0, -0.1, false)).toBeFalse()
  expect(cells.size).toBe(0)
  dabBush(cells, 0, 0, false)
  expect(cells).toEqual(new Set([0, 1, around - 1, around, around + 1, 2 * around - 1]))
  dabBush(cells, 0, 0, true)
  expect(cells.size).toBe(0)
  dabBush(cells, -Math.PI, 1, false)
  expect(cells.size).toBe(6)
  expect(Math.max(...cells)).toBeLessThan(cellCount)
})
test('separate painted islands can be sampled independently across the seam', () => {
  for (const cell of [0, around - 1, 3 * around + 6, cellCount - 1]) {
    const { angle, height } = sampleCell(cell, () => 0.5)
    const brush = new Set<number>()
    dabBush(brush, angle, height, false)
    expect(brush.has(cell)).toBeTrue()
  }
})
test('a partial hedge retains the selected cells and outward normals in both row directions', () => {
  const points: [number, number, number][] = [
    [0, 0, 1],
    [1, 0, 1],
    [1, 0.3, 1],
    [0, 0.3, 1],
  ]
  const settings = LightSettings.parse({
    points,
    quickMount: 'bush',
    curve: 'straight',
    spacing: 0.1,
    foliage: { density: 1, bottom: 0.1, top: 0.9, inset: 0.024, turns: 4, cells: [0, 1, 28, 29] },
    anchors: points.map((p, index) => ({
      index,
      nodeId: 'hedge',
      localPosition: p,
      referencePosition: p,
      normal: [0, 0, 1],
    })),
  })
  const restored = LightSettings.parse(JSON.parse(JSON.stringify(settings)))
  expect(restored.foliage?.cells).toEqual([0, 1, 28, 29])
  const layout = makeLayout(restored)
  expect(layout.bulbs).toHaveLength(points.length)
  expect(layout.runs).toHaveLength(0)
  expect(layout.bulbs.every((lamp) => lamp.axis && new Vector3(...lamp.axis).z > 0.999)).toBeTrue()
})
test('leaf exemptions are scoped to this host, preserving bark, wood and decorations', () => {
  const id = 'item_test_hedge',
    before = useScene.getState().nodes
  const host = new Group(),
    mesh = (name: string) => new Mesh(new BoxGeometry(), new MeshBasicMaterial({ name }))
  const leaf = mesh('slot_橄榄'),
    branch = mesh('slot_胡桃木'),
    brass = mesh('slot_黄铜'),
    ribbon = mesh('ribbon'),
    other = mesh('slot_橄榄')
  host.add(leaf, branch, brass, ribbon)
  sceneRegistry.nodes.set(id, host)
  try {
    useScene.setState({
      nodes: {
        [id]: {
          type: 'item',
          id,
          asset: { src: '/backlot/season/hedge.glb' },
        } as unknown as AnyNode,
      },
    })
    const accept = foliageFilter(id, 'bush')
    expect([leaf, branch, brass, ribbon, other].map(accept)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
  } finally {
    sceneRegistry.nodes.delete(id)
    useScene.setState({ nodes: before })
    for (const entry of [leaf, branch, brass, ribbon, other]) {
      entry.geometry.dispose()
      entry.material.dispose()
    }
  }
})
