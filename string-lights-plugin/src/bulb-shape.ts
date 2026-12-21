import { Box3, type BufferGeometry, type Material, Matrix4, Sphere, Vector3 } from 'three'
import type { LightSettings, Vec3 } from './schema'
export { productParts as builtins } from './lamps/library'
import { productParts as builtins } from './lamps/library'
export type Part = { geometry: BufferGeometry; material: Material; emission: boolean }
export function partsBounds(parts: Part[]) {
  const bounds = new Box3()
  for (const part of parts) {
    part.geometry.computeBoundingBox()
    if (part.geometry.boundingBox) bounds.union(part.geometry.boundingBox)
  }
  return bounds
}

// All built-in parts share a Y axis. Enclose their actual vertices in a
// capsule. The sphere of the bounding box overstates the width of a long lamp.
function fitCapsule(parts: Part[]) {
  const v = new Vector3()
  const vertices = parts.map(({ geometry }) => geometry.getAttribute('position'))
  let r2 = 0,
    low = Infinity,
    high = -Infinity
  for (const positions of vertices) {
    for (let i = 0; i < positions.count; i++) {
      v.fromBufferAttribute(positions, i)
      r2 = Math.max(r2, v.x * v.x + v.z * v.z)
    }
  }
  for (const positions of vertices) {
    for (let i = 0; i < positions.count; i++) {
      v.fromBufferAttribute(positions, i)
      const reach = Math.sqrt(Math.max(0, r2 - v.x * v.x - v.z * v.z))
      low = Math.min(low, v.y + reach)
      high = Math.max(high, v.y - reach)
    }
  }
  if (low > high) low = high = (low + high) / 2
  return { a: new Vector3(0, low, 0), b: new Vector3(0, high, 0), radius: Math.sqrt(r2) }
}

const builtinShapes = new WeakMap<
  Box3,
  { capsule: ReturnType<typeof fitCapsule>; shells: ModelShell[] }
>()
export function builtinCapsule(n: LightSettings, bounds?: Box3) {
  if (n.asset) return
  const actual = builtinBounds(n)
  if (!bounds || actual.equals(bounds)) return builtinShapes.get(actual)?.capsule
}

const bounds = new Map<string, Box3>()
export function builtinBounds(n: LightSettings) {
  const key = [n.bulbHead, n.fixture, n.lens].join('/')
  if (!bounds.has(key)) {
    if (bounds.size > 64) bounds.clear()
    const parts = builtins(n)
    const result = partsBounds(parts)
    builtinShapes.set(result, {
      capsule: fitCapsule(parts),
      shells: parts.map(({ geometry }) => ({ geometry, transform: new Matrix4() })),
    })
    for (const part of parts) part.material.dispose()
    bounds.set(key, result)
  }
  return bounds.get(key)!
}

export type ModelShell = { geometry: BufferGeometry; transform: Matrix4 }
export type SocketSnap = { distance: number; connection: Vec3 }
const loadedBounds = new Map<string, { bounds: Box3; shells: ModelShell[]; snap?: SocketSnap }>()
export const appearanceKey = (n: LightSettings) =>
  n.asset
    ? JSON.stringify([
        n.asset.src,
        n.asset.offset,
        n.asset.rotation,
        n.asset.scale,
        n.asset.connection,
        n.modelScale,
      ])
    : JSON.stringify([n.bulbHead, n.fixture, n.lens])

export function rememberModelBounds(
  key: string,
  bounds: Box3,
  shells: ModelShell[],
  snap?: SocketSnap,
) {
  if (loadedBounds.size >= 48 && !loadedBounds.has(key))
    loadedBounds.delete(loadedBounds.keys().next().value!)
  loadedBounds.set(key, { bounds, shells, snap })
}

export function socketSnap(n: LightSettings) {
  if (!n.asset || n.fixture !== 'strand' || n.mode === 'scatter' || !n.cableVisible) return
  const snap = loadedBounds.get(appearanceKey(n))?.snap
  if (snap && snap.distance > n.cableRadius) return snap
}

export function measuredModelBounds(key: string) {
  return loadedBounds.get(key)?.bounds
}

export function measuredShells(n: LightSettings) {
  return n.asset
    ? loadedBounds.get(appearanceKey(n))?.shells
    : builtinShapes.get(builtinBounds(n))?.shells
}

// Only the pre-load preview may use catalog dimensions. Installation still
// requires the corrected, loaded model in lampCollisionBounds.
export function layoutBounds(n: LightSettings) {
  return n.asset
    ? (measuredModelBounds(appearanceKey(n)) ??
        new Box3().setFromCenterAndSize(
          new Vector3(),
          new Vector3(...n.asset.dimensions).multiplyScalar(n.modelScale),
        ))
    : builtinBounds(n)
}

export function surfaceOffset(n: LightSettings, normal: Vector3) {
  const envelope = layoutBounds(n).getBoundingSphere(new Sphere())
  const down = n.orientation === 'down' ? normal.y : n.orientation === 'up' ? -normal.y : 0
  const extension = n.drop * normal.y
  const rotation =
    !n.asset && n.bulbHead !== 's14' && n.fixture !== 'clip' && n.fixture !== 'stake'
      ? 1
      : Math.min(1, n.sway + n.angleJitter)
  return (
    Math.max(
      n.cableRadius,
      envelope.radius +
        Math.max(0, extension) +
        envelope.center.length() * Math.min(1, Math.max(0, down) + rotation),
    ) + 0.003
  )
}
