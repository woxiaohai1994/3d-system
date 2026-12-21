import { expect, test } from 'bun:test'
import { LevelNode, SlabNode } from '@pascal-app/core'
import { defaultBoundary, stakePaths } from './boundary-layout'
import { changeLightNode } from './commands'
import { StringLightNode } from './schema'

test('spacing refits the tips of automatic rows without moving a hand-shaped row', () => {
  const level = LevelNode.parse({ level: 0 })
  const slab = SlabNode.parse({
    parentId: level.id,
    polygon: [
      [-1, 0],
      [1, 0],
      [1, 9],
      [-1, 9],
    ],
  })
  const nodes = { [level.id]: level, [slab.id]: slab }
  for (const row of stakePaths(nodes, slab.id, defaultBoundary, 0.32)) {
    const current = StringLightNode.parse({
      ...row,
      fixture: 'stake',
      quickMount: 'path',
      curve: 'straight',
      spacing: 0.32,
      parentId: level.id,
    })
    const after = changeLightNode(current, { spacing: 0.44 }, nodes)
    expect(after.boundary?.side).toBe(row.boundary.side)
    expect(after.points[0]![2]).toBeCloseTo(0.22)
    expect(after.points[1]![2]).toBeCloseTo(8.78)
    expect(after.anchors.map((a) => a.referencePosition)).toEqual(after.points)
    current.points[0]![2] += 0.5
    expect(changeLightNode(current, { spacing: 0.44 }, nodes).points).toEqual(current.points)
  }
})
