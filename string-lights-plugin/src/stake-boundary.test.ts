import { expect, test } from 'bun:test'
import { LevelNode, SlabNode } from '@pascal-app/core'
import { defaultBoundary, stakeBoundary, stakePaths } from './boundary-layout'
import type { Vec3 } from './schema'

type P = [number, number]
const walk: P[] = [
  [-1, 0],
  [1, 0],
  [1, 9],
  [-1, 9],
]
function paving(polygon: P[], holes: P[][] = []) {
  const level = LevelNode.parse({ level: 0 })
  const slab = SlabNode.parse({ parentId: level.id, polygon, holes })
  const nodes = { [level.id]: level, [slab.id]: slab }
  const select = (hit?: Vec3) => stakeBoundary(nodes, slab.id, defaultBoundary, hit)
  const layout = (boundary = defaultBoundary) => stakePaths(nodes, slab.id, boundary, 0.32)
  return { select, layout }
}

test('center keeps dual rows, both banks agree on direction and side after reversed picks and winding', () => {
  for (const polygon of [walk, [...walk].reverse(), [...walk.slice(2), ...walk.slice(0, 2)]]) {
    const { select, layout } = paving(polygon)
    const middle = select([0, 0.2, 4])
    expect(middle.paired).toBe(true)
    expect(middle.boundary.side).toBe('both')
    const both = layout(middle.boundary)
    expect(both).toHaveLength(2)
    for (const [x, side] of [
      [1, 'left'],
      [-1, 'right'],
    ] as const) {
      const { boundary, edgeSide } = select([x * 0.96, 0.2, 4])
      expect(boundary.side).toBe(side)
      expect(edgeSide).toBe(side)
      const row = layout(boundary)
      expect(row).toHaveLength(1)
      expect(row[0]!.points).toEqual(both.find((p) => p.boundary.side === side)!.points)
      expect(row[0]!.points[0]![0]).toBeCloseTo(1.12 * x)
      expect(row[0]!.points[0]![2]).toBeCloseTo(0.16)
      expect(row[0]!.points[1]![2]).toBeCloseTo(8.84)
      expect(layout({ ...boundary, side: 'both' }).map((p) => p.points)).toEqual(
        both.map((p) => p.points),
      )
      expect(layout({ ...boundary, distance: 0.21 })[0]!.points[0]![0]).toBeCloseTo(1.21 * x)
    }
  }
})

test('short edge picks survive settings reload and elevation, instead of jumping to a long parallel row', () => {
  const { select, layout } = paving(walk)
  const picked = select([0, 16, 8.99])
  const [row] = layout(JSON.parse(JSON.stringify(picked.boundary)))
  expect(row!.points[0]![2]).toBeCloseTo(9.12)
  expect(row!.points[0]![0]).toBeCloseTo(-0.84)
  expect(row!.points[1]![0]).toBeCloseTo(0.84)
})

test('no opposite bank is a usable single row, including near-parallel adjacent triangle edges', () => {
  for (const ring of [
    [
      [0, 0],
      [2, 0],
      [1, 1.7],
    ],
    [
      [0, 0],
      [1, 0],
      [0, 10],
    ],
  ] as P[][]) {
    const { select, layout } = paving(ring)
    expect(layout()).toHaveLength(1)
    const picked = new Set<number>()
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length]!
      const { boundary, paired } = select([(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2])
      expect(paired).toBe(false)
      expect(boundary.side).not.toBe('both')
      const [row] = layout({ ...boundary, side: 'both' })
      expect(row!.boundary.side).toBe(boundary.side)
      const [start, end] = row!.points
      expect(
        Math.hypot(start![0] + end![0] - a[0] - b[0], start![2] + end![2] - a[1] - b[1]),
      ).toBeCloseTo(0.24)
      picked.add(boundary.edge)
    }
    expect(picked.size).toBe(3)
  }
})

test('a U walkway only pairs across its own arm, including a pick along a concave return', () => {
  const { select, layout } = paving([
    [0, 0],
    [9, 0],
    [9, 8],
    [7, 8],
    [7, 2],
    [2, 2],
    [2, 8],
    [0, 8],
  ])
  const inner = select([1.99, 0, 5])
  expect(inner.paired).toBe(true)
  expect(layout(inner.boundary)[0]!.points[0]![0]).toBeCloseTo(2.12)
  const pair = layout(select([1, 0, 5]).boundary)
  expect(pair).toHaveLength(2)
  expect(pair[0]!.points[0]![0]).toBeCloseTo(2.12)
  expect(pair[1]!.points[0]![0]).toBeCloseTo(-0.12)
  const end = select([1, 0, 7.99])
  expect(end.paired).toBe(false)
  expect(layout(end.boundary)[0]!.points[0]![2]).toBeCloseTo(8.12)
})

test('a cut-out and an off-center narrowing prevent reaching a distant parallel edge', () => {
  const hole: P[] = [
    [-0.2, 7],
    [0.2, 7],
    [0.2, 7.5],
    [-0.2, 7.5],
  ]
  const inset: P[] = [
    [0, 0],
    [10, 0],
    [10, 5],
    [1, 5],
    [1, 4],
    [2, 4],
    [2, 3],
    [1, 3],
    [1, 2],
    [0, 2],
  ]
  for (const [host, hit] of [
    [paving(walk, [hole]), [1, 0, 4.5]],
    [paving(inset), [5, 0, 0]],
  ] as const) {
    const result = host.select([...hit])
    expect(result.paired).toBe(false)
    expect(host.layout(result.boundary)).toHaveLength(1)
  }
})

test('explicitly closed triangle vertices cannot masquerade as two opposite banks', () => {
  const { select, layout } = paving([
    [0, 10],
    [0, 0],
    [1, 0],
    [0, 10],
  ])
  const result = select([0, 0, 5])
  expect(result.paired).toBe(false)
  expect(layout()).toHaveLength(1)
})
