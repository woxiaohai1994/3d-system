import {
  type BezierHandles,
  bendBezierHandles,
  centripetalBezierHandle,
  drawnBezierHandles,
  mirroredBezierHandle,
  smoothBezierHandles,
  splitBezierSpan,
  straightBezierHandles,
} from '@pascal-app/core'
import { seededRandom } from './bulb-colors'
import { MAX_SUPPORTS, type LightSettings, type Vec3 } from './schema'

export type LightPath = Pick<
  LightSettings,
  | 'points'
  | 'closed'
  | 'missingSupports'
  | 'skippedSpans'
  | 'curve'
  | 'tangents'
  | 'spanKinds'
  | 'sag'
  | 'spanSag'
  | 'naturalness'
  | 'seed'
>
export function isBrokenSpan(path: Pick<LightSettings, 'points' | 'missingSupports'>, i: number) {
  return !!path.missingSupports?.some((k) => k === i || k === (i + 1) % path.points.length)
}

export function spanKind(path: LightPath, index: number) {
  return path.spanKinds?.[index] ?? path.curve
}

export function spanDepth(path: LightPath, index: number) {
  if (spanKind(path, index) !== 'sag') return 0
  const base = path.spanSag[index] ?? path.sag
  return base * spanScale(path, index)
}
function spanScale(path: LightPath, index: number) {
  return 1 + (path.naturalness ?? 0) * 0.24 * (2 * seededRandom(path.seed + index * 379 + 97)() - 1)
}

// Undo the grabbed span's stable variation so its midpoint follows the pointer.
export function sagAfterDrag(path: LightPath, index: number, deltaY: number) {
  return path.sag - deltaY / spanScale(path, index)
}

export function linkedSag(path: LightPath, base: number) {
  const sag = Math.max(0, Math.min(20, base))
  if (!path.spanSag.length) return { sag, spanSag: [] }
  const offset = sag - path.sag
  return {
    sag,
    spanSag: path.spanSag.map((v, i) =>
      spanKind(path, i) === 'sag' ? Math.max(0, Math.min(20, v + offset)) : v,
    ),
  }
}

export function pathHandles(n: LightPath, i: number): [Vec3, Vec3] {
  const { points, closed } = n,
    count = points.length,
    j = (i + 1) % count
  const a = points[i]!,
    b = points[j]!,
    kind = spanKind(n, i)
  if (kind === 'smooth')
    return [
      centripetalBezierHandle(points[closed ? (i + count - 1) % count : i - 1], a, b),
      centripetalBezierHandle(points[closed ? (j + 1) % count : j + 1], b, a),
    ]
  const straight = straightBezierHandles(a, b)
  if (kind === 'straight') return straight
  const handles: [Vec3, Vec3] = [
    n.tangents?.[i]?.outgoing ?? straight[0],
    n.tangents?.[j]?.incoming ?? straight[1],
  ]
  return kind === 'sag' ? bendBezierHandles(handles, [0, -spanDepth(n, i), 0]) : handles
}

export function knotHandles(n: LightPath, index: number): BezierHandles {
  const count = n.points.length
  const incoming =
    index > 0 || n.closed ? pathHandles(n, (index + count - 1) % count)[1] : ([0, 0, 0] as Vec3)
  const outgoing = index < count - 1 || n.closed ? pathHandles(n, index)[0] : ([0, 0, 0] as Vec3)
  return { incoming, outgoing }
}

// Gravity is a span constraint, never bake it into the adjacent knot.
function baseKnotHandles(n: LightPath, index: number): BezierHandles {
  return knotHandles({ ...n, sag: 0, spanSag: [] }, index)
}

export function editableHandle(n: LightPath, index: number, side: keyof BezierHandles) {
  const count = n.points.length
  if (count < 2 || !n.points[index]) return
  const span = side === 'incoming' ? (index + count - 1) % count : index
  if ((!n.closed && span === count - 1) || isBrokenSpan(n, span)) return
  const kind = spanKind(n, span)
  if (kind === 'straight' || (kind === 'sag' && !n.tangents?.[index])) return
  return baseKnotHandles(n, index)[side]
}

export function reshapeKnot(
  n: LightPath,
  index: number,
  edit: 'smooth' | 'corner' | { side: keyof BezierHandles; offset: Vec3; independent: boolean },
) {
  const count = n.points.length
  const before = (index + count - 1) % count
  const tangents = Array.from({ length: count }, (_, i) => n.tangents?.[i] ?? null)
  const spanKinds = Array.from({ length: count - (n.closed ? 0 : 1) }, (_, i) => spanKind(n, i))
  const previous = n.points[n.closed ? before : index - 1]
  const next = n.points[n.closed ? (index + 1) % count : index + 1]
  const point = n.points[index]!
  const original = baseKnotHandles(n, index)
  if (typeof edit === 'string') {
    tangents[index] =
      edit === 'smooth'
        ? smoothBezierHandles(previous, point, next)
        : {
            incoming: previous ? straightBezierHandles(previous, point)[1] : [0, 0, 0],
            outgoing: next ? straightBezierHandles(point, next)[0] : [0, 0, 0],
          }
  } else {
    const other = edit.side === 'incoming' ? 'outgoing' : 'incoming'
    tangents[index] = {
      ...original,
      [edit.side]: edit.offset,
      [other]: edit.independent
        ? original[other]
        : mirroredBezierHandle(original[edit.side], original[other], edit.offset),
    }
  }
  for (const i of [before, index]) {
    if (!spanKinds[i] || spanKinds[i] === 'sag') continue
    if (
      typeof edit !== 'string' &&
      edit.independent &&
      i !== (edit.side === 'incoming' ? before : index)
    )
      continue
    if (spanKinds[i] === 'smooth') {
      const j = (i + 1) % count
      tangents[i] ??= baseKnotHandles(n, i)
      tangents[j] ??= baseKnotHandles(n, j)
    }
    spanKinds[i] = 'bezier'
  }
  return { tangents, spanKinds }
}

export function drawnKnot(offset: Vec3): BezierHandles {
  const [outgoing, incoming] = drawnBezierHandles([0, 0, 0], [0, 0, 0], offset, offset)
  return { incoming, outgoing }
}

export function divideSpan(
  n: LightPath & Pick<LightSettings, 'anchors'>,
  index: number,
  u = 0.5,
  mountingHeight = false,
) {
  if (
    index < 0 ||
    index >= n.points.length - (n.closed ? 0 : 1) ||
    !Number.isInteger(index) ||
    !(u > 0 && u < 1)
  )
    throw new Error('请选择有效的曲线段。')
  if (n.points.length >= MAX_SUPPORTS) throw new Error('挂点已达上限。')
  const count = n.points.length,
    next = (index + 1) % count
  const { outgoing, knot, incoming } = splitBezierSpan(
    n.points[index]!,
    n.points[next]!,
    mountingHeight
      ? straightBezierHandles(n.points[index]!, n.points[next]!)
      : pathHandles(n, index),
    u,
  )
  const points = [...n.points],
    tangents = n.points.map((_, i) => n.tangents?.[i] ?? null)
  const spanKinds = Array.from({ length: count - (n.closed ? 0 : 1) }, (_, i) => spanKind(n, i))
  const spanSag = spanKinds.map((kind, i) =>
    kind === 'sag' && i > index
      ? Math.min(20, spanDepth(n, i) / spanScale(n, i + 1))
      : (n.spanSag[i] ?? n.sag),
  )
  points.splice(index + 1, 0, knot.position)
  if (isBrokenSpan(n, index)) throw new Error('请先把断开的挂点拖到新表面。')
  const skippedSpans = n.skippedSpans?.flatMap((s) =>
    s === index ? [s, s + 1] : [s > index ? s + 1 : s],
  )
  const missingSupports = n.missingSupports?.map((k) => (k > index ? k + 1 : k))
  const anchors = n.anchors.map((a) => (a.index > index ? { ...a, index: a.index + 1 } : a))
  if (mountingHeight) {
    const sag = n.spanSag[index] ?? n.sag
    spanSag.splice(index, 1, sag, sag)
    spanKinds.splice(index, 1, 'sag', 'sag')
    tangents.splice(index + 1, 0, null)
    return { points, tangents, spanKinds, spanSag, anchors, missingSupports, skippedSpans }
  }
  const kind = spanKind(n, index)
  if (kind === 'smooth') {
    for (let i = 0; i < count; i++) tangents[i] ??= baseKnotHandles(n, i)
    spanKinds.forEach((value, i) => {
      if (value === 'smooth') spanKinds[i] = 'bezier'
    })
  }
  const part = kind === 'smooth' ? 'bezier' : kind
  const sag = spanDepth(n, index)
  const depths = [sag * u * u, sag * (1 - u) * (1 - u)]
  spanKinds.splice(index, 1, part, part)
  spanSag.splice(index, 1, ...depths.map((d, i) => Math.min(20, d / spanScale(n, index + i))))
  const left = bendBezierHandles([outgoing, knot.incoming], [0, depths[0]!, 0])
  const right = bendBezierHandles([knot.outgoing, incoming], [0, depths[1]!, 0])
  tangents[index] = { ...baseKnotHandles(n, index), outgoing: left[0] }
  tangents[next] = { ...baseKnotHandles(n, next), incoming: right[1] }
  tangents.splice(index + 1, 0, { incoming: left[1], outgoing: right[0] })
  return { points, tangents, spanKinds, spanSag, anchors, missingSupports, skippedSpans }
}
