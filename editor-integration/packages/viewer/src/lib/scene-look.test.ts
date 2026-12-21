import { expect, test } from 'bun:test'
import { duskAmount, indoorAmount, normalizeSceneLook } from './scene-look'

test('every scene starts with HDR bloom and daylight driven interior lights', () => {
  const look = normalizeSceneLook(undefined)
  expect(look).toMatchObject({ indoor: 'auto', glow: 2 })
  expect(normalizeSceneLook({ glow: -1, indoor: 'invalid' })).toEqual(look)
  expect(normalizeSceneLook({ glow: 1 }).glow).toBe(1)
  expect(indoorAmount(look, 1)).toBe(0)
  expect(indoorAmount(look, -1)).toBe(1)
  expect(duskAmount(-0.01)).toBeCloseTo(0.5)
  expect(duskAmount(-0.1)).toBeGreaterThan(duskAmount(0.05))
})
test('manual interior and halo settings are independent of the sun', () => {
  const lit = normalizeSceneLook({ indoor: 'on', glow: 0 })
  const off = normalizeSceneLook({ indoor: 'off', glow: 2 })
  expect(indoorAmount(lit, 1)).toBe(1)
  expect(lit.glow).toBe(0)
  expect(indoorAmount(off, -1)).toBe(0)
  expect(off.glow).toBe(2)
})
test('old projects retain authored effects and mixed window overrides survive invalid controls', () => {
  const look = normalizeSceneLook({
    indoor: 'white',
    windows: { east: 'off', west: 'on', bad: 'yes' },
    speed: -1,
    halo: 3,
    brightness: 0,
    palette: 'toString',
    spill: NaN,
  })
  expect(look).toMatchObject({
    products: true,
    brightness: 0,
    palette: 'original',
    speed: 0.25,
    halo: 2,
    spill: 1,
    effect: 'original',
  })
  expect(look.windows).toEqual({ east: 'off', west: 'on' })
  expect(indoorAmount(look, -1, 'east')).toBe(0)
  expect(indoorAmount(look, 1, 'west')).toBe(1)
  expect(indoorAmount(look, 1, 'other')).toBe(1)
})
