import { expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'
import { createUsdzScene, disposeExportResources } from './portable-export'

for (const indexed of [true, false])
  test(
    'USDZ binds each material on its own mesh and keeps source groups, indexed=' + indexed,
    async () => {
      const base = new BufferGeometry()
      base.setAttribute(
        'position',
        new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
      )
      base.setAttribute(
        'uv',
        new BufferAttribute(new Uint8Array([0, 0, 255, 0, 255, 255, 0, 128]), 2, true),
      )
      base.setIndex([0, 1, 2, 2, 3, 0])
      base.computeVertexNormals()
      base.addGroup(0, 3, 1)
      base.addGroup(3, 3, 0)
      const src = new Mesh(indexed ? base : base.toNonIndexed(), [
        new MeshStandardMaterial({ color: 0x123456 }),
        new MeshStandardMaterial({ color: 0x789abc }),
      ])
      src.position.x = 2
      src.name = 'combined'
      src.add(new Group())
      const root = createUsdzScene(src)
      try {
        expect(root.name).toBe('combined')
        expect(root.children.length).toBe(3)
        const parts = root.children.filter((child) => child instanceof Mesh) as Mesh<
          BufferGeometry,
          MeshStandardMaterial
        >[]
        expect(parts.map((p) => p.material.color.getHex())).toEqual([0x123456, 0x789abc])
        expect(parts[0]!.geometry.getAttribute('position').getX(0)).toBeCloseTo(3)
        expect(parts[0]!.geometry.getAttribute('uv').getY(1)).toBeCloseTo(128 / 255, 6)
        expect(src.geometry.groups.map((g) => g.materialIndex)).toEqual([1, 0])
        expect(src.geometry.getAttribute('position').getX(0)).toBe(0)
        const archive = unzipSync(await new USDZExporter().parseAsync(root))
        expect(Object.keys(archive).filter((k) => k.startsWith('geometries/'))).toHaveLength(2)
        for (const bytes of Object.values(archive))
          expect(strFromU8(bytes)).not.toContain('GeomSubset')
      } finally {
        disposeExportResources(root)
        disposeExportResources(src)
        if (!indexed) base.dispose()
      }
    },
  )
