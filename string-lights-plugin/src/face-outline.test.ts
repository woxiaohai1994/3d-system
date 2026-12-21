import { expect, test } from 'bun:test'
import {
  Raycaster,
  Ray,
  Path,
  Shape,
  ShapeGeometry,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  Vector3,
} from 'three'
import {
  createFaceFollower,
  edgeAt,
  pickedFace,
  faceSection,
  faceLine,
  lineOffset,
  type FaceOutline,
} from './face-outline'

test('an imported pitch is one loop with a single low eave, even with a split seam and an unrelated coplanar island', () => {
  const geo = new BufferGeometry()
  geo.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        0, 3, 0, 4, 0, 0, 4, 0, 10, 0, 3, 0, 4, 0, 10, 0, 3, 10, 0, 3, 0, 0, 3, 10, -4, 0, 0, 0, 3,
        12, 4, 0, 12, 4, 0, 14,
      ],
      3,
    ),
  )
  const roof = new Mesh(geo)
  roof.position.set(1, 4, 2)
  const face = pickedFace(roof, 0, [4, 4.75, 6], new Vector3(0, 1, 0))!
  expect(face.corners).toHaveLength(4)
  expect(face.corners.every((p) => p[0] >= 1 && p[2] <= 12)).toBe(true)
  expect(face.corners[face.edge]![1]).toBe(4)
  expect(face.corners[(face.edge + 1) % 4]![1]).toBe(4)
  expect(edgeAt(face.corners, new Vector3(3, 5.5, 7)).distance).toBeGreaterThan(2)
  const ridge = pickedFace(roof, 1, [1.04, 6.97, 8])!
  expect(ridge.corners[ridge.edge]![1]).toBe(7)
  expect(ridge.corners[(ridge.edge + 1) % 4]![1]).toBe(7)
})

test('coplanar subdivisions are joined into single edges, unrelated clicks do not generate geometry', () => {
  const mesh = new Mesh(new BoxGeometry(2, 2, 2, 5, 5, 5))
  const face = pickedFace(mesh, 0, [1, 0.8, 0.8])!
  expect(face.corners).toHaveLength(4)
  expect(pickedFace(mesh, 0, [-1, 0, 0])).toBeUndefined()
  expect(pickedFace(mesh, 123456, [0, 0, 0])).toBeUndefined()
})

test('a thin raised trim over a broad surface selects the backing perimeter, not the seam', () => {
  const geo = new BufferGeometry()
  geo.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        -2, 0.02, 0, 2, 0.02, 0, 2, 0.02, 0.02, -2, 0.02, 0, 2, 0.02, 0.02, -2, 0.02, 0.02, -2, 0,
        -4, 2, 0, -4, 2, 0, 4, -2, 0, -4, 2, 0, 4, -2, 0, 4,
      ],
      3,
    ),
  )
  const face = pickedFace(new Mesh(geo), 0, [0.5, 0.02, 0.005], new Vector3(0, 1, 0))!
  expect(face.corners).toHaveLength(4)
  expect(face.corners.every((p) => Math.abs(p[2]) === 4)).toBe(true)
})

test('moving the eave on a sloped roof keeps both contacts coplanar, parallel and independent of the camera', () => {
  const roof: FaceOutline = {
    corners: [
      [0, 0, 0],
      [8, 0, 0],
      [6, 3, 4],
      [2, 3, 4],
    ],
    normal: [0, -0.8, 0.6],
    edge: 0,
  }
  const hit = new Vector3(4, 1.5, 2)
  for (const camera of [new Vector3(20, 8, 3), new Vector3(1, 1, 7)]) {
    const section = faceSection(roof, new Ray(camera, hit.clone().sub(camera).normalize()))!
    const moving = { ...roof, section }
    expect(lineOffset(moving)).toBeCloseTo(2.5, 6)
    for (const i of [0, 1]) {
      const [x, y, z] = faceLine(moving)[i]!
      expect(x).toBeCloseTo(i === 0 ? 1 : 7)
      expect(y).toBeCloseTo(1.5)
      expect(z).toBeCloseTo(2)
    }
    expect(faceLine(moving, 0)).toEqual(faceLine(roof))
  }
  expect(roof.section).toBeUndefined()
})
const view = (x: number, y: number) => new Ray(new Vector3(x, y, 2), new Vector3(0, 0, -1))
test('line placement respects notches and rejects off-face and grazing clicks', () => {
  const notch: FaceOutline = {
    corners: [
      [0, 0, 0],
      [8, 0, 0],
      [8, 5, 0],
      [5, 5, 0],
      [5, 2, 0],
      [3, 2, 0],
      [3, 5, 0],
      [0, 5, 0],
    ],
    normal: [0, 0, 1],
    edge: 0,
  }
  expect(faceSection(notch, view(2, 3))).toEqual([
    [0, 3, 0],
    [3, 3, 0],
  ])
  expect(faceSection(notch, view(6, 3))).toEqual([
    [5, 3, 0],
    [8, 3, 0],
  ])
  expect(faceSection(notch, view(4, 1))).toEqual([
    [0, 1, 0],
    [8, 1, 0],
  ])
  expect(faceSection(notch, view(4, 0))).toEqual(faceLine(notch))
  expect(faceSection(notch, view(4, 3))).toBeUndefined()
  expect(faceSection(notch, view(9, 2))).toBeUndefined()
  expect(faceSection(notch, new Ray(new Vector3(2, 2, 2), new Vector3(0, 1, 0)))).toBeUndefined()
})
test('an opening in a triangulated wall is excluded from the moving run', () => {
  const shape = new Shape()
  shape.moveTo(0, 0).lineTo(8, 0).lineTo(8, 6).lineTo(0, 6).closePath()
  const hole = new Path()
  hole.moveTo(3, 2).lineTo(3, 4).lineTo(5, 4).lineTo(5, 2).closePath()
  shape.holes.push(hole)
  const mesh = new Mesh(new ShapeGeometry(shape))
  const hit = view(2, 1)
  const first = mesh.geometry.index!.getX(0)
  const pos = new Vector3().fromBufferAttribute(mesh.geometry.attributes.position!, first)
  const face = pickedFace(mesh, 0, pos.toArray())!
  expect(face.holes).toHaveLength(1)
  face.edge = edgeAt(face.corners, new Vector3(4, 0, 0)).index
  expect(faceSection(face, view(4, 3))).toBeUndefined()
  expect(
    faceSection(face, view(6, 3))!
      .map((p) => p[0])
      .sort(),
  ).toEqual([5, 8])
  expect(
    faceSection(face, hit)!
      .map((p) => p[0])
      .sort(),
  ).toEqual([0, 8])
})

test('a continuous hover can cross a roof, a thin fascia, and the end face without selecting any of them', () => {
  const follow = createFaceFollower()
  const roof = new Mesh(new BoxGeometry(8, 0.2, 3, 4, 1, 2))
  const sample = (eye: Vector3, dir: Vector3, near?: (f: FaceOutline) => number | undefined) => {
    roof.updateMatrixWorld()
    const raycaster = new Raycaster(eye, dir)
    const hit = raycaster.intersectObject(roof)[0]!
    return follow(
      { object: roof, point: hit.point.toArray(), faceIndex: hit.faceIndex! },
      raycaster.ray,
      near,
    )!
  }
  const pitch = sample(new Vector3(0, 4, 0), new Vector3(0, -1, 0))
  expect(pitch.normal[1]).toBeCloseTo(1)
  const front = (x: number, y: number, edge?: (f: FaceOutline) => number | undefined) =>
    sample(new Vector3(x, y, 4), new Vector3(0, 0, -1), edge)
  const upper = front(-3, 0.099, (f) => edgeAt(f.corners, new Vector3(0, 0.1, 1.5)).index)
  const center = front(0, 0)
  const lower = front(3, -0.099, (f) => edgeAt(f.corners, new Vector3(0, -0.1, 1.5)).index)
  expect(upper.corners).toBe(center.corners)
  expect(lower.corners).toBe(center.corners)
  expect(upper.edge).toBe(lower.edge)
  for (const [face, height] of [
    [upper, 0.099],
    [center, 0],
    [lower, -0.099],
  ] as const) {
    expect(face.normal[2]).toBeCloseTo(1)
    for (const p of face.section!) {
      expect(p[1]).toBeCloseTo(height, 6)
      expect(p[2]).toBeCloseTo(1.5)
    }
    expect(lineOffset(face)).toBeCloseTo(height + 0.1, 6)
    expect(Math.abs(face.section![0][0] - face.section![1][0])).toBeCloseTo(8)
  }
  const end = sample(new Vector3(6, 0, 0), new Vector3(-1, 0, 0))
  expect(end.normal[0]).toBeCloseTo(1)
  expect(end.section!.every((p) => Math.abs(p[0] - 4) < 1e-6)).toBe(true)
})

test('changing direction keeps the line through the pointer, and moving the model invalidates its plane', () => {
  const follow = createFaceFollower()
  const mesh = new Mesh(new BoxGeometry(6, 4, 1))
  const pick = (x: number, y: number, near?: (f: FaceOutline) => number | undefined) => {
    mesh.updateMatrixWorld()
    const caster = new Raycaster(new Vector3(x, y, 5), new Vector3(0, 0, -1))
    const hit = caster.intersectObject(mesh)[0]!
    return follow(
      { object: mesh, point: hit.point.toArray(), faceIndex: hit.faceIndex! },
      caster.ray,
      near,
    )!
  }
  const left = pick(-2.98, 0, (f) => edgeAt(f.corners, new Vector3(-3, 0, 0.5)).index)
  expect(left.section![0][0]).toBeCloseTo(-2.98)
  const inside = pick(0.8, 1)
  expect(inside.section![0][0]).toBeCloseTo(0.8)
  expect(inside.section![1][0]).toBeCloseTo(0.8)
  mesh.position.z = 2
  const moved = pick(0.8, 1)
  expect(moved.section![0][2]).toBeCloseTo(2.5)
  expect(moved.corners).not.toBe(inside.corners)
  mesh.geometry = new BoxGeometry(6, 4, 2)
  expect(pick(0.8, 1).section![0][2]).toBeCloseTo(3)
})

test('face hover follows the outline without an inner run and switches back to line picking', () => {
  const follow = createFaceFollower()
  const mesh = new Mesh(new BoxGeometry(6, 4, 1, 3, 3))
  const sample = (x: number, outline: boolean) => {
    const caster = new Raycaster(new Vector3(x, 0, 5), new Vector3(0, 0, -1))
    const hit = caster.intersectObject(mesh)[0]!
    return follow(
      { object: mesh, point: hit.point.toArray(), faceIndex: hit.faceIndex! },
      caster.ray,
      outline ? 'outline' : undefined,
    )!
  }
  const run = sample(-2, false)
  const perimeter = sample(-2, true)
  expect(perimeter.corners).toEqual(run.corners)
  expect(perimeter.section).toBeUndefined()
  expect(sample(2, true)).toBe(perimeter)
  expect(sample(1, false).section).toHaveLength(2)
})
