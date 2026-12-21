import { describe, expect, test } from 'bun:test'
import { streamQuality } from './stream-quality'

describe('live video adaptation', () => {
  test('transient congestion is ignored, sustained loss reduces quality in steps', () => {
    const update = streamQuality()
    expect(update(0.08, 0.01, false)).toBe(0)
    expect(update(0.08, 0.01, false)).toBe(1)
    expect(update(0.0, 0.3, false)).toBe(1)
    expect(update(0.0, 0.25, false)).toBe(2)
    for (let i = 0; i < 5; i++) expect(update(0, 0.01, false)).toBe(2)
    expect(update(0, 0.01, false)).toBe(1)
    for (let i = 0; i < 6; i++) update(0, 0.02, false)
    expect(update(0, 0.01, false)).toBe(0)
    expect(update(0, 0.01, true)).toBe(0)
    expect(update(0, 0.01, true)).toBe(1)
  })
})
