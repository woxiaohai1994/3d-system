import { type BufferGeometry, type Object3D, SkinnedMesh } from 'three'

// Keep the very same animated skeleton in both views. Index only the arm
// triangles for the eye camera, so the lens never sees the inside of a head.
const meshes = new WeakMap<BufferGeometry, { body: BufferGeometry; arms: BufferGeometry }>()
export function armView(model: Object3D, onlyArms: boolean) {
  const root = model.getObjectByName('WalkthroughActor')
  root?.traverse((obj) => {
    if (!(obj instanceof SkinnedMesh) || !obj.visible) return
    const body = obj.geometry
    let pair = meshes.get(body)
    if (!pair && onlyArms) {
      const { index } = body
      if (!index) return
      const bone = body.getAttribute('skinIndex')
      const armBones = obj.skeleton.bones.map((b) => /^(upperarm|lowerarm|hand)_/.test(b.name))
      const triangles: number[] = []
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i),
          b = index.getX(i + 1),
          c = index.getX(i + 2)
        if (armBones[bone.getX(a)] && armBones[bone.getX(b)] && armBones[bone.getX(c)])
          triangles.push(a, b, c)
      }
      const arms = body.clone()
      arms.setIndex(triangles)
      pair = { body, arms }
      meshes.set(body, pair)
      meshes.set(arms, pair)
    }
    if (pair) obj.geometry = onlyArms ? pair.arms : pair.body
  })
}
