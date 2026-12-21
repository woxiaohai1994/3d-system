import { expect, test } from 'bun:test'
import {
  type BatchedMesh,
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three'
import { NodeBatchStore } from './store'
test('whole batch bounds follow late joins, far moves and releases', () => {
  const root = new Group()
  const store = new NodeBatchStore(() => root)
  const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  const join = (nodeId: string, x: number) =>
    store.join(
      [
        {
          nodeId,
          levelId: 'a',
          entries: [
            {
              nodeId,
              levelId: 'a',
              mesh,
              material: mesh.material,
              geometry: mesh.geometry,
              matrixInLevel: new Matrix4().makeTranslation(x, 0, 0),
              receiveShadow: true,
              castShadow: true,
            },
          ],
        },
      ],
      1,
    )
  join('first', 0)
  const batch = root.children[0] as BatchedMesh
  expect(batch.frustumCulled).toBe(true)
  expect(batch.sortObjects).toBe(false)
  batch.computeBoundingSphere()
  join('second', 80)
  expect(batch.boundingSphere).toBeNull()
  batch.computeBoundingSphere()
  expect(batch.boundingSphere?.containsPoint(new Vector3(80, 0, 0))).toBe(true)
  store.release('second')
  store.flushReleases()
  expect(batch.boundingSphere).toBeNull()
  batch.computeBoundingSphere()
  expect(batch.boundingSphere?.containsPoint(new Vector3(80, 0, 0))).toBe(false)
  store.disposeAll()
  mesh.material.transparent = true
  join('third', 0)
  expect((root.children[0] as BatchedMesh).sortObjects).toBe(true)
  store.disposeAll()
})
