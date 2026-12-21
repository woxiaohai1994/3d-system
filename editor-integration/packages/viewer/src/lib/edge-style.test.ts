import { describe, expect, test } from 'bun:test'
import { edgeStyleFor } from './edge-style'

const studio = '#fbfbfa'
const night = '#1f2433'

describe('environment ink', () => {
  test('a night sky suppresses ink even with a bright snapshot theme', () => {
    for (const background of [studio, night]) {
      expect(edgeStyleFor(background, -0.709).opacityScale).toBe(0)
      expect(edgeStyleFor(background, -0.2).opacityScale).toBe(0)
      expect(edgeStyleFor(background, 0.7)).toEqual(edgeStyleFor(studio))
    }
  })

  test('twilight fades smoothly as the sun moves without switching ink colors', () => {
    let last = 0
    for (let step = -20; step <= 10; step++) {
      const sky = edgeStyleFor(studio, step / 100)
      expect(sky).toEqual(edgeStyleFor(night, step / 100))
      expect(sky.color).toBe(edgeStyleFor(studio).color)
      expect(sky.opacityScale).toBeGreaterThanOrEqual(last)
      expect(sky.opacityScale - last).toBeLessThan(0.051)
      last = sky.opacityScale
    }
    expect(last).toBe(1)
  })

  test('standalone editing themes keep their original line contrast', () => {
    expect(edgeStyleFor(studio)).toEqual({ color: '#1a1d24', opacityScale: 1 })
    expect(edgeStyleFor(night)).toEqual({ color: '#7d8089', opacityScale: 0.7 })
  })
})
