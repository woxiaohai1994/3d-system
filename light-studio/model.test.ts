import { describe, expect, test } from 'bun:test'
import { colorPresets, effectPresets, emission, timing, type Settings } from './model'

const defaults: Settings = {
  background: 'checker',
  balance: 0.85,
  saturation: 1,
  material: 'clear',
  color: colorPresets[1],
  mode: effectPresets[0],
  count: 12,
  size: 1,
  spacing: 1,
  glow: 1.2,
  speed: 1,
  loops: 3,
  hold: 7,
  fps: 30,
  width: 1920,
}

describe('seamless export timing', () => {
  for (const mode of effectPresets) {
    test(mode.en, () => {
      for (const fps of [24, 25, 30, 60])
        for (const speed of [0.25, 1, 1.5, 4]) {
          const s = { ...defaults, mode, fps, speed },
            plan = timing(s)
          expect(Number.isInteger(plan.frames)).toBe(true)
          expect(plan.seconds).toBeCloseTo(plan.phaseLength, 0)
          expect(Math.abs(plan.seconds - plan.phaseLength)).toBeLessThanOrEqual(0.5 / fps + 1e-9)
          for (let i = 0; i < 12; i++) {
            const strength = (fraction: number) => emission(s, i, i * 0.53, fraction)
            expect(strength(0)).toBeCloseTo(strength(1), 7)
            expect(strength(1 / plan.frames)).toBeCloseTo(strength(1 + 1 / plan.frames), 7)
          }
          expect(plan.total).toBe(
            (plan.frames * (mode.patch.effect === 'steady' ? 1 : s.loops)) / fps,
          )
        }
    })
  }
  test('steady exports the requested hold even with previous speed and loop settings', () => {
    const plan = timing({ ...defaults, speed: 4, loops: 99 })
    expect(plan.frames).toBe(210)
    expect(plan.total).toBe(7)
  })
  test('an older flashing preset exports at most four complete cycles', () => {
    const plan = timing({ ...defaults, mode: effectPresets.find((m) => m.id === 'waves')!, loops: 99 })
    expect(plan.loopCount).toBe(4)
    expect(plan.total).toBe(plan.seconds * 4)
  })
})
