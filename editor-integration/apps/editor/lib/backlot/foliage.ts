import type { TreeVariantData, TreeSpec } from '@trees/geometry'
import { CanvasTexture, Color, DoubleSide, MeshStandardMaterial, Vector3 } from 'three'

function generator(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Four translucent twig silhouettes per atlas. The dark undersides and pale
// tips are painted into the atlas, so selected and instanced trees use the
// same colours, even with the plugin's static hover material.
const atlases = new Map<boolean, CanvasTexture>()
function foliageMap(needle: boolean) {
  const cached = atlases.get(needle)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')!
  c.lineCap = 'round'
  const random = generator(needle ? 23 : 103)
  for (let tile = 0; tile < 4; tile++) {
    c.save()
    c.translate((tile % 2) * 512, Math.floor(tile / 2) * 512)
    c.beginPath()
    c.rect(3, 3, 506, 506)
    c.clip()
    const mul = 0.72 + tile * 0.118
    function stroke(x: number, y: number, u: number, v: number, w: number, color: string) {
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(u, v)
      c.strokeStyle = color
      c.lineWidth = w
      c.stroke()
    }
    function leaf(x: number, y: number, angle: number, size: number) {
      const light = mul * (0.5 + random() * 0.58)
      const tint =
        'rgb(' +
        [
          Math.floor(light * 254),
          Math.floor(light * 245),
          Math.floor(light * (181 + random() * 63)),
        ].join() +
        ')'
      c.save()
      c.translate(x, y)
      c.rotate(angle)
      c.fillStyle = tint
      c.beginPath()
      c.moveTo(0, 0)
      const w = size * (needle ? 0.09 : 0.29 + random() * 0.23)
      c.bezierCurveTo(w, -size * 0.3, w * 0.64, -size * 0.68, 0, -size)
      c.bezierCurveTo(-w * 0.85, -size * 0.7, -w, -size * 0.39, 0, 0)
      c.fill()
      if (!needle) stroke(0, 0, 0, -size * 0.85, size * 0.018, 'rgba(245,240,165,0.48)')
      c.restore()
    }
    const end = 240 + random() * 44
    stroke(256, 505, end, 64, 6, '#94836c')
    for (let j = 0; j < 14; j++) {
      const k = j / 14
      const x = 256 + (end - 256) * k,
        y = 463 - 372 * k
      const s = j % 2 === 0 ? -1 : 1
      const dx = s * (128 + random() * 96) * Math.sqrt(1 - k)
      const dy = -(56 + random() * 86) * (1 - 0.54 * k)
      stroke(x, y, x + dx, y + dy, 4, '#b3a179')
      const count = needle ? 44 : 10
      for (let i = 0; i <= count; i++) {
        const t = (i + random() * 0.75) / count
        const a = Math.atan2(dx, -dy) + (i % 2 === 0 ? -1 : 1) * (0.36 + random() * 0.95)
        const size = needle ? 35 + random() * 40 : 38 + random() * 44
        leaf(x + dx * t, y + dy * t, a, size * (1 - k * 0.31))
      }
    }
    c.restore()
  }
  const map = new CanvasTexture(canvas)
  map.name = needle ? 'Fir sprays' : 'Leaf sprays'
  map.anisotropy = 2
  atlases.set(needle, map)
  return map
}

const canopyCache = new WeakMap<TreeVariantData, TreeVariantData>()
export function canopy(original: TreeVariantData, spec: TreeSpec): TreeVariantData {
  if (spec.leafless || !spec.foliageDensity) return original
  const cached = canopyCache.get(original)
  if (cached) return cached
  const random = generator(spec.seed ?? 42)
  const pine = spec.preset === 'pine',
    bush = spec.preset === 'bush'
  const subMeshes = original.subMeshes.map((part) => {
    if (part.role !== 'leaves') return part
    const geometry = part.geometry.clone()
    const pos = geometry.getAttribute('position'),
      uv = geometry.getAttribute('uv'),
      norm = geometry.getAttribute('normal')
    const center = new Vector3(),
      point = new Vector3(),
      normal = new Vector3()
    // Keep the original branches in their original positions. Enlarge and
    // fan out the paired leaf quads around each attachment in local space.
    for (let i = 0; i + 3 < pos.count; i += 4) {
      center.set(0, 0, 0)
      for (let j = i; j < i + 4; j++) center.add(point.fromBufferAttribute(pos, j))
      center.multiplyScalar(0.25)
      const y = center.y / original.naturalHeight
      const tile = Math.min(3, Math.max(0, Math.floor(y * 2.2 + random() * 2.45 - 0.3)))
      const scale =
        (pine ? 2.83 : bush ? 1.86 : spec.preset === 'aspen' ? 1.95 : 2.92) *
        (0.78 + random() * 0.5)
      normal.copy(center)
      normal.y += original.naturalHeight * (random() * 0.35 - 0.32)
      normal.normalize()
      for (let j = i; j < i + 4; j++) {
        point.fromBufferAttribute(pos, j).sub(center).multiplyScalar(scale)
        point.add(center)
        if (pine) {
          point.x += center.x * 0.14
          point.z += center.z * 0.14
        }
        pos.setXYZ(j, point.x, Math.max(0.03, point.y), point.z)
        norm.setXYZ(j, normal.x, normal.y, normal.z)
        uv.setXY(j, ((tile % 2) + uv.getX(j)) / 2, (1 - Math.floor(tile / 2) + uv.getY(j)) / 2)
      }
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const color = new Color(spec.leafColor ?? (pine ? '#477447' : '#6a9238'))
    if (spec.leafColor === '#386540') color.set(bush ? '#8cad4c' : '#6d985c')
    const material = new MeshStandardMaterial({
      map: foliageMap(pine),
      color: color.multiplyScalar(1.3),
      alphaTest: 0.285,
      side: DoubleSide,
      roughness: 0.95,
    })
    material.name = 'leaves'
    return { ...part, geometry, material }
  })
  const data = { subMeshes, naturalHeight: original.naturalHeight }
  canopyCache.set(original, data)
  return data
}
