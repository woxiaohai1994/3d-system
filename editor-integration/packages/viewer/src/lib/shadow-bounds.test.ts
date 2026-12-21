import { expect, test } from 'bun:test'
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from 'three'
import { ShadowBounds } from './shadow-bounds'

test('cached bounds match Three after moves, replacement, instance changes and removal', () => {
  const root = new Group(),
    child = new Group(),
    material = new MeshBasicMaterial()
  const mesh = new Mesh(new BoxGeometry(4, 3, 2), material)
  const copies = new InstancedMesh(new BoxGeometry(), material, 2)
  root.add(child, copies)
  child.add(mesh)
  const cache = new ShadowBounds()
  function compare() {
    const result = new Box3()
    cache.expand(result, root)
    expect(result.equals(new Box3().expandByObject(root))).toBe(true)
  }
  compare()
  compare()
  child.rotation.y = 1.5
  root.scale.set(2, 3, 0.7)
  mesh.position.x = 3
  compare()
  mesh.geometry = new BoxGeometry(4, 7, 1)
  compare()
  mesh.geometry.translate(4, 5, 6)
  compare()
  copies.setMatrixAt(1, new Matrix4().makeTranslation(-100, 0, 0))
  copies.boundingBox = null
  compare()
  root.remove(copies)
  compare()
  root.clear()
  compare()
})
