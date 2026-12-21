import { expect, test } from 'bun:test'
import { getWallCurveFrameAt, getWallCurveParameter } from './wall-curve'

test('projection onto a finite wall is independent of face, direction and the atan2 seam', () => {
  for (const angle of [0, 0.75, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const curveOffset of [-3, -0.2, 0, 0.1, 3]) {
      const wall = {
        start: [3, -1] as [number, number],
        end: [3 + 6 * Math.cos(angle), -1 + 6 * Math.sin(angle)] as [number, number],
        curveOffset,
      }
      for (const t of [0, 0.02, 0.25, 0.5, 0.97, 1]) {
        const { point, normal } = getWallCurveFrameAt(wall, t)
        for (const d of [-0.15, 0.2]) {
          expect(
            getWallCurveParameter(wall, point.x + normal.x * d, point.y + normal.y * d),
          ).toBeCloseTo(t, 9)
        }
      }
      for (const t of [0, 1]) {
        const { point, tangent } = getWallCurveFrameAt(wall, t)
        const extension = t === 0 ? -0.03 : 0.03
        expect(
          getWallCurveParameter(
            wall,
            point.x + extension * tangent.x,
            point.y + extension * tangent.y,
          ),
        ).toBe(t)
      }
    }
  }
  expect(getWallCurveParameter({ start: [0, 0], end: [0, 0] }, 1, 1)).toBe(0)
})
