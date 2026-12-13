import type { BulbHead } from './appearance'

// Nominal luminous flux at the library's reference brightness. Estimates, not
// measured IES data. Reach is the end of a smooth finite-range falloff.
export const profiles = {
  s14: { lumens: 17, reach: 3.7 },
  c9: { lumens: 1.95, reach: 1.55 },
  c6: { lumens: 0.94, reach: 1.12 },
  mini: { lumens: 0.135, reach: 0.82 },
  silver: { lumens: 0.085, reach: 0.64 },
} satisfies Record<BulbHead, { lumens: number; reach: number }>

export const reachScale = { min: 0.5, max: 2.5, default: 2 }

export function bulbReach(head: BulbHead, scale = reachScale.default) {
  return profiles[head].reach * scale
}

export function candela(lumens: number) {
  return lumens / (4 * Math.PI)
}
export const referenceBrightness = 2.2
