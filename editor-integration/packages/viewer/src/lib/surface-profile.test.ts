import { expect, test } from 'bun:test'
import { BoxGeometry, Group, Matrix4, Mesh, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { layeredSurfaceParts, surfaceIntervals, tautSurfaceProfile } from './surface-profile'
import { createBoundedSurfaceProximityQuery } from './surface-query'

function box(x: number, top: number, width: number) {
  const object = new Mesh(new BoxGeometry(width, 1, 0.4))
  object.position.set(x, top - 0.5, 0)
  object.updateMatrixWorld()
  return { id: String(x), object }
}

test('a taut profile spans recessed faces but keeps a raised contact and requires both ends', () => {
  const start = new Vector3(0, 0, 0),
    end = new Vector3(4, 0, 0),
    up = new Vector3(0, 1, 0)
  const left = box(0.5, 1, 1),
    right = box(3.5, 1, 1)
  const run = (parts: ReturnType<typeof box>[]) =>
    tautSurfaceProfile(parts, new Matrix4(), start, end, up)
  expect(run([left, box(2, 0.5, 1), right])).toEqual([
    { t: 0, height: 1 },
    { t: 1, height: 1 },
  ])
  expect(run([left, box(2, 2, 1), right])).toEqual([
    { t: 0, height: 1 },
    { t: 0.375, height: 2 },
    { t: 0.625, height: 2 },
    { t: 1, height: 1 },
  ])
  expect(run([left])).toBeUndefined()
  expect(run([left, box(2, 0.5, 1)])).toBeUndefined()
})
test('a thin crossing between stations cuts a local interval in either direction', () => {
  const probe = createBoundedSurfaceProximityQuery([box(1.217, 1, 0.003)])
  const a = new Vector3(0, 0.5, 0),
    b = new Vector3(4, 0.5, 0)
  const cuts = surfaceIntervals(a, b, 0.005, probe)
  expect(cuts).toHaveLength(1)
  const [u, v] = cuts[0]!
  expect(4 * u).toBeLessThan(1.217)
  expect(4 * v).toBeGreaterThan(1.217)
  expect(4 * (v - u)).toBeLessThan(0.04)
  expect(surfaceIntervals(b, a, 0.005, probe)).toEqual([[1 - v, 1 - u]])
  expect(surfaceIntervals(a, b.clone().setX(1), 0.005, probe)).toEqual([])
})

test('finds repeated layers from above and leaves the solid support alone', () => {
  const root = new Group()
  const shape = new BoxGeometry(1, 0.02, 0.8)
  const sheets = new Mesh(
    mergeGeometries([0, 0.35, 0.7].map((y) => shape.clone().translate(0, y, 0))),
  )
  const base = new Mesh(new BoxGeometry(1, 0.15, 0.8))
  const core = new Mesh(new BoxGeometry(0.12, 0.8, 0.12))
  root.add(sheets, base, core)
  expect([...layeredSurfaceParts(root)]).toEqual([sheets])
  expect(layeredSurfaceParts(new Mesh(new BoxGeometry(0.9, 1.2, 0.6))).size).toBe(0)
})
