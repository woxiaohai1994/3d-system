type PixelBounds = { left: number; top: number; width: number; height: number }
const cache = new Map<string, Promise<PixelBounds | null>>()

async function measureVisiblePixels(url: string): Promise<PixelBounds | null> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const ratio = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
  const { width, height } = canvas
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(image, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  if (right < left) return null
  return {
    left: left / width,
    top: top / height,
    width: (right - left + 1) / width,
    height: (bottom - top + 1) / height,
  }
}

export function floorplanImageBounds(url: string): Promise<PixelBounds | null> {
  const cached = cache.get(url)
  if (cached) return cached
  const pending = measureVisiblePixels(url).catch(() => null)
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(url, pending)
  return pending
}

export function fitFloorplanImage(width: number, height: number, bounds?: PixelBounds | null) {
  const w = width / (bounds?.width ?? 1)
  const h = height / (bounds?.height ?? 1)
  return {
    x: -width / 2 - (bounds?.left ?? 0) * w,
    y: -height / 2 - (bounds?.top ?? 0) * h,
    width: w,
    height: h,
  }
}
