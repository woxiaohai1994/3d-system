import { expect, test } from 'bun:test'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Sphere,
  SphereGeometry,
  Vector3,
} from 'three'
import { distantDetail, instanceDetail, withinPixelBudget } from './mesh-detail'

test('far geometry reuses vertex attributes and never edits the source or its index', async () => {
  await MeshoptSimplifier.ready
  const source = new SphereGeometry(0.2, 40, 24)
  const index = source.index!
  const original = index.array.slice()
  const low = distantDetail(source)!
  expect(low.geometry.index!.count).toBeLessThan(index.count / 2)
  expect(low.geometry.getAttribute('position')).toBe(source.getAttribute('position'))
  expect(low.geometry.getAttribute('normal')).toBe(source.getAttribute('normal'))
  expect(distantDetail(source)).toBe(low)
  expect(index.array).toEqual(original)
  expect(Math.max(...low.geometry.index!.array)).toBeLessThan(source.getAttribute('position').count)
  let disposed = 0
  low.geometry.addEventListener('dispose', () => disposed++)
  source.dispose()
  expect(disposed).toBe(1)
  expect(distantDetail(source)).not.toBe(low)
})
test('camera proximity, protected light meshes and multi-material geometry use source detail', async () => {
  await MeshoptSimplifier.ready
  expect(distantDetail(new BoxGeometry(1, 1, 1, 25, 25, 25))).toBeNull()
  const source = new SphereGeometry(0.2, 40, 24)
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000)
  const mesh = new InstancedMesh(source, undefined, 2)
  const far = new Matrix4().makeTranslation(0, 0, -45)
  mesh.setMatrixAt(0, far)
  mesh.setMatrixAt(1, far)
  expect(instanceDetail(mesh, camera, 1080)).toBeTruthy()
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, -1))
  expect(instanceDetail(mesh, camera, 1080)).toBeNull()
  mesh.setMatrixAt(1, far)
  mesh.userData.pascalKeepMaterialInClay = true
  expect(instanceDetail(mesh, camera, 1080)).toBeNull()
  expect(mesh.geometry).toBe(source)
})
test('projected error uses the active viewport, world scale and hysteresis', () => {
  const sphere = new Sphere(new Vector3(), 0.5)
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100)
  const pose = new Matrix4().makeTranslation(0, 0, -7)
  expect(withinPixelBudget(sphere, pose, camera, 1080, 0.005, false)).toBe(false)
  expect(withinPixelBudget(sphere, pose, camera, 1080, 0.005, true)).toBe(true)
  expect(withinPixelBudget(sphere, pose, camera, 540, 0.005, false)).toBe(true)
  expect(withinPixelBudget(sphere, pose.makeScale(2, 2, 2), camera, 540, 0.005, false)).toBe(false)
})
