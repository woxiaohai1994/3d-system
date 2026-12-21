import { expect, test } from 'bun:test'
import { DEFAULT_SKY_SETTINGS } from '../node_modules/@pascal-app/plugin-environment/src/atmosphere/settings'
import { createSkyProvider } from '../node_modules/@pascal-app/plugin-environment/src/atmosphere/sky-provider'

test('a full day closes at midnight with continuous sun, moon and lighting', () => {
  const base = { ...DEFAULT_SKY_SETTINGS, timeOfDay: 0 }
  const sky = createSkyProvider(base)
  try {
    const midnight = sky.sunDirection.clone()
    const moonlight = sky.moonIntensity
    const previous = sky.sunDirection.clone()
    for (let minute = 0; minute <= 1440; minute += 5) {
      sky.update({ ...base, timeOfDay: minute / 60 }, minute * 60)
      expect(sky.sunDirection.angleTo(previous)).toBeLessThan(0.023)
      expect(sky.sunDirection.dot(sky.moonDirection)).toBeCloseTo(-1, 6)
      expect(Number.isFinite(sky.exposure + sky.sunIntensity + sky.moonIntensity)).toBe(true)
      previous.copy(sky.sunDirection)
      if (minute === 360 || minute === 1080) expect(sky.sunDirection.y).toBeCloseTo(0, 6)
      if (minute === 720) {
        expect(sky.sunIntensity).toBeGreaterThan(0)
        expect(sky.moonIntensity).toBe(0)
      }
    }
    expect(sky.sunDirection.distanceTo(midnight)).toBeLessThan(1e-6)
    expect(sky.moonIntensity).toBeCloseTo(moonlight, 6)
    expect(moonlight).toBeGreaterThan(0)
    sky.update({ ...base, moonPhase: 0 }, 0)
    expect(sky.moonIntensity).toBe(0)
  } finally {
    sky.dispose?.()
  }
})
