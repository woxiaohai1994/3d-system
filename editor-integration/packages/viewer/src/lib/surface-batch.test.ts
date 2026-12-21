import { expect, test } from 'bun:test'
import {
  BackSide,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Ray,
  Vector3,
} from 'three'
import { createSurfaceQuery, registerSurfaceSource } from './surface-query'

const forward = new Ray(new Vector3(0.1, 0, 2), new Vector3(0, 0, -1))

test('batch probes find the next visible triangle of a detached cutout through both sides', () => {
  const positions = [-1, -1, 0, 1, -1, 0, 0, 1, 0, -1, -1, 1, 1, -1, 1, 0, 1, 1]
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute(
    'uv',
    new Float32BufferAttribute(
      [0.75, 0.5, 0.75, 0.5, 0.75, 0.5, 0.25, 0.5, 0.25, 0.5, 0.25, 0.5],
      2,
    ),
  )
  const map = new DataTexture(new Uint8Array([255, 255, 255, 0, 255, 255, 255, 255]), 2, 1)
  const material = new MeshBasicMaterial({ map, alphaTest: 0.5, side: DoubleSide })
  const leaf = new Mesh(geometry, material)
  const owner = new Group()
  owner.scale.set(0.7, 1.2, 1.5)
  owner.position.z = -0.5
  const unregister = registerSurfaceSource(owner, () => leaf)
  try {
    const cast = createSurfaceQuery()
    const shoot = (ray: Ray, batch: boolean, near = 0, far = Infinity) =>
      cast(ray, [{ id: 'canopy', object: owner }], { batch, near, far })
    const reverse = new Ray(new Vector3(0.1, 0, -2), new Vector3(0, 0, 1))
    for (const side of [FrontSide, BackSide, DoubleSide] as const) {
      material.side = side
      for (const ray of [forward, reverse]) {
        const hit = shoot(ray, true)
        expect(hit?.point).toEqual(shoot(ray, false)?.point)
        expect(hit?.normal).toEqual(shoot(ray, false)?.normal)
      }
    }
    expect(shoot(forward, true)?.distance).toBeCloseTo(2.5)
    expect(shoot(forward, true, 0, 2.49)).toBeNull()
    material.alphaTest = 0
    expect(shoot(forward, true)?.distance).toBeCloseTo(1)
    expect(shoot(forward, true, 1.01)?.distance).toBeCloseTo(2.5)
    expect(geometry.index).toBeNull()
    expect(geometry.boundsTree).toBeUndefined()
    expect(leaf.raycast).toBe(Mesh.prototype.raycast)
  } finally {
    unregister()
    geometry.dispose()
    material.dispose()
    map.dispose()
  }
})

test('batch probes follow position edits, draw ranges, layer changes and transforms', () => {
  const geometry = new PlaneGeometry(2, 2, 5, 5)
  const index = geometry.index!.array.slice()
  const mesh = new Mesh(geometry, new MeshBasicMaterial())
  const cast = createSurfaceQuery()
  const shoot = () => cast(forward, [{ id: 'sheet', object: mesh }], { batch: true })
  expect(shoot()?.distance).toBeCloseTo(2)
  geometry.translate(0, 0, 1)
  expect(shoot()?.distance).toBeCloseTo(1)
  geometry.setDrawRange(0, 3)
  expect(shoot()).toBeNull()
  geometry.setDrawRange(0, Infinity)
  mesh.position.z = -2
  expect(shoot()?.distance).toBeCloseTo(3)
  mesh.layers.set(31)
  expect(shoot()).toBeNull()
  expect(geometry.index!.array).toEqual(index)
  geometry.dispose()
  mesh.material.dispose()
})

test('custom and morph raycasts retain their own geometry in batch mode', () => {
  const geometry = new PlaneGeometry(2, 2)
  const moved = geometry.attributes.position!.clone()
  moved.applyMatrix4(new Matrix4().makeTranslation(0, 0, 1))
  geometry.morphAttributes.position = [moved]
  const mesh = new Mesh(geometry, new MeshBasicMaterial())
  const cast = createSurfaceQuery()
  const shoot = () => cast(forward, [{ id: 'leaf', object: mesh }], { batch: true })
  mesh.morphTargetInfluences![0] = 0.5
  expect(shoot()?.distance).toBeCloseTo(1.5)
  mesh.morphTargetInfluences![0] = 1
  expect(shoot()?.distance).toBeCloseTo(1)
  geometry.morphAttributes = {}
  mesh.morphTargetInfluences = undefined
  mesh.raycast = () => {}
  expect(shoot()).toBeNull()
  geometry.dispose()
  mesh.material.dispose()
})
