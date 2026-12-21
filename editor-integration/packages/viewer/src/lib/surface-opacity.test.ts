import { expect, test } from 'bun:test'
import { DataTexture, Mesh, MeshBasicMaterial, PlaneGeometry, Ray, Vector3 } from 'three'
import { createSurfaceQuery } from './surface-query'

test('cutout sampling follows UV transforms, version changes and visible hits behind a hole', () => {
  const pixels = new Uint8Array([255, 255, 255, 0, 255, 0, 255, 255])
  const map = new DataTexture(pixels, 2, 1)
  const material = new MeshBasicMaterial({ map, alphaTest: 0.5 })
  const front = new Mesh(new PlaneGeometry(2, 2), material)
  const back = new Mesh(front.geometry, new MeshBasicMaterial())
  back.position.z = -0.3
  const targets = [
    { id: 'front', object: front },
    { id: 'back', object: back },
  ]
  const cast = createSurfaceQuery()
  const sample = (x: number) =>
    cast(new Ray(new Vector3(x, 0, 1), new Vector3(0, 0, -1)), targets)?.targetId
  expect(sample(-0.5)).toBe('back')
  expect(sample(0.5)).toBe('front')
  map.offset.x = 0.5
  expect(sample(-0.5)).toBe('front')
  map.offset.x = 0
  map.image = { width: 2, height: 1, data: new Uint8Array(8).fill(255) }
  map.needsUpdate = true
  expect(sample(-0.5)).toBe('front')
  material.alphaMap = new DataTexture(pixels, 2, 1)
  expect(sample(0.5)).toBe('back')
  material.alphaTest = 0
  expect(sample(0.5)).toBe('front')
  map.dispose()
  material.alphaMap.dispose()
  front.geometry.dispose()
  material.dispose()
  back.material.dispose()
})
