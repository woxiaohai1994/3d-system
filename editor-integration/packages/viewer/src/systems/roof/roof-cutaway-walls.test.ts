import { expect, test } from 'bun:test'
import { RoofSegmentNode } from '@pascal-app/core'
import { DoubleSide, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { temporarilyShowShadowOnly } from '../../lib/scene-visibility'
import { RoofCutawayWalls } from './roof-cutaway-walls'
import { generateRoofSegmentGeometry } from './roof-system'

test('a roof without separate wall nodes retains its far wall on either side and a low perimeter', () => {
  const segment = RoofSegmentNode.parse({
    roofType: 'flat',
    width: 7.2,
    depth: 5.2,
    wallHeight: 2.6,
    wallThickness: 0.1,
  })
  const source = generateRoofSegmentGeometry(segment)
  const materials = Array.from({ length: 4 }, () => new MeshStandardMaterial({ side: DoubleSide }))
  const mesh = new Mesh(source, materials)
  const walls = new RoofCutawayWalls()
  const empty = generateRoofSegmentGeometry({ ...segment, wallShell: 'omit' })
  try {
    walls.update(mesh)
    const parts = [...mesh.children]
    expect(parts.length).toBe(2)
    const hits = (origin: Vector3, direction: Vector3) =>
      new Raycaster(origin, direction).intersectObjects(parts)
    for (const side of [1, -1]) {
      const dir = new Vector3(0, 0, -side)
      expect(hits(new Vector3(0.4, 1, 8 * side), dir)[0]!.point.z).toBeCloseTo(-side * 2.55, 2)
      expect(hits(new Vector3(0.4, 0.1, 8 * side), dir)[0]!.point.z).toBeCloseTo(side * 2.65, 2)
    }
    const down = new Vector3(0, -1, 0)
    expect(hits(new Vector3(0.4, 8, 0), down)).toHaveLength(0)
    expect(hits(new Vector3(0.4, 8, 2.6), down)[0]!.point.y).toBeCloseTo(0.2, 3)
    const restore = temporarilyShowShadowOnly(mesh)
    expect(hits(new Vector3(0.4, 8, 2.6), down)).toHaveLength(0)
    restore()
    walls.update(mesh)
    expect(mesh.children[0]).toBe(parts[0])
    expect(mesh.geometry).toBe(source)
    expect(materials[2]!.side).toBe(DoubleSide)
    mesh.geometry = empty
    walls.update(mesh)
    expect(mesh.children).toHaveLength(0)
  } finally {
    walls.releaseExcept(new Set())
    source.dispose()
    empty.dispose()
    for (const material of materials) material.dispose()
  }
})
