import {
  type BezierPoint,
  sampleBezierSpan,
  pathLengths,
  locatePathParameter,
  smoothBezierHandles,
  bendBezierHandles,
  straightBezierHandles,
} from '../../lib/bezier-path'
import type { FenceNode } from '../../schema'
import type { Point2D } from '../wall/wall-mitering'

/**
 * Pure 2D spline sampling for fences whose centerline is defined by a `path`
 * of control points (the "flying path" curved fence).
 *
 * Each control point carries an OUT-handle offset vector. When the user has
 * not adjusted it, the handle defaults to a distance-aware Catmull-Rom-style
 * tangent: direction comes from neighbouring points, while length is capped by
 * the shorter adjacent span. When the user drags a tangent handle (stored in
 * `tangents[i]`), that point's handle becomes the stored vector and the IN
 * handle is its mirror, so the curve stays smooth (C1) through the point but
 * bends to taste. Each span is then a cubic Bézier between consecutive points
 * using their handles.
 *
 * Lives in `@pascal-app/core` and imports NO Three.js — the same `CurveFrame`
 * shape that `wall-curve.ts` returns (point / tangent / normal) is produced
 * here so the spline branch is a drop-in for the arc branch in every consumer.
 */

const EPSILON = 1e-6
const DEFAULT_SEGMENTS_PER_SPAN = 32
const TWO_POINT_CURVE_SAGITTA_RATIO = 0.18
const TWO_POINT_CURVE_MIN_SAGITTA = 0.18
const TWO_POINT_CURVE_MAX_SAGITTA = 1.2

type FenceSplineLike = Pick<FenceNode, 'path'>
type TangentList = ReadonlyArray<readonly [number, number] | null> | undefined

export function isSplineFence(fence: FenceSplineLike): boolean {
  return Array.isArray(fence.path) && fence.path.length >= 2
}

type CurveFrame = {
  point: Point2D
  tangent: Point2D
  normal: Point2D
}

function toPoints(path: ReadonlyArray<readonly [number, number]>): Point2D[] {
  return path.map(([x, y]) => ({ x, y }))
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * OUT-handle offset vector for control point `index` — the stored tangent if
 * the user has adjusted it, otherwise the automatic distance-aware tangent
 * (endpoints duplicate the neighbour so the ends stay tangent to their single
 * span). The IN handle is the negation of this.
 *
 * Exported so the editing UI can draw the tangent line / handle dots at the
 * right place even before the user has dragged them.
 */
export function getFenceControlHandle(
  path: ReadonlyArray<readonly [number, number]>,
  tangents: TangentList,
  index: number,
): Point2D {
  const stored = tangents?.[index]
  if (stored) {
    return { x: stored[0], y: stored[1] }
  }
  const toPoint = (p: readonly [number, number] | undefined): BezierPoint | undefined =>
    p && [p[0], 0, p[1]]
  const {
    outgoing: [x, , y],
  } = smoothBezierHandles(
    toPoint(path[index - 1]),
    toPoint(path[index])!,
    toPoint(path[index + 1]),
    true,
  )
  return { x, y }
}

export function getTwoPointFenceCurveTangents(
  path: ReadonlyArray<readonly [number, number]>,
): Array<[number, number] | null> | undefined {
  if (path.length !== 2) return undefined
  const start = path[0]!
  const end = path[1]!
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const chordLength = Math.hypot(dx, dy)
  if (chordLength < EPSILON) return undefined

  const normalX = -dy / chordLength
  const normalY = dx / chordLength
  const sagitta = clamp(
    chordLength * TWO_POINT_CURVE_SAGITTA_RATIO,
    TWO_POINT_CURVE_MIN_SAGITTA,
    TWO_POINT_CURVE_MAX_SAGITTA,
  )
  const [outgoing, incoming] = bendBezierHandles(
    straightBezierHandles([start[0], 0, start[1]], [end[0], 0, end[1]]),
    [normalX * sagitta, 0, normalY * sagitta],
  )
  return [
    [outgoing[0], outgoing[2]],
    [-incoming[0], -incoming[2]],
  ]
}

function hasAnyTangent(tangents: TangentList): boolean {
  return Array.isArray(tangents) && tangents.some((t) => t != null)
}

/**
 * Sample the spline centerline into a polyline. Control points are honored as
 * on-curve anchors; `segmentsPerSpan` controls smoothness between them.
 * Returns `(segmentsPerSpan * spanCount) + 1` points, first == path[0],
 * last == path[-1].
 */
export function sampleFenceSpline(
  path: ReadonlyArray<readonly [number, number]>,
  tangents?: TangentList,
  segmentsPerSpan = DEFAULT_SEGMENTS_PER_SPAN,
): Point2D[] {
  const pts = toPoints(path)
  if (pts.length === 0) return []
  if (pts.length === 1) return [pts[0]!]
  // Two points with no adjusted tangents is a straight segment.
  if (pts.length === 2 && !hasAnyTangent(tangents)) return [pts[0]!, pts[1]!]

  const steps = Math.max(1, Math.floor(segmentsPerSpan))
  const result: Point2D[] = [pts[0]!]

  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i]!
    const p2 = pts[i + 1]!
    const outHandle = getFenceControlHandle(path, tangents, i)
    const nextHandle = getFenceControlHandle(path, tangents, i + 1)
    const samples = sampleBezierSpan(
      [p1.x, 0, p1.y],
      [p2.x, 0, p2.y],
      [
        [outHandle.x, 0, outHandle.y],
        [-nextHandle.x, 0, -nextHandle.y],
      ],
      steps,
    )
    for (let j = 1; j < samples.length; j++) {
      const [x, , y] = samples[j]!
      result.push({ x, y })
    }
  }

  return result
}

function frameFromPolyline(points: Point2D[], t: number): CurveFrame {
  if (points.length === 0) {
    return {
      point: { x: 0, y: 0 },
      tangent: { x: 1, y: 0 },
      normal: { x: 0, y: 1 },
    }
  }
  if (points.length === 1) {
    return {
      point: points[0]!,
      tangent: { x: 1, y: 0 },
      normal: { x: 0, y: 1 },
    }
  }

  const { start: lower, end: upper, fraction: localU } = locatePathParameter(points.length - 1, t)
  const a = points[lower]!
  const b = points[upper]!
  const point = {
    x: a.x + (b.x - a.x) * localU,
    y: a.y + (b.y - a.y) * localU,
  }

  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const tangent = len < EPSILON ? { x: 1, y: 0 } : { x: dx / len, y: dy / len }

  return {
    point,
    tangent,
    normal: { x: -tangent.y, y: tangent.x },
  }
}

/**
 * Frame (point + tangent + normal) at parameter `t` in [0, 1] along the spline
 * centerline. Same return shape as `getWallCurveFrameAt` so it is a drop-in for
 * the arc branch. `t` is uniform over the sampled polyline (arc length is not
 * reparameterised — adequate for marching posts / rails and far cheaper).
 */
export function getFenceSplineFrameAt(
  path: ReadonlyArray<readonly [number, number]>,
  t: number,
  tangents?: TangentList,
  segmentsPerSpan = DEFAULT_SEGMENTS_PER_SPAN,
): CurveFrame {
  return frameFromPolyline(sampleFenceSpline(path, tangents, segmentsPerSpan), t)
}

/** Total polyline length of the sampled spline centerline. */
export function getFenceSplineLength(
  path: ReadonlyArray<readonly [number, number]>,
  tangents?: TangentList,
  segmentsPerSpan = DEFAULT_SEGMENTS_PER_SPAN,
): number {
  const points = sampleFenceSpline(path, tangents, segmentsPerSpan)
  return pathLengths(points, distance).at(-1)!
}
