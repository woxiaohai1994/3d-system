import { expect, test } from 'bun:test'
import { Box3, Vector3 } from 'three'
import { horizontalRims } from './horizontal-rims'
import { surfaceEdges } from './surface-edges'

test("subdividing only one side of a shared edge doesn't introduce a fork or a diagonal", () => {
  const a = new Vector3(-1, 2, -1),
    b = new Vector3(1, 2, -1),
    c = new Vector3(1, 2, 1),
    d = new Vector3(-1, 2, 1)
  const box = new Box3().setFromPoints([a, b, c, d])
  for (const t of [0.12, 0.5, 0.83]) {
    const m = a.clone().lerp(c, t)
    const tris: [Vector3, Vector3, Vector3][] = [
      [a, b, c],
      [a, m, d],
      [m, c, d],
    ]
    for (const list of [
      tris,
      [...tris].reverse(),
      [...tris, ...tris.map(([a, b, c]): [Vector3, Vector3, Vector3] => [c, b, a])],
    ]) {
      const rims = horizontalRims()
      for (const face of list) rims.triangle(...face)
      expect(rims.outer(box)).toEqual({
        height: 2,
        hull: [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ],
      })
    }
  }
})

test('vertical face interior is removed while a real crease and a duplicate backface survive', () => {
  const a = new Vector3(-1, 1, 0),
    b = new Vector3(1, 1, 0),
    top = new Vector3(0, 2, 0)
  const internal = (p: Vector3) =>
    [
      ...surfaceEdges([
        { a, b, c: top },
        { a: b, b: a, c: p },
      ]),
    ][0]!.internal
  expect(internal(new Vector3(0, 0, 0))).toBeTrue()
  expect(internal(new Vector3(0, 0, 0.25))).toBeFalse()
  expect(internal(top)).toBeFalse()
})
