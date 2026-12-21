import { expect, test } from 'bun:test'
import {
  BatchedMesh,
  BoxGeometry,
  Group,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three'
import { cacheViewRanges } from './view-ranges'

test('opaque draw ranges follow alternating views, occlusion, transforms and geometry changes', () => {
  const material = new MeshBasicMaterial()
  const batch = new BatchedMesh(8, 128, 200, material)
  batch.sortObjects = false
  const id = batch.addGeometry(new BoxGeometry())
  const left = batch.addInstance(id),
    right = batch.addInstance(id)
  batch.setMatrixAt(right, new Matrix4().makeTranslation(20, 0, 0))
  const camera = new PerspectiveCamera(50, 1, 0.1, 50)
  const scene = new Scene()
  const raw = batch as unknown as {
    _multiDrawCount: number
    _indirectTexture: { image: { data: Uint32Array }; version: number }
  }
  const render = (x: number) => {
    camera.position.set(x, 0, 5)
    camera.updateMatrixWorld()
    batch.onBeforeRender(
      { isWebGPURenderer: true } as unknown as WebGLRenderer,
      scene,
      camera,
      batch.geometry,
      material,
      new Group(),
    )
    return Array.from(raw._indirectTexture.image.data.slice(0, raw._multiDrawCount))
  }
  cacheViewRanges(batch)
  expect(render(0)).toEqual([left])
  const version = raw._indirectTexture.version
  expect(render(0)).toEqual([left])
  expect(raw._indirectTexture.version).toBe(version)
  expect(render(20)).toEqual([right])
  expect(render(0)).toEqual([left])
  expect(render(20)).toEqual([right])
  batch.setVisibleAt(right, false)
  expect(render(20)).toEqual([])
  batch.setVisibleAt(right, true)
  batch.setMatrixAt(left, new Matrix4().makeTranslation(20, 0, 0))
  expect(render(20)).toEqual([left, right])
  batch.matrixWorld.makeTranslation(-20, 0, 0)
  expect(render(20)).toEqual([])
  expect(render(0)).toEqual([left, right])
  batch.setGeometryAt(id, new BoxGeometry().translate(30, 0, 0))
  expect(render(0)).toEqual([])
  batch.dispose()
  material.dispose()
})
