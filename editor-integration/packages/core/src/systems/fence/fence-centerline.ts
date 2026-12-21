import type { FenceNode } from '../../schema'
import { getWallCurveFrameAt, getWallCurveLength, sampleWallCenterline } from '../wall/wall-curve'
import type { Point2D } from '../wall/wall-mitering'
import {
  getFenceSplineFrameAt,
  getFenceSplineLength,
  isSplineFence,
  sampleFenceSpline,
} from './fence-spline'

/**
 * Unified fence centerline accessors. A fence is either:
 *   - a spline fence (`path` of >= 2 control points) → smooth Catmull-Rom, or
 *   - a straight / single-arc fence (`start`/`end` + optional `curveOffset`).
 *
 * These wrappers branch on `isSplineFence` and return the SAME shapes the wall
 * arc helpers return, so every consumer (3D geometry, 2D floor-plan, length,
 * handles) can sample the centerline without caring which kind it is. Wall arc
 * math in `wall-curve.ts` is untouched — walls never carry a `path`.
 */

const DEFAULT_SAMPLE_SEGMENTS = 96

type CurveFrame = {
  point: Point2D
  tangent: Point2D
  normal: Point2D
}

export function getFenceCenterlineFrameAt(fence: FenceNode, t: number): CurveFrame {
  if (isSplineFence(fence) && fence.path) {
    return getFenceSplineFrameAt(fence.path, t, fence.tangents)
  }
  return getWallCurveFrameAt(fence, t)
}

export function sampleFenceCenterline(
  fence: FenceNode,
  segments = DEFAULT_SAMPLE_SEGMENTS,
): Point2D[] {
  if (isSplineFence(fence) && fence.path) {
    // Spread the requested sample budget across the spans so a long path still
    // reads smoothly without exploding the point count.
    const spanCount = Math.max(1, fence.path.length - 1)
    const perSpan = Math.max(2, Math.ceil(segments / spanCount))
    return sampleFenceSpline(fence.path, fence.tangents, perSpan)
  }
  return sampleWallCenterline(fence, segments)
}

export function getFenceCenterlineLength(
  fence: FenceNode,
  segments = DEFAULT_SAMPLE_SEGMENTS,
): number {
  if (isSplineFence(fence) && fence.path) {
    const spanCount = Math.max(1, fence.path.length - 1)
    const perSpan = Math.max(2, Math.ceil(segments / spanCount))
    return getFenceSplineLength(fence.path, fence.tangents, perSpan)
  }
  return getWallCurveLength(fence, segments)
}

/** Follow the chosen centreline in both directions. A fork stops traversal
 * before any compatibility filter, so a change of style cannot choose a branch.
 * The picked fence always keeps its original drawing direction. */
export function getFenceRun(
  host: FenceNode,
  candidates: readonly FenceNode[],
  tolerance: number,
  accepts?: (fence: FenceNode) => boolean,
) {
  type End = FenceNode['start']
  const meets = (a: End, b: End) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance
  const sequence = (f: FenceNode, reverse: boolean) => ({
    host: f,
    reverse,
    start: reverse ? f.end : f.start,
    end: reverse ? f.start : f.end,
  })
  const parts = [sequence(host, false)]
  const seen = new Set([host.id])
  const rails = [
    host,
    ...candidates.filter(
      (f) =>
        f.id !== host.id &&
        f.parentId === host.parentId &&
        f.visible !== false &&
        !f.metadata?.isGhostPreview,
    ),
  ]
  let closed = meets(host.start, host.end) && !!host.path?.length
  for (const forward of [true, false]) {
    while (!closed) {
      const tip = forward ? parts.at(-1)! : parts[0]!
      const junction = forward ? tip.end : tip.start
      const options = rails.filter(
        (f) => f.id !== tip.host.id && (meets(f.start, junction) || meets(f.end, junction)),
      )
      if (options.length !== 1) break
      const f = options[0]!
      if (seen.has(f.id)) {
        closed = parts.length > 1 && meets(parts[0]!.start, parts.at(-1)!.end)
        break
      }
      if (accepts && !accepts(f)) break
      const next = sequence(f, meets(forward ? f.end : f.start, junction))
      seen.add(f.id)
      if (forward) parts.push(next)
      else parts.unshift(next)
    }
  }
  return { parts, closed }
}
