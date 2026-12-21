import { describe, expect, test } from 'bun:test'
import { bindPad, gyroLook, isPadInput, padStride, sendPad, still } from './pad'

describe('phone walkthrough', () => {
  test('NippleJS dead zone, partial travel and omnidirectional sprint', () => {
    expect(padStride({ x: 0, y: 0.05 }, 0.05)).toEqual({ x: 0, y: 0, boost: false })
    expect(padStride({ x: 0, y: 0.24 }, 0.24).y).toBeCloseTo(0.294, 2)
    expect(padStride({ x: 0, y: 0.65 }, 0.65)).toEqual({ x: 0, y: 1, boost: false })
    expect(padStride({ x: 0, y: 0.9 }, 0.9).boost).toBe(false)
    expect(padStride({ x: 0, y: 0.9 }, 0.9, true).boost).toBe(true)
    expect(padStride({ x: 0, y: 0.75 }, 0.75, true).boost).toBe(false)
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4
      const axis = { x: Math.cos(angle), y: Math.sin(angle) }
      const stride = padStride(axis, 1.1)
      expect(stride.boost).toBe(true)
      expect(Math.hypot(stride.x, stride.y)).toBeCloseTo(1)
      expect(padStride(axis, 0.9, true).boost).toBe(true)
      expect(padStride(axis, 0.65, true).boost).toBe(false)
    }
  })
  test('rotation rates preserve pan across portrait and landscape and reject drift', () => {
    const a = gyroLook(0, 90, 0, 0.02)
    expect(a.x).toBeCloseTo(-Math.PI / 100)
    expect(gyroLook(-90, 0, 90, 0.02).x).toBeCloseTo(a.x)
    expect(gyroLook(90, 0, -90, 0.02).x).toBeCloseTo(a.x)
    expect(gyroLook(0.2, 0.15, 0, 0.01).y).toBe(0)
    expect(gyroLook(90, 0, 0, 10).y).toBeCloseTo(-Math.PI / 40)
  })
  test('the receiver accepts bounded pad actions only', () => {
    expect(isPadInput(still)).toBe(true)
    expect(isPadInput({ type: 'look', x: NaN, y: 1 })).toBe(false)
    expect(isPadInput({ ...still, lift: -2 })).toBe(false)
    expect(isPadInput({ ...still, x: '1' })).toBe(false)
    expect(isPadInput({ type: 'keyboard' })).toBe(false)
    expect(isPadInput({ type: 'use' })).toBe(true)
    for (const mode of ['eye', 'follow', 'drone'])
      expect(isPadInput({ type: 'view', mode })).toBe(true)
    expect(isPadInput({ type: 'view', mode: 'edit' })).toBe(false)
    expect(isPadInput({ type: 'controls', hidden: true })).toBe(true)
    expect(isPadInput({ type: 'controls', hidden: 'yes' })).toBe(false)
    expect(isPadInput(null)).toBe(false)
  })
  test('unmount stops commands reaching the dismissed walkthrough', () => {
    const received: string[] = []
    const release = bindPad((p) => received.push(p.type))
    sendPad({ type: 'view', mode: 'follow' })
    release()
    sendPad({ type: 'sit' })
    expect(received).toEqual(['view'])
  })
})
