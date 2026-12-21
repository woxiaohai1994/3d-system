import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  type InstancedMesh,
  Matrix4,
  type Sphere,
  Vector3,
} from 'three'

type Detail = { geometry: BufferGeometry; error: number }
const variants = new WeakMap<BufferGeometry, Detail | null>()
let available = false
if (MeshoptSimplifier.supported)
  MeshoptSimplifier.ready.then(
    () => {
      available = true
    },
    () => {},
  )

// Only immutable, indexed triangle meshes qualify. Full resolution remains
// authoritative for scene queries, attachment, animation and export.
export function distantDetail(source: BufferGeometry): Detail | null {
  if (!available) return null
  if (variants.has(source)) return variants.get(source) ?? null
  variants.set(source, null)
  const position = source.attributes.position,
    index = source.index
  if (
    !index ||
    !position ||
    index.count < 2400 ||
    index.count > 360000 ||
    index.count % 3 ||
    source.groups.length ||
    source.drawRange.start !== 0 ||
    source.drawRange.count < index.count ||
    source.attributes.skinIndex ||
    Object.keys(source.morphAttributes).length
  )
    return null
  const positions = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    positions[3 * i] = position.getX(i)
    positions[3 * i + 1] = position.getY(i)
    positions[3 * i + 2] = position.getZ(i)
  }
  const indices = Uint32Array.from(index.array)
  const span = MeshoptSimplifier.getScale(positions, 3)
  if (!(span > 0) || !Number.isFinite(span)) return null
  const [reduced, error] = MeshoptSimplifier.simplify(
    indices,
    positions,
    3,
    3 * Math.floor((index.count * 0.16) / 3),
    index.count > 12000 ? 0.009 : 0.035,
    ['Permissive'],
  )
  if (!reduced.length || reduced.length > index.count * 0.67) return null
  const geometry = new BufferGeometry()
  for (const [key, attr] of Object.entries(source.attributes)) geometry.setAttribute(key, attr)
  geometry.setIndex(
    new BufferAttribute(position.count < 65535 ? Uint16Array.from(reduced) : reduced, 1),
  )
  if (!source.boundingSphere) source.computeBoundingSphere()
  geometry.boundingSphere = source.boundingSphere!.clone()
  const result = { geometry, error: Math.max(error, 0.004) * span }
  variants.set(source, result)
  const dispose = () => {
    variants.delete(source)
    source.removeEventListener('dispose', dispose)
    geometry.dispose()
  }
  source.addEventListener('dispose', dispose)
  return result
}

const point = new Vector3()
export function withinPixelBudget(
  sphere: Sphere,
  world: Matrix4,
  camera: Camera,
  height: number,
  error: number,
  alreadyReduced: boolean,
) {
  const scale = world.getMaxScaleOnAxis()
  const projection = camera.projectionMatrix.elements
  const depth =
    projection[15] === 0
      ? -point.copy(sphere.center).applyMatrix4(world).applyMatrix4(camera.matrixWorldInverse).z -
        sphere.radius * scale
      : 1
  if (!(depth > 0) || !(height > 0)) return false
  const pixels = (height * Math.abs(projection[5]) * 0.5 * scale) / depth
  return (
    pixels * error < (alreadyReduced ? 1.6 : 1.2) &&
    pixels * sphere.radius < (alreadyReduced ? 215 : 180)
  )
}

const local = new Matrix4()
const distant = new WeakSet<InstancedMesh>()
export function instanceDetail(mesh: InstancedMesh, camera: Camera, height: number) {
  if (
    !mesh.count ||
    mesh.count > 128 ||
    mesh.morphTexture ||
    mesh.userData.pascalKeepMaterialInClay
  )
    return null
  const detail = distantDetail(mesh.geometry)
  if (!detail) return null
  const wasFar = distant.has(mesh)
  // One draw shares an index buffer. Choose its detail by the nearest member.
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, local)
    local.premultiply(mesh.matrixWorld)
    if (
      !withinPixelBudget(
        detail.geometry.boundingSphere!,
        local,
        camera,
        height,
        detail.error,
        wasFar,
      )
    ) {
      distant.delete(mesh)
      return null
    }
  }
  distant.add(mesh)
  return detail.geometry
}
