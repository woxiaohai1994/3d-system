import type { Mesh, Object3D } from 'three'
import type { MeshStandardNodeMaterial } from 'three/webgpu'

export type LightDisplayMaterial = MeshStandardNodeMaterial

// White, unlit clay and solid mode all use the viewer's shared draw parameters.
// Keeping the original mesh intact also preserves animated emission and instance colours.
export function applyLightShading(group: Object3D) {
  const tagged: Mesh[] = []
  group.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh || mesh.userData.pascalKeepMaterialInClay) return
    mesh.userData.pascalKeepMaterialInClay = true
    tagged.push(mesh)
  })
  return () => {
    for (const mesh of tagged) delete mesh.userData.pascalKeepMaterialInClay
  }
}
