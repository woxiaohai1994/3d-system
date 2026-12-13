import { effectStrength } from '../string-lights-plugin/src/effects'
import { bulbColor, seededRandom } from '../string-lights-plugin/src/bulb-colors'
import {
  colorPresets,
  effectPresets,
  type ColorPreset,
  type EffectPreset,
} from '../string-lights-plugin/src/presets'

export { colorPresets, effectPresets, effectStrength }
export type { ColorPreset, EffectPreset }
export type Effect = EffectPreset['patch']['effect']
export const backgrounds = {
  dark: { label: '深色', color: 0x0c0d10 },
  light: { label: '浅色', color: 0xe8e9ec },
  checker: { label: '透明', color: 0 },
} as const
const periods: Record<Effect, number> = {
  steady: 1,
  waves: Math.PI,
  sequential: 2,
  pulse: Math.PI,
  chase: 1.2,
  'slow-fade': 4,
  twinkle: (Math.PI * 2) / 3,
  combination: 56,
}
export interface Settings {
  background: keyof typeof backgrounds
  material: 'clear' | 'frosted' | 'flat'
  balance: number
  saturation: number
  color: ColorPreset
  mode: EffectPreset
  count: number
  size: number
  spacing: number
  glow: number
  speed: number
  loops: number
  hold: number
  fps: number
  width: number
}
export const maxLoops = 4
export function normalizeLoops(value: number) {
  return Number.isInteger(value) ? Math.max(1, Math.min(maxLoops, value)) : 1
}
export function timing(s: Settings) {
  const { effect, effectSpeed } = s.mode.patch
  const steady = effect === 'steady'
  const seconds = steady ? s.hold : periods[effect] / (effectSpeed * s.speed)
  const frames = Math.max(1, Math.round(seconds * s.fps))
  const loopCount = steady ? 1 : normalizeLoops(s.loops)
  return {
    frames,
    seconds: frames / s.fps,
    phaseLength: seconds,
    loopCount,
    total: (frames * loopCount) / s.fps,
  }
}
export function lamps(s: Settings) {
  const rng = seededRandom(1)
  const palette = { blockSize: 3, ...s.color.patch, seed: 1, smart: true }
  return Array.from({ length: s.count }, (_, i) => {
    // The plugin samples three tilt axes before the bulb phase in its path layout.
    rng()
    rng()
    rng()
    return { color: bulbColor(palette, i, s.count), phase: rng() * Math.PI * 2 }
  })
}
export function emission(s: Settings, index: number, phase: number, progress: number) {
  const p = s.mode.patch
  return (
    p.brightness *
    effectStrength({ ...p, playbackRate: s.speed }, index, phase, progress * timing(s).phaseLength)
  )
}
export function mergeLibrary<T extends { id: string }>(builtins: T[], saved: T[]): T[] {
  return [...new Map([...builtins, ...saved].map((p) => [p.id, p])).values()]
}
export function validPalette(p: any): p is ColorPreset {
  return (
    typeof p?.id === 'string' &&
    typeof p.zh === 'string' &&
    typeof p.en === 'string' &&
    Array.isArray(p.patch?.colors) &&
    p.patch.colors.length > 0 &&
    p.patch.colors.length <= 12 &&
    p.patch.colors.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) &&
    ['uniform', 'sequence', 'gradient', 'blocks', 'random'].includes(p.patch.colorRule) &&
    (p.patch.colorRule !== 'blocks' ||
      (Number.isInteger(p.patch.blockSize) && p.patch.blockSize >= 1 && p.patch.blockSize <= 100))
  )
}
export function validEffect(p: any): p is EffectPreset {
  return (
    typeof p?.id === 'string' &&
    typeof p.zh === 'string' &&
    typeof p.en === 'string' &&
    effectPresets.some((m) => m.patch.effect === p.patch?.effect) &&
    Number.isFinite(p.patch.effectSpeed) &&
    p.patch.effectSpeed >= 0.05 &&
    p.patch.effectSpeed <= 10 &&
    Number.isFinite(p.patch.brightness) &&
    p.patch.brightness >= 0 &&
    p.patch.brightness <= 10
  )
}
