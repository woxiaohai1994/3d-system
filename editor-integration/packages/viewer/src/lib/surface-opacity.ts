import type { Intersection, Material, Texture, Vector2 } from 'three'

type Pixels = Uint8ClampedArray | Uint8Array
type Mask = { data: Pixels; width: number; height: number }
const masks = new WeakMap<Texture, { version: number; image: unknown; mask?: Mask }>()

// A leaf or lattice may be a cutout on a rectangular face. Reuse one CPU
// copy for all rays in a placement, without reading the GPU framebuffer.
function pixelsOf(texture: Texture): Mask | undefined {
  const image = texture.image as
    | (CanvasImageSource & { width: number; height: number; data?: Pixels })
    | null
  if (!image?.width || !image.height || 'isVideoTexture' in texture) return
  const last = masks.get(texture)
  if (last && last.image === image && last.version === texture.version) return last.mask
  const { width, height, data } = image
  let mask: Mask | undefined
  if (data instanceof Uint8Array || data instanceof Uint8ClampedArray) {
    if (data.length === width * height * 4) mask = { width, height, data }
  } else if (!data && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (ctx) {
        ctx.drawImage(image, 0, 0)
        mask = ctx.getImageData(0, 0, width, height)
      }
    } catch {
      // A cross-origin or compressed texture can still be picked geometrically.
    }
  }
  masks.set(texture, { image, version: texture.version, mask })
  return mask
}

function channel(texture: Texture | null | undefined, hit: Intersection, offset: number) {
  if (!texture || texture.channel > 1) return 1
  const uv: Vector2 | undefined = texture.channel === 1 ? hit.uv1 : hit.uv
  if (!uv) return 1
  const mask = pixelsOf(texture)
  if (!mask) return 1
  if (texture.matrixAutoUpdate) texture.updateMatrix()
  const p = texture.transformUv(uv.clone())
  const x = Math.max(0, Math.min(mask.width - 1, Math.floor(p.x * mask.width)))
  const y = Math.max(0, Math.min(mask.height - 1, Math.floor(p.y * mask.height)))
  return mask.data[(y * mask.width + x) * 4 + offset]! / 255
}

export function visibleSurfaceTexel(
  material: Material & { map?: Texture | null; alphaMap?: Texture | null },
  hit: Intersection,
) {
  if (!material.alphaTest) return true
  const opacity =
    material.opacity * channel(material.map, hit, 3) * channel(material.alphaMap, hit, 1)
  return opacity >= material.alphaTest
}
