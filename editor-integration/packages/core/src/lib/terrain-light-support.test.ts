import { expect, test } from 'bun:test'
import { BuildingNode, LevelNode, SiteNode, SlabNode } from '../schema'
import { createTerrainField, normalAt, flattenPatch, applyHeightPatch } from './terrain-field'
import { encodeTerrainField } from './terrain-codec'
import { isSoilCover, levelBaseNormalAt } from './terrain-support'
test('ground normals go through both the building rotation and the level datum', () => {
  const base = createTerrainField({ cols: 17, rows: 17, spacing: 1, origin: [-8, -8] })
  const field = applyHeightPatch(
    base,
    flattenPatch(base, { minX: 2, minZ: 2, maxX: 5, maxZ: 5 }, 2.5)!,
  )
  const site = SiteNode.parse({ terrain: encodeTerrainField(field) })
  const building = BuildingNode.parse({
    parentId: site.id,
    position: [1, 0, 3],
    rotation: [0, Math.PI / 2, 0],
  })
  const level = LevelNode.parse({ parentId: building.id, level: 0 })
  const upper = LevelNode.parse({ parentId: building.id, level: 1 })
  building.children = [level.id, upper.id]
  const nodes = { [site.id]: site, [building.id]: building, [level.id]: level, [upper.id]: upper }
  const normal = levelBaseNormalAt(nodes, level.id, 0, 1)
  const expected = normalAt(field, 2, 3)
  expect(Math.abs(expected[0])).toBeGreaterThan(0.01)
  expect(normal[0]).toBeCloseTo(-expected[2], 6)
  expect(normal[1]).toBeCloseTo(expected[1], 6)
  expect(normal[2]).toBeCloseTo(expected[0], 6)
  expect(levelBaseNormalAt(nodes, upper.id, 0, 1)).toEqual([0, 1, 0])
})

test('only tagged lawn slabs touching grade admit soil contact, regardless of name and tint', () => {
  const slab = SlabNode.parse({
    polygon: [
      [0, 0],
      [3, 0],
      [3, 4],
      [0, 4],
    ],
    name: 'Lawn',
    elevation: 0.006,
    thickness: 0.09,
    slots: { surface: 'library:preset-sage' },
  })
  expect(isSoilCover(slab)).toBe(false)
  const soil = { ...slab, name: 'x', metadata: { assemblyPart: { role: 'lawn' } } }
  expect(isSoilCover(soil)).toBe(true)
  expect(isSoilCover({ ...soil, elevation: 0.3 })).toBe(false)
  expect(isSoilCover({ ...soil, recessed: true })).toBe(false)
  expect(isSoilCover({ ...soil, metadata: { assemblyPart: { role: 'floor' } } })).toBe(false)
})
