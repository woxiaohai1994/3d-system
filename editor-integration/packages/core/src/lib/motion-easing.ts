import type { MotionEasing } from '../schema/motion'
import { bezierCoordinate, type BezierPoint, fitBezierHandles } from './bezier-path'

function parameterAt(curve: MotionEasing, x: number) {
  if (x <= 0 || x >= 1) return Math.max(0, Math.min(1, x))
  let low = 0,
    high = 1
  for (let i = 0; i < 40; i++) {
    const t = (low + high) / 2
    if (bezierCoordinate(0, curve[0], curve[2], 1, t) < x) low = t
    else high = t
  }
  return (low + high) / 2
}

export function sampleMotionEasing(curve: MotionEasing, progress: number) {
  return bezierCoordinate(0, curve[1], curve[3], 1, parameterAt(curve, progress))
}

export function inverseMotionEasing([x1, y1, x2, y2]: MotionEasing, progress: number) {
  return sampleMotionEasing([y1, x1, y2, x2], progress)
}

export function sliceMotionEasing(curve: MotionEasing, from: number, to: number): MotionEasing {
  const u = parameterAt(curve, from),
    v = parameterAt(curve, to)
  const at = (t: number): BezierPoint => [
    bezierCoordinate(0, curve[0], curve[2], 1, t),
    bezierCoordinate(0, curve[1], curve[3], 1, t),
    0,
  ]
  const a = at(u),
    b = at(v)
  const [outgoing, incoming] = fitBezierHandles((t) => at(u + t * (v - u)))
  const normalized = (i: 0 | 1, h: number, base: number) =>
    Math.max(0, Math.min(1, base + h / (b[i] - a[i] || 1)))
  return [
    normalized(0, outgoing[0], 0),
    normalized(1, outgoing[1], 0),
    normalized(0, incoming[0], 1),
    normalized(1, incoming[1], 1),
  ]
}
