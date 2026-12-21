import { expect, test } from 'bun:test'
import { Box3, Vector3 } from 'three'
import { horizontalRims } from './horizontal-rims'

test('a sloped closed shell offers a real section, while a missing face stays open', () => {
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  const box = new Box3(new Vector3(-1, 0, -1), new Vector3(1, 2, 1))
  const rims = horizontalRims()
  const cut = rims.section(box)
  const lower = corners.map(([x, z], i) => new Vector3(x, 0.05 * i, z))
  const upper = corners.map(([x, z], i) => new Vector3(x, 2 - 0.05 * i, z))
  const side = (i: number) => {
    const j = (i + 1) % 4
    cut(lower[i]!, upper[i]!, lower[j]!)
    cut(lower[j]!, upper[i]!, upper[j]!)
  }
  for (let i = 0; i < 3; i++) side(i)
  expect(rims.outer(box, false)).toBeUndefined()
  side(3)
  const ring = rims.outer(box, false)!
  expect(ring.hull).toHaveLength(4)
  expect(ring.height).toBeGreaterThanOrEqual(1)
  for (const [x, z] of ring.hull) expect(Math.abs(x * z)).toBeCloseTo(1, 5)
})
