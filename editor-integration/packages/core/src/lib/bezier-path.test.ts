import { expect, test } from 'bun:test'
import { getFenceControlHandle, sampleFenceSpline } from '../systems/fence/fence-spline'
import {
  bezierPoint,
  pathLengths,
  pathDistanceAt,
  locatePathParameter,
  locatePathDistance,
  bendBezierHandles,
  fitBezierHandles,
  sampleBezierSpan,
  splitBezierSpan,
  straightBezierHandles,
  type BezierPoint,
} from './bezier-path'

test('a fence and its 3D route use the same samples with automatic and authored controls', () => {
  const path: [number, number][] = [
      [0, 0],
      [1, 4],
      [7, 3],
    ],
    tangents = [null, [1, -2] as [number, number], null]
  const actual = sampleFenceSpline(path, tangents, 16)
  for (let i = 0; i < 2; i++) {
    const a = getFenceControlHandle(path, tangents, i),
      b = getFenceControlHandle(path, tangents, i + 1)
    const [x, z] = path[i]!,
      [x2, z2] = path[i + 1]!
    const samples = sampleBezierSpan(
      [x, 2, z],
      [x2, 2, z2],
      [
        [a.x, 0, a.y],
        [-b.x, 0, -b.y],
      ],
      16,
    )
    expect(samples.map(([x, , y]) => ({ x, y }))).toEqual(actual.slice(i * 16, i * 16 + 17))
  }
})
test('bending and splitting preserve a non-planar path and relative handles', () => {
  const a: BezierPoint = [2, 2, 8],
    b: BezierPoint = [8, 4, 4]
  const handles = bendBezierHandles(straightBezierHandles(a, b), [1, -2, 1])
  expect(bezierPoint(a, b, handles, 0.5)).toEqual([6, 1, 7])
  const at = (t: number) => bezierPoint(a, b, handles, t)
  const fitted = fitBezierHandles(at)
  const { knot, outgoing, incoming } = splitBezierSpan(a, b, handles, 0.37)
  for (let i = 0; i <= 100; i++) {
    const t = i / 100,
      p =
        t < 0.37
          ? bezierPoint(a, knot.position, [outgoing, knot.incoming], t / 0.37)
          : bezierPoint(knot.position, b, [knot.outgoing, incoming], (t - 0.37) / 0.63)
    at(t).forEach((v, j) => {
      expect(p[j]).toBeCloseTo(v, 10)
      expect(bezierPoint(a, b, fitted, t)[j]).toBeCloseTo(v, 10)
    })
  }
})

import { inverseMotionEasing, sampleMotionEasing, sliceMotionEasing } from './motion-easing'

test('preview distance and playback parameter invert each other on nonuniform samples', () => {
  const lengths = pathLengths([0, 1, 7, 8, 31], (a, b) => b - a)
  for (let i = 0; i <= 100; i++)
    expect(locatePathDistance(lengths, pathDistanceAt(lengths, i / 100)).u).toBeCloseTo(i / 100, 10)
})

test('the same easing drives split clips, playback and inverse preview timing', () => {
  const easing: [number, number, number, number] = [0.12, 0.03, 0.72, 0.94]
  const start = 0.19,
    end = 0.81,
    a = sampleMotionEasing(easing, start),
    b = sampleMotionEasing(easing, end)
  const slice = sliceMotionEasing(easing, start, end)
  for (let i = 0; i <= 100; i++) {
    const u = i / 100
    expect(inverseMotionEasing(easing, sampleMotionEasing(easing, u))).toBeCloseTo(u, 8)
    expect(a + (b - a) * sampleMotionEasing(slice, u)).toBeCloseTo(
      sampleMotionEasing(easing, start + u * (end - start)),
      8,
    )
  }
})

test('uniform parameters keep the last endpoint on the last span, independent of arc length', () => {
  expect(locatePathParameter(0, 1)).toEqual({ start: 0, end: 0, fraction: 0 })
  expect(locatePathParameter(4, -0.5)).toEqual({ start: 0, end: 1, fraction: 0 })
  expect(locatePathParameter(4, 0.25)).toEqual({ start: 1, end: 2, fraction: 0 })
  expect(locatePathParameter(4, 0.875)).toEqual({ start: 3, end: 4, fraction: 0.5 })
  expect(locatePathParameter(4, 1)).toEqual({ start: 3, end: 4, fraction: 1 })
  expect(locatePathParameter(4, 2)).toEqual({ start: 3, end: 4, fraction: 1 })
})
