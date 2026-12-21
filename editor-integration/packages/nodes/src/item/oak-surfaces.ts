import { BufferAttribute, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'

// Tag only imported Oak meshes. Keep authored UVs, vertex paint and material
// appearance until the user paints a specific slot.
export function prepareOakSurfaces(root: Object3D) {
  const ids = new Map<MeshStandardMaterial, string>()
  root.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    for (const material of [mesh.material].flat() as MeshStandardMaterial[]) {
      if (material.name.startsWith('slot_')) continue
      // The editable slot label must not erase the authored surface identity.
      material.userData.sourceMaterialName ??= material.name
      const role = material.transparent
        ? '玻璃'
        : material.metalness > 0.45
          ? '金属'
          : material.map
            ? '饰面'
            : '部件'
      if (!ids.has(material)) ids.set(material, `slot_${role}${ids.size + 1}`)
      material.name = ids.get(material)!
    }
    const g = mesh.geometry
    const p = g.getAttribute('position')
    if (!p || g.hasAttribute('uv')) return
    if (!g.hasAttribute('normal')) g.computeVertexNormals()
    const n = g.getAttribute('normal')
    const uv = new BufferAttribute(new Float32Array(p.count * 2), 2)
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(n.getX(i)),
        y = Math.abs(n.getY(i)),
        z = Math.abs(n.getZ(i))
      if (y >= x && y >= z) uv.setXY(i, p.getX(i), p.getZ(i))
      else uv.setXY(i, x >= z ? p.getZ(i) : p.getX(i), p.getY(i))
    }
    g.setAttribute('uv', uv)
  })
}
