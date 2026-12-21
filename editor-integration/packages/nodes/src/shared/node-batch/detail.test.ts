import { expect, test } from 'bun:test'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import {
  type BatchedMesh,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  SphereGeometry,
} from 'three'
import { NodeBatchStore } from './store'

test('the same batch can mix near and distant instances and restore full export detail', async () => {
  await MeshoptSimplifier.ready
  const root = new Group()
  const store = new NodeBatchStore(() => root)
  const geometry = new SphereGeometry(0.2, 40, 24)
  const material = new MeshStandardMaterial()
  const sourceIndex = geometry.index
  const entries = [1, 45].map((depth) => ({
    levelId: 'a',
    nodeId: 'item-' + depth,
    mesh: new Mesh(geometry, material),
    geometry,
    material,
    castShadow: true,
    receiveShadow: true,
    matrixInLevel: new Matrix4().makeTranslation(0, 0, -depth),
  }))
  store.join(
    entries.map((entry) => ({ ...entry, entries: [entry] })),
    2,
  )
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000)
  const batch = root.children[0] as BatchedMesh
  const full = batch.getGeometryIdAt(0)
  store.updateDetail(camera, 1080, false)
  expect(batch.getGeometryIdAt(0)).toBe(full)
  expect(batch.getGeometryIdAt(1)).not.toBe(full)
  camera.position.z = -44
  camera.updateMatrixWorld()
  store.updateDetail(camera, 1080, false)
  expect(batch.getGeometryIdAt(1)).toBe(full)
  camera.position.z = 0
  camera.updateMatrixWorld()
  store.updateDetail(camera, 1080, false)
  expect(batch.getGeometryIdAt(1)).not.toBe(full)
  store.updateDetail(camera, 1080, true)
  expect(batch.getGeometryIdAt(1)).toBe(full)
  expect(root.children).toEqual([batch])
  expect(entries[0]!.mesh.geometry.index).toBe(sourceIndex)
  batch.dispose()
  geometry.dispose()
  material.dispose()
})
