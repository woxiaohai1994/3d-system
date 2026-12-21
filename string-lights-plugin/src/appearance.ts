import type { LightSettings } from './schema'

export type BulbHead = NonNullable<LightSettings['bulbHead']>

export function acceptsHead(head: BulbHead, fixture: LightSettings['fixture']) {
  if (fixture === 'clip' || fixture === 'stake') return head === 'c9'
  return fixture === 'strand' || head !== 's14'
}
export const heads = {
  mini: { size: 0.00516, wire: 'twist', emitter: 0.0297 },
  c6: { size: 0.0095, wire: 'twist', emitter: 0.0297 },
  s14: { size: 0.0558, wire: 'outdoor', emitter: 0.0613 },
  c9: { size: 0.0289, wire: 'pair', emitter: 0.046 },
} as const
const radii = { twist: 0.001065, pair: 0.00245, outdoor: 0.0019 }
export const jackets = { green: '#145044', black: '#232427', clear: '#dce5ea' }
export function cableSpec(head: BulbHead, jacket: NonNullable<LightSettings['jacket']> = 'green') {
  const material = head === 's14' ? 'black' : jacket
  const wire = heads[head].wire
  return { wire, jacket: material, cableColor: jackets[material], cableRadius: radii[wire] }
}
export function wrapRise(t: number, turns: number, level: boolean) {
  if (!level) return t
  const cycles = t * turns
  const step = Math.floor(cycles)
  const u = Math.min(1, Math.max(0, (cycles - step - 0.62) / 0.26))
  return (step + u * u * (3 - 2 * u)) / turns
}

export function naturalnessPatch(amount: number): Partial<LightSettings> {
  const v = Math.min(1, Math.max(0, amount))
  return {
    naturalness: v,
    axialJitter: v * Math.PI,
    angleJitter: (v * Math.PI) / 4,
    cableJitter: v * 0.12,
    sway: v * 0.08,
  }
}
