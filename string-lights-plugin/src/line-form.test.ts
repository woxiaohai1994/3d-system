import { expect, test } from 'bun:test'
import { endpointStyle } from './quick-actions'
import { StringLightNode, LightSettings } from './schema'
import { makeLayout, buildCable } from './layout'
import {
  lineRange,
  moveKnot,
  profileKnots,
  softenWire,
  straightForm,
  trimLine,
  type LineForm,
} from './line-form'

const row = Array.from({ length: 30 }, (_, i) => i / 29)
const fixture = (kind: LineForm['kind']) =>
  LightSettings.parse({
    fixture: 'strand',
    points: [
      [0, 1, 0],
      [3.915, 1, 0],
    ],
    curve: 'straight',
    spacing: 0.15,
    lineStations: row,
    lineForm: { ...straightForm, kind },
  })
for (const kind of ['swag', 'drape', 'wave', 'zigzag'] as const) {
  test(
    kind + ' stays seated, is continuous, and distributes lights along the curved length',
    () => {
      const n = fixture(kind)
      const spans: number[] = []
      const p = buildCable(n, spans)
      expect(p[0]).toEqual(n.points[0]!)
      expect(p.at(-1)![0]).toBeCloseTo(3.915, 6)
      expect(p.at(-1)![1]).toBeCloseTo(1, 6)
      expect(spans).toHaveLength(p.length - 1)
      expect(p.every((q, i) => !i || q[0] > p[i - 1]![0])).toBeTrue()
      const ys = p.map((q) => q[1])
      expect(Math.min(...ys)).toBeCloseTo(0.85, 6)
      expect(Math.max(...ys)).toBeCloseTo(kind === 'wave' ? 1.15 : 1, 6)
      const knots = profileKnots(n.lineForm!, row)
      const supports = knots.filter((k) => kind === 'wave' || k.y === 0)
      expect(supports.every((k) => row.includes(k.t))).toBeTrue()
      if (kind === 'swag') expect(supports.length).toBe(5)
      const r = makeLayout(n)
      expect(r.length).toBeGreaterThan(3.915)
      expect(r.bulbs.at(-1)!.mount[0]).toBeGreaterThanOrEqual(3.915 - n.spacing)
      expect(r.bulbs.length).toBe(Math.floor(r.length / n.spacing) + 1)
      const valley = ys.indexOf(Math.min(...ys))
      expect(ys[valley + 1]! - ys[valley]!).toBeLessThan(0.002)
      expect(ys[valley - 1]! - ys[valley]!).toBeLessThan(0.002)
    },
  )
}
test('trim, manual edits and round-trip use the same support coordinates', () => {
  const n = fixture('swag')
  let f = trimLine(n.lineForm!, n, 'from', 0.201)
  f = trimLine(f, n, 'to', 0.735)
  const { from, to, sites } = lineRange(n, f)
  expect(from).toEqual(row[6]!)
  expect(to).toEqual(row[21]!)
  const initial = profileKnots(f, sites)
  const moved = moveKnot(f, sites, 2, 0.33, 0.055)
  expect(moved.knots![2]!.t).toBeCloseTo(5 / 15)
  expect(moved.knots![1]).toEqual(initial[1]!)
  const restored = LightSettings.parse(JSON.parse(JSON.stringify({ ...n, lineForm: moved })))
  const path = buildCable(restored)
  expect(path.some((p) => Math.abs(p[1] - 1.055) < 1e-6)).toBeTrue()
  expect(path[0]![0]).toBeCloseTo(0.81, 6)
  expect(path.at(-1)![0]).toBeCloseTo(2.835, 6)
})
test('corners stay on the host and upright returns are left alone', () => {
  const n = LightSettings.parse({
    ...fixture('wave'),
    points: [
      [0, 1, 0],
      [2, 1, 0],
      [2, 0, 0],
      [2, 0, 4],
    ],
  })
  const spans: number[] = []
  const path = buildCable(n, spans)
  expect(spans).toHaveLength(path.length - 1)
  expect(path.some(([x, y, z]) => x === 2 && y === 1 && z === 0)).toBeTrue()
  expect(path.every(([x, , z]) => z === 0 || x === 2)).toBeTrue()
  expect(spans.filter((i) => i === 1)).toHaveLength(1)
})
test('radius softens even the closing join and never overshoots a short edge', () => {
  const path = softenWire(
    [
      [0, 0, 0],
      [0.01, 0, 0],
      [0.01, 0, 1],
      [0, 0, 1],
      [0, 0, 0],
    ],
    0.02,
  )
  expect(path[0]).toEqual(path.at(-1)!)
  expect(path.length).toBeGreaterThan(20)
  expect(path.every(([x, , z]) => x >= 0 && x <= 0.0100001 && z >= 0 && z <= 1.000001)).toBeTrue()
  expect(path[0]).not.toEqual([0, 0, 0])
})
test('shape parameters never affect curtains or scatter distributions', () => {
  const n = fixture('wave')
  expect(buildCable({ ...n, fixture: 'curtain' })).toEqual(n.points)
  expect(buildCable({ ...n, mode: 'scatter' })).toEqual([])
})

test('uneven supports remain distinct at the repeat limit and custom heights survive trim', () => {
  const sites = [0, 0.13, 0.24, 0.375, 0.51, 0.63, 0.73, 0.81, 0.89, 1]
  const n = fixture('swag')
  const f = { ...n.lineForm!, count: 9 }
  const knots = profileKnots(f, sites)
  expect(knots.filter((k) => k.y === 0).map((k) => k.t)).toEqual(sites)
  expect(knots.every((k, i) => !i || k.t > knots[i - 1]!.t)).toBeTrue()
  const moved = moveKnot(n.lineForm!, row, 2, 0.25, -0.014)
  const trimmed = trimLine(moved, n, 'to', 0.8)
  expect(trimmed.knots![2]!.y).toBe(-0.014)
  expect(LightSettings.safeParse({ ...n, lineForm: trimmed }).success).toBeTrue()
  expect(LightSettings.safeParse({ ...n, lineStations: [0, 0.12, 0.12, 1] }).success).toBeFalse()
})
test('straightening and single sag replace a wave without changing its coverage', () => {
  const n = StringLightNode.parse(fixture('wave'))
  n.lineForm!.from = row[2]!
  const straight = buildCable({ ...n, ...endpointStyle(n, 'straight') })
  expect(straight.every((p) => p[1] === 1)).toBeTrue()
  expect(straight[0]![0]).toBeCloseTo(0.27, 6)
  const drape = buildCable({ ...n, ...endpointStyle(n, 'sag') })
  expect(drape[0]![0]).toBeCloseTo(0.27, 6)
  expect(drape.every((p) => p[1] <= 1)).toBeTrue()
  expect(Math.min(...drape.map((p) => p[1]))).toBeCloseTo(0.85, 5)
})
