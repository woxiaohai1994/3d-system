import { expect, test } from 'bun:test'
import {
  exposedHeightRange,
  type PlacementVolume,
  segmentIntersectsVolume,
  segmentVolumeIntervals,
} from './placement-obstacle'

test('convex XZ footprint refines a rotated box while accounting for the physical wire radius', () => {
  const box: PlacementVolume = {
    position: [1, 0, 3],
    rotation: [0, Math.PI / 2, 0],
    dimensions: [2, 2, 1],
    footprint: [
      [-1, -0.5],
      [1, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ],
  }
  // At local Z=0.3 the trapezoid extends only to X=0.6, not X=1.
  const probe: Parameters<typeof segmentIntersectsVolume>[0] = {
    from: [1.3, 1, 2.2],
    to: [1.3, 0, 2.2],
    radius: 0.01,
  }
  expect(segmentIntersectsVolume(probe, { ...box, footprint: undefined })).toBe(true)
  expect(segmentIntersectsVolume(probe, box)).toBe(false)
  expect(segmentIntersectsVolume({ ...probe, radius: 0.2 }, box)).toBe(true)
  const intervals = segmentVolumeIntervals({ from: [1.3, 1, 2], to: [1.3, 1, 4], radius: 0 }, box)
  expect(intervals).toHaveLength(1)
  expect(intervals[0]![0]).toBeCloseTo(0.2)
  expect(intervals[0]![1]).toBeCloseTo(0.8)
})

test('the largest clear height interval uses the real support base and ignores off-axis solids', () => {
  const boxes: PlacementVolume[] = [
    { position: [0, 0.15, 0], dimensions: [0.6, 0.72, 0.6], rotation: [0, 0, 0] },
    { position: [0, 0.87, 0], dimensions: [0.62, 0.09, 0.62], rotation: [0, 0, 0] },
    { position: [0.4, 1.05, 0], dimensions: [0.55, 0.12, 0.1], rotation: [0, 0, 0] },
    { position: [1.2, 0.15, 0], dimensions: [0.6, 2.5, 0.6], rotation: [0, 0, 0] },
  ]
  const [lo, hi] = exposedHeightRange([0, 0.15, 0], 0.1, 2.4, 0.16, 0.03, boxes)
  expect(lo).toBeCloseTo(1.05, 6)
  expect(hi).toBe(2.4)
  expect(exposedHeightRange([0, 0.15, 0], 0.1, 2.4, 0.16, 0.03, boxes.reverse())).toEqual([lo, hi])
})
