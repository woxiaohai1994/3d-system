// @ts-expect-error — bun:test is provided by the Bun runtime; viewer does not
// include Bun ambient types in its production declaration build.
import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Mesh, Raycaster, SkinnedMesh, Vector3 } from 'three'
import { indexLoadedItemMesh, isSceneBvhExcluded } from './scene-bvh'

describe('late static item picking', () => {
  test('shared geometry keeps triangle ordering, world-space hits and a single tree', () => {
    const geometry = new BoxGeometry(2, 2, 2, 20, 20, 20)
    const index = geometry.index!.array.slice()
    const original = new Mesh(geometry)
    original.userData.pascalItemMaterialCapture = { captured: true }
    const instance = original.clone()
    instance.position.z = -5
    instance.updateMatrixWorld()
    const ray = new Raycaster(new Vector3(0.14, 0.22, 5), new Vector3(0, 0, -1))
    const hits = () =>
      ray.intersectObjects([original, instance]).map((hit) => [hit.distance, hit.faceIndex])
    const expected = hits()
    expect(expected.length).toBe(2)
    indexLoadedItemMesh(original)
    const tree = geometry.boundsTree
    expect(tree).toBeDefined()
    indexLoadedItemMesh(instance)
    expect(geometry.boundsTree).toBe(tree)
    expect(instance.raycast).toBe(original.raycast)
    expect(geometry.index!.array).toEqual(index)
    expect(hits()).toEqual(expected)
  })

  test('deforming, procedural, excluded and custom pick targets are untouched', () => {
    const geometry = new BoxGeometry(2, 2, 2, 20, 20, 20)
    const custom = new Mesh(geometry)
    custom.raycast = () => {}
    const annotation = new Mesh(geometry)
    annotation.userData.excludeFromBvh = true
    const morph = new Mesh(geometry)
    morph.morphTargetInfluences = [0]
    indexLoadedItemMesh(new Mesh(geometry))
    for (const mesh of [custom, annotation, morph, new SkinnedMesh(geometry)]) {
      const previous = mesh.raycast
      mesh.userData.pascalItemMaterialCapture = { captured: true }
      indexLoadedItemMesh(mesh)
      expect(mesh.raycast).toBe(previous)
    }
    expect(geometry.boundsTree).toBeFalsy()
  })
})

describe('scene BVH exclusions', () => {
  test('keeps annotation meshes on their normal raycast path', () => {
    expect(isSceneBvhExcluded(new Mesh())).toBe(false)

    const annotation = new Mesh()
    annotation.userData.excludeFromBvh = true

    expect(isSceneBvhExcluded(annotation)).toBe(true)
  })
})
