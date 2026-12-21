import { expect, test } from 'bun:test'
import { InstancedMesh, Mesh } from 'three'
import type { MeshStandardNodeMaterial } from 'three/webgpu'
import { buildLightGeometry } from './geometry'
import { parseLightSettings } from './schema'
import { applyLightShading } from './shading'

test('clay preserves the entire strand and releases the exception when switching views', () => {
  const built = buildLightGeometry(parseLightSettings({ distribution: 'count', count: 4 }))
  const parts: Mesh[] = []
  built.group.traverse((child) => {
    if (child instanceof Mesh) parts.push(child)
  })
  const originals = parts.map((part) => ({
    part,
    original: part.material as MeshStandardNodeMaterial,
  }))
  const bulb = parts.find(
    (part) => part instanceof InstancedMesh && part.geometry.hasAttribute('lightEmission'),
  ) as InstancedMesh
  const colors = bulb.instanceColor
  expect(parts.length).toBeGreaterThan(1)
  const restore = applyLightShading(built.group)
  for (const { part, original } of originals) {
    expect(part.userData.pascalKeepMaterialInClay).toBe(true)
    expect(part.material).toBe(original)
  }
  expect(bulb.instanceColor).toBe(colors)
  restore()
  expect(parts.every((part) => !part.userData.pascalKeepMaterialInClay)).toBe(true)
  expect(bulb.instanceColor).toBe(colors)
  expect(originals.every(({ part, original }) => part.material === original)).toBe(true)
  built.dispose()
})

test('original lamp material survives remounts and is released with the strand', () => {
  const built = buildLightGeometry(parseLightSettings({ distribution: 'count', count: 4 }))
  const mesh = built.group.getObjectByProperty('isMesh', true) as Mesh
  const solid = () => applyLightShading(built.group)
  const restore = solid()
  const first = mesh.material as MeshStandardNodeMaterial
  let disposed = 0
  first.addEventListener('dispose', () => disposed++)
  restore()
  const revert = solid()
  expect(mesh.material).toBe(first)
  revert()
  expect(disposed).toBe(0)
  built.dispose()
  expect(disposed).toBe(1)
})
