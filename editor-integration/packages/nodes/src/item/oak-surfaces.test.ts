import { expect, test } from 'bun:test'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { prepareOakSurfaces } from './oak-surfaces'

test('imported surfaces retain authored slots and UVs, missing UVs get planar projection once', () => {
  const root = new Group()
  const base = new MeshStandardMaterial({ color: '#995522' })
  const painted = new MeshStandardMaterial({ name: 'slot_窗框' })
  const a = new Mesh(new BoxGeometry(), base)
  const b = new Mesh(new BoxGeometry(), [base, painted])
  a.geometry.deleteAttribute('uv')
  const authored = b.geometry.getAttribute('uv')
  root.add(a, b)
  prepareOakSurfaces(root)
  const uv = a.geometry.getAttribute('uv')
  expect(uv.count).toBe(a.geometry.getAttribute('position').count)
  expect(uv.array.every(Number.isFinite)).toBe(true)
  expect(new Set(uv.array).size).toBeGreaterThan(1)
  expect(b.geometry.getAttribute('uv')).toBe(authored)
  expect(base.name).toBe('slot_部件1')
  expect(base.color.getHexString()).toBe('995522')
  expect(painted.name).toBe('slot_窗框')
  prepareOakSurfaces(root)
  expect(a.geometry.getAttribute('uv')).toBe(uv)
})
