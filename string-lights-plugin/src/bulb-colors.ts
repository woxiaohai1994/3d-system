import { Color } from 'three'
import type { LightSettings } from './schema'

export function seededRandom(seed: number) {
  let value = seed >>> 0
  return () => {
    value += 0x6d2b79f5
    let n = Math.imul(value ^ (value >>> 15), value | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}
export function bulbColor(
  settings: Pick<LightSettings, 'colors' | 'colorRule' | 'blockSize' | 'smart' | 'seed'>,
  index: number,
  total: number,
): string {
  const colors = settings.colors
  if (settings.colorRule === 'uniform') return colors[0]!
  if (settings.colorRule === 'sequence') return colors[index % colors.length]!
  if (settings.colorRule === 'blocks')
    return colors[Math.floor(index / settings.blockSize) % colors.length]!
  if (settings.colorRule === 'random')
    return settings.smart
      ? colors[Math.floor(seededRandom(settings.seed + index * 7919)() * colors.length)]!
      : colors[index % colors.length]!
  const p = (index / Math.max(1, total - 1)) * (colors.length - 1)
  const a = Math.floor(p)
  return `#${new Color(colors[a]).lerp(new Color(colors[Math.min(a + 1, colors.length - 1)]), p - a).getHexString()}`
}
