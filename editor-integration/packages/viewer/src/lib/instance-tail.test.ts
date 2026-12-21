import { expect, test } from 'bun:test'
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  PerspectiveCamera,
  Texture,
  WebGPUCoordinateSystem,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { visibleInstanceCount } from './instance-tail'

function setup() {
  const camera = new PerspectiveCamera(90, 1, 0.1, 100)
  camera.coordinateSystem = WebGPUCoordinateSystem
  camera.updateProjectionMatrix()
  const material = new MeshStandardNodeMaterial()
  const mesh = new InstancedMesh(new BoxGeometry(), material, 4)
  const put = (i: number, x: number, z = -5) =>
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, 0, z))
  put(0, 12)
  put(1, 0)
  put(2, 11)
  put(3, 10)
  return { camera, mesh, put, material }
}

test('each view trims only the invisible suffix and keeps original instance indices', () => {
  const { camera, mesh, put } = setup()
  expect(visibleInstanceCount(mesh, camera)).toBe(2)
  camera.position.x = 10
  camera.updateMatrixWorld()
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  camera.position.x = 0
  camera.updateMatrixWorld()
  put(1, 12)
  expect(visibleInstanceCount(mesh, camera)).toBe(0)
  mesh.matrixWorld.makeTranslation(-10, 0, 0)
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
})
test('bounds crossing a side or near plane remain visible, even with a shifted projection', () => {
  const { camera, mesh, put } = setup()
  put(3, 5.75)
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  put(3, 0, -0.05)
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  put(3, 0, 1)
  expect(visibleInstanceCount(mesh, camera)).toBe(2)
  camera.setViewOffset(100, 100, 100, 0, 100, 100)
  expect(visibleInstanceCount(mesh, camera)).toBe(3)
})
test('wind, displacement, custom projections and opt-out meshes keep the original count', () => {
  const { camera, mesh, material } = setup()
  mesh.frustumCulled = false
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  Object.assign(material, { windNode: {} })
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  Object.assign(material, { windNode: null })
  expect(visibleInstanceCount(mesh, camera)).toBe(2)
  material.displacementMap = new Texture()
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
  material.displacementMap = null
  Object.assign(camera, { isArrayCamera: true })
  expect(visibleInstanceCount(mesh, camera)).toBe(4)
})
