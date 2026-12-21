import {
  interpolatePathPoint,
  locatePathDistance,
  pathLengths,
  pathPointDistance,
} from '@pascal-app/core'
import type { Vec3 } from './schema'

// A moving selection retains every physical corner. A loop repeats its
// first vertex at the end and may cross the seam in either direction.
export function pathRange(points: Vec3[], closed: boolean) {
  const lengths = pathLengths(points, pathPointDistance)
  const perimeter = lengths.at(-1)!
  const wrap = (d: number) =>
    closed ? d - Math.floor(d / perimeter) * perimeter : Math.min(perimeter, Math.max(0, d))
  const pointAt = (d: number) => {
    const { end, fraction } = locatePathDistance(lengths, wrap(d))
    return interpolatePathPoint(points[end - 1]!, points[end]!, fraction)
  }
  function stopsAt(start: number, length: number) {
    const end = start + length
    const stops = [start]
    const base = closed ? Math.floor(start / perimeter) * perimeter : 0
    for (const lap of closed ? [base, base + perimeter] : [0]) {
      for (let i = 0; i < points.length - 1; i++) {
        const step = lengths[i]! + lap
        if (step > start + 1e-7 && step < end - 1e-7) stops.push(step)
      }
    }
    stops.push(end)
    return stops
  }
  return { lengths, perimeter, wrap, pointAt, stopsAt }
}
