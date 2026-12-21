import { LevelNode, WallNode } from '@pascal-app/core'
import { facingWallSupports } from './drafting'
import { expect, test } from 'bun:test'
import { bezierPoint, pathPointDistance } from '@pascal-app/core'
import { Matrix4, Box3 } from 'three'
import { LightSettings, MAX_BULBS, type Vec3 } from './schema'
import { makeLayout } from './layout'
import { canopyRows } from './canopy'
import { linkedSag, pathHandles } from './light-path'
import { visitLightEnvelope } from './surface-clearance'

const setting = LightSettings.parse({
  canopy: { pattern: 'parallel', rows: 5, flip: false },
  curve: 'sag',
  sag: 0.3,
  spacing: 0.38,
  points: [
    [-3, 3, -2],
    [3, 3, -2],
    [3, 3, 2],
    [-3, 3, 2],
  ],
})
test('opposite rails pair by proximity and do not render or collide along phantom connections', () => {
  const layout = makeLayout(setting)
  expect(layout.runs).toHaveLength(5)
  for (const run of layout.runs) {
    expect(run[0]![0]).toBeCloseTo(run.at(-1)![0], 7)
    expect(run[Math.floor(run.length / 2)]![1]).toBeCloseTo(2.7, 7)
  }
  const spans: number[] = []
  visitLightEnvelope(setting, new Matrix4(), new Box3(), (a, b) => spans.push(Math.abs(a.x - b.x)))
  expect(Math.max(...spans)).toBeLessThan(0.2)
  const broken = makeLayout({ ...setting, missingSupports: [1] })
  expect(broken.runs).toHaveLength(0)
  expect(broken.bulbs).toHaveLength(0)
})
test('one global sag drives every canopy row through the core Bézier evaluator', () => {
  const n = { ...setting, ...linkedSag(setting, 0.62), naturalness: 0.4, seed: 304 }
  const rows = canopyRows(n)
  const result = makeLayout(n)
  for (const [i, run] of result.runs.entries()) {
    const [a, b] = rows[i]!
    const handles = pathHandles({ ...n, points: [a, b], seed: n.seed + i * 379 }, 0)
    for (const [k, point] of run.entries())
      expect(
        pathPointDistance(point, bezierPoint(a, b, handles, k / (run.length - 1))),
      ).toBeLessThan(1e-9)
  }
  expect(makeLayout({ ...n, colors: ['#112233'] }).runs).toEqual(result.runs)
})
test('a fan takes a real third support or either end of the second rail', () => {
  for (const flip of [true, false]) {
    const n = LightSettings.parse({ ...setting, canopy: { pattern: 'fan', rows: 7, flip } })
    const pivot = n.points[flip ? 3 : 2]!
    const l = makeLayout(n)
    expect(l.runs).toHaveLength(7)
    for (const run of l.runs) expect(pathPointDistance(run.at(-1)!, pivot)).toBeLessThan(1e-9)
    expect(l.bulbs.every((b) => pathPointDistance(b.mount, pivot) >= n.bulbSize)).toBeTrue()
    const picked: Vec3 = [1, 2.75, 2]
    const manual = makeLayout({ ...n, points: [...n.points.slice(0, 2), picked] })
    expect(manual.runs.every((r) => pathPointDistance(r.at(-1)!, picked) < 1e-9)).toBeTrue()
  }
})
test('high density covers all spans within one shared lamp budget', () => {
  const layout = makeLayout(
    LightSettings.parse({
      ...setting,
      spacing: 0.02,
      canopy: { pattern: 'parallel', rows: 24, flip: false },
    }),
  )
  expect(layout.bulbs.length).toBeLessThanOrEqual(MAX_BULBS)
  expect(layout.runs).toHaveLength(24)
  for (const run of layout.runs)
    expect(layout.bulbs.some((b) => pathPointDistance(b.mount, run.at(-1)!) < 1e-6)).toBeTrue()
})

test('move only supports facing away from the opposite wall, keeping height and local X', () => {
  const level = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({
    parentId: level.id,
    start: [-3, 0],
    end: [3, 0],
    height: 3,
    thickness: 0.2,
  })
  const points: Vec3[] = [
    [-2, 2.4, -0.16],
    [1, 2.2, 0.16],
    [-2, 2.3, 4],
    [1, 2.2, 4],
  ]
  const anchors: LightSettings['anchors'] = [
    {
      index: 0,
      nodeId: wall.id,
      normal: [0, 0, -1],
      localPosition: [1, 2.4, -0.16],
      referencePosition: points[0]!,
    },
    {
      index: 1,
      nodeId: wall.id,
      normal: [0, 0, 1],
      localPosition: [4, 2.2, 0.16],
      referencePosition: points[1]!,
    },
  ]
  const nodes = { [level.id]: level, [wall.id]: wall }
  const fixed = facingWallSupports(points, anchors, true, nodes)!
  expect(fixed.points[0]).toEqual([-2, 2.4, 0.16])
  expect(fixed.anchors[0]!.localPosition).toEqual([1, 2.4, 0.16])
  expect(fixed.anchors[1]).toBe(anchors[1]!)
  expect(points[0]![2]).toBe(-0.16)
  expect(facingWallSupports(fixed.points, fixed.anchors, true, nodes)).toBeNull()
  expect(facingWallSupports(points.slice(0, 1), anchors.slice(0, 1), false, nodes)).toBeNull()
})
