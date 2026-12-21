import 'three'
import { expect, test } from 'bun:test'
import { installationRule, LightZones, readLightZones, zoneAccepts } from './light-zones'
import { LightSettings } from './schema'

const path = {
  id: 'top',
  label: '横梁',
  rule: 'attach',
  points: [
    [0, 1, 0],
    [1, 1, 0],
    [1, 1, 1],
  ],
  closed: true,
}

test('a host may have several areas sharing a rule but each key is unique', () => {
  const metadata = { lightZones: [path, { ...path, id: 'base', label: '底座' }] }
  const zones = readLightZones({ type: 'item', metadata })
  expect(zones.map((zone) => zone.id)).toEqual(['top', 'base'])
  expect(readLightZones({ type: 'trees:tree', metadata })).toBe(zones)
  expect(readLightZones({ type: 'item', metadata: {} })).toEqual([])
  expect(LightZones.safeParse([path, path]).success).toBe(false)
  expect(LightZones.safeParse([{ ...path, rule: 'other' }]).success).toBe(false)
  expect(
    LightZones.safeParse([{ ...path, points: [...path.points, path.points[0]] }]).success,
  ).toBe(false)
  expect(
    LightZones.safeParse([{ ...path, points: [path.points[0], path.points[0]] }]).success,
  ).toBe(false)
})

test('classify mounting independently from the lamp design', () => {
  for (const [fixture, rule] of [
    ['icicle', 'attach'],
    ['curtain', 'attach'],
    ['strand', 'attach'],
    ['clip', 'clip'],
    ['stake', 'stake'],
  ] as const) {
    const value = LightSettings.parse({ fixture })
    const actual = installationRule(value)
    expect(actual).toBe(rule)
    expect(zoneAccepts({ rule: actual }, value.fixture)).toBe(true)
  }
  for (const mode of ['wrap', 'scatter'] as const) {
    const actual = installationRule(LightSettings.parse({ mode }))
    expect(actual).toBe(mode)
    expect(zoneAccepts({ rule: actual }, 'strand')).toBe(true)
    expect(zoneAccepts({ rule: actual }, 'stake')).toBe(false)
  }
  expect(
    installationRule(
      LightSettings.parse({ winding: { bottom: 0, top: 1, turns: 4, reverse: false } }),
    ),
  ).toBe('wrap')
})
