import { expect, test } from 'bun:test'
import { preparePalette, type RGB } from './color-balance'

const stops = ['#ff3030', '#2864ff', '#ffd429', '#20c850']
function luminance(rgb: RGB) {
  const linear = rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}
test('full compensation matches luminance of bright stops for both pigment and tint', () => {
  const sample = preparePalette(stops, 1)
  for (const layer of ['tint', 'dye'] as const) {
    const ys = stops.map((c) => luminance(sample(c)[layer]))
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.00001)
  }
  const blue = sample(stops[1]).tint
  expect(blue[2]).toBeGreaterThan(blue[1])
  expect(blue[1]).toBeGreaterThan(blue[0])
})
test('zero compensation reproduces HEX, single colours stay unchanged, black stays black', () => {
  const old = preparePalette(stops, 0)(stops[1]).tint
  expect(old).toEqual([40 / 255, 100 / 255, 1])
  const mono = preparePalette([stops[1]], 1)(stops[1]).tint
  mono.forEach((v, i) => expect(v).toBeCloseTo(old[i], 8))
  expect(preparePalette(['#000000', ...stops], 1)('#000000').tint).toEqual([0, 0, 0])
})
test('saturation affects tint and bloom, defaults to original and desaturates to equal luminance', () => {
  const get = (s: number) => preparePalette(['#a3869d'], 0, s)('#a3869d')
  const base = get(1),
    gray = get(0),
    rich = get(2)
  for (const layer of ['tint', 'dye'] as const) {
    expect(base[layer]).toEqual(preparePalette(['#a3869d'], 0)('#a3869d')[layer])
    expect(new Set(gray[layer]).size).toBe(1)
    expect(luminance(gray[layer])).toBeCloseTo(luminance(base[layer]), 8)
    const chroma = (rgb: RGB) => Math.max(...rgb) - Math.min(...rgb)
    expect(chroma(rich[layer])).toBeGreaterThan(chroma(base[layer]))
    expect(rich[layer].every((x) => x >= 0 && x <= 1)).toBe(true)
  }
})
