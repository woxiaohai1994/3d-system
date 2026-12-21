import {
  type BezierHandles,
  interpolatePathPoint,
  locatePathDistance,
  pathLengths,
  pathPointDistance,
  sampleBezierSpan,
  splitBezierSpan,
} from '@pascal-app/core'
import type { LightSettings, Vec3 } from './schema'

export type FrameSection = Extract<LightSettings['frameRange'], object>
type Shape = {
  points: Vec3[]
  tangents: BezierHandles[]
  spanKinds: NonNullable<LightSettings['spanKinds']>
  closed: boolean
}

// Use the same measured perimeter for the screen grips and the saved cut.
export function frameTrack({ points, tangents, spanKinds, closed }: Shape) {
  let total = 0
  const spans = Array.from({ length: closed ? points.length : points.length - 1 }, (_, i) => {
    const j = (i + 1) % points.length
    const a = points[i]!,
      b = points[j]!
    const handles: [Vec3, Vec3] | undefined =
      spanKinds[i] === 'bezier' ? [tangents[i]!.outgoing, tangents[j]!.incoming] : undefined
    const samples = handles ? sampleBezierSpan(a, b, handles, 32) : [a, b]
    const lengths = pathLengths(samples, pathPointDistance)
    const start = total
    total += lengths.at(-1)!
    return { a, b, handles, samples, lengths, start, end: total }
  })
  return { spans, total }
}

export function cutFrame<T>(shape: Shape, labels: T[], range: FrameSection) {
  const { spans, total } = frameTrack(shape)
  const from = range.start * total,
    to = range.end * total
  const points: Vec3[] = []
  const tangents: BezierHandles[] = []
  const spanKinds: Shape['spanKinds'] = []
  const parts: T[] = []
  const append = (p: Vec3) => {
    points.push(p)
    tangents.push({ incoming: [0, 0, 0], outgoing: [0, 0, 0] })
  }
  const cut = (start: number, end: number) => {
    spans.forEach((span, i) => {
      const low = Math.max(start, span.start),
        high = Math.min(end, span.end)
      if (high - low < 1e-6) return
      const u = low === span.start ? 0 : locatePathDistance(span.lengths, low - span.start).u
      const v = high === span.end ? 1 : locatePathDistance(span.lengths, high - span.start).u
      let { a, b, handles } = span
      if (handles) {
        if (v < 1) {
          const right = splitBezierSpan(a, b, handles, v)
          b = right.knot.position
          handles = [right.outgoing, right.knot.incoming]
        }
        if (u > 0) {
          const left = splitBezierSpan(a, b, handles, u / v)
          a = left.knot.position
          handles = [left.knot.outgoing, left.incoming]
        }
      } else {
        if (v < 1) b = interpolatePathPoint(span.a, span.b, v)
        if (u > 0) a = interpolatePathPoint(span.a, span.b, u)
      }
      if (!points.length) append(a)
      if (handles) tangents.at(-1)!.outgoing = handles[0]
      append(b)
      if (handles) tangents.at(-1)!.incoming = handles[1]
      parts.push(labels[i]!)
      spanKinds.push(handles ? 'bezier' : 'straight')
    })
  }
  if (from > to && shape.closed) {
    cut(from, total)
    cut(0, to)
  } else cut(from, to)
  if (points.length < 2) throw Error('请沿框拉开起点和终点。')
  return { points, tangents, spanKinds, parts }
}

export function moveFrameEnd(
  range: FrameSection,
  key: 'start' | 'end',
  position: number,
  loop: boolean,
) {
  const t = Math.max(0, Math.min(1, position))
  const next = { ...range, [key]: t }
  const length = next.end - next.start
  if ((loop && length < 0 ? length + 1 : length) < 0.002 || (loop && length > 0.998)) return range
  return next
}
