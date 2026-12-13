export type RGB = [number, number, number]

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const luminance = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b
function channels(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
function pigment(rgb: RGB): RGB {
  return rgb.map((c) => c ** 2.6) as RGB
}
function meanLightness(colors: RGB[]) {
  // Average in a cube-root lightness scale to avoid letting a single white stop
  // dominate. Black stops represent unlit bulbs and are excluded from the target.
  const lit = colors.map((c) => luminance(c.map(linear) as RGB)).filter((y) => y > 0.000001)
  return lit.length ? (lit.reduce((v, y) => v + Math.cbrt(y), 0) / lit.length) ** 3 : 0
}
function matchLightness(rgb: RGB, reference: number, strength: number): RGB {
  if (!strength) return rgb
  const source = rgb.map(linear) as RGB
  const y = luminance(source)
  if (!y || !reference) return rgb
  // Fade compensation out near black to retain deliberate dark shades.
  const mix = strength * Math.min(1, Math.cbrt(y) / 0.23)
  const target = (Math.cbrt(y) + mix * (Math.cbrt(reference) - Math.cbrt(y))) ** 3
  const gain = Math.min(target / y, 1 / Math.max(...source))
  const gained = y * gain
  const white = Math.max(0, (target - gained) / Math.max(1e-8, 1 - gained))
  return source.map((c) => Math.min(1, srgb(c * gain + (1 - c * gain) * white))) as RGB
}
export function applySaturation(rgb: RGB, amount: number): RGB {
  if (amount === 1) return rgb
  const source = rgb.map(linear) as RGB
  const y = luminance(source)
  const rangeBelow = y - Math.min(...source)
  if (rangeBelow <= 1e-12) return rgb
  // Move along the colour's chroma axis in linear light. Stop at zero, then
  // scale all channels together if the brightest channel exceeds the display gamut.
  const chroma = Math.min(amount, y / rangeBelow)
  const adjusted = source.map((channel) => Math.max(0, y + chroma * (channel - y)))
  const peak = Math.max(1, ...adjusted)
  return adjusted.map((channel) => srgb(channel / peak)) as RGB
}
export function preparePalette(stops: string[], strength: number, saturation = 1) {
  const palette = stops.map(channels)
  const baseTarget = meanLightness(palette)
  const dyeTarget = meanLightness(palette.map(pigment))
  const cache = new Map<string, { tint: RGB; dye: RGB }>()
  return (hex: string) => {
    const existing = cache.get(hex)
    if (existing) return existing
    const base = channels(hex)
    const tint = applySaturation(matchLightness(base, baseTarget, strength), saturation)
    const dye = applySaturation(matchLightness(pigment(base), dyeTarget, strength), saturation)
    const result = { tint, dye }
    cache.set(hex, result)
    return result
  }
}
