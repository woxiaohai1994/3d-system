import { describe, expect, test } from 'bun:test'
import { gimbal } from './gimbal'

describe('camera gimbal', () => {
  test('softens small alternating turns without losing a deliberate pan', () => {
    for (const hz of [30, 60, 120]) {
      const g = gimbal()
      let sum = 0
      for (let i = 0; i < hz; i++) {
        g.push(i % 2 ? -0.01 : 0.01, 0)
        const d = g.step(1 / hz, 'film')!
        expect(Math.abs(d.x)).toBeLessThan(0.004)
        sum += d.x
      }
      g.push(0.7, 0)
      for (let i = 0; i < hz; i++) sum += g.step(1 / hz, 'film')?.x ?? 0
      expect(sum).toBeCloseTo(0.7, 3)
    }
  })
  test('reset leaves no drift and off mode is immediate', () => {
    const g = gimbal()
    g.push(0.1, 0.2)
    g.step(0.01, 'normal')
    g.clear()
    expect(g.step(0.01, 'normal')).toBeNull()
    g.push(0.1, 0.2)
    expect(g.step(0.01, 'off')).toEqual({ type: 'look', x: 0.1, y: 0.2 })
  })
})
