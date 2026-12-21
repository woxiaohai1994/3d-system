import { expect, test } from 'bun:test'
import { Color, Vector3 } from 'three'
import { createOutdoorLight } from './outdoor-light'
test('midnight retains cool fill, weather reduces irradiance, day remains brighter', () => {
  const sample = createOutdoorLight()
  const base = {
    sunColor: new Color(1, 1, 1),
    sunIntensity: 3,
    sunDirection: new Vector3(0, -1, 0),
    cloudCoverage: 0.2,
  }
  const night = sample(base)
  const sky = night.sky.clone()
  expect(night.ground.b).toBeGreaterThan(0.01)
  expect(sky.b).toBeGreaterThan(sky.r)
  expect(sample({ ...base, precipitation: { rain: 1, snow: 0 } }).sky.g).toBeLessThan(sky.g)
  expect(sample({ ...base, sunDirection: new Vector3(0, 1, 0) }).sky.g).toBeGreaterThan(sky.g)
})

test('clay keeps dusk and midnight sky brightness without tinting the fill or its bounce', () => {
  const sample = createOutdoorLight()
  const luminance = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  for (const altitude of [-0.147, -0.866]) {
    const source = {
      sunColor: new Color(1, 1, 1),
      sunIntensity: 0,
      sunDirection: new Vector3(0, altitude, 0),
      cloudCoverage: 0.25,
    }
    const regular = sample(source)
    const sky = regular.sky.clone()
    const horizon = regular.horizon.clone()
    const clay = sample(source, true)
    expect(clay.sky.r).toBe(clay.sky.b)
    expect(clay.sky.g).toBeCloseTo(luminance(sky), 6)
    expect(clay.ground.b).toBeLessThanOrEqual(clay.ground.r)
    expect(clay.horizon).toEqual(horizon)
    expect(sample(source).sky).toEqual(sky)
  }
})

test('the night sky casts from above and gives the shadow camera back to the sun at dawn', () => {
  const sample = createOutdoorLight()
  const source = {
    sunColor: new Color(1, 1, 1),
    sunIntensity: 0,
    sunDirection: new Vector3(-1, -0.15, 0).normalize(),
    cloudCoverage: 0.25,
  }
  const original = source.sunDirection.clone()
  const night = sample(source, true)
  const clearShare = night.skyShare
  expect(clearShare).toBeGreaterThan(0)
  expect(clearShare).toBeLessThan(0.5)
  expect(night.keyDirection.y).toBeGreaterThan(0.7)
  expect(night.keyDirection.length()).toBeCloseTo(1)
  expect(source.sunDirection).toEqual(original)
  expect(sample({ ...source, cloudCoverage: 1 }).skyShare).toBeLessThan(clearShare)
  expect(sample({ ...source, precipitation: { rain: 1, snow: 0 } }).skyShare).toBeLessThan(clearShare)

  source.sunDirection.set(-1, -0.01, 0).normalize()
  expect(sample(source).skyShare).toBe(0)
  source.sunDirection.set(0, 1, 0)
  const noon = sample({ ...source, sunIntensity: 3 })
  expect(noon.skyShare).toBe(0)
  expect(noon.keyDirection).toEqual(source.sunDirection)
})
