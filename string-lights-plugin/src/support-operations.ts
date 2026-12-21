import {
  locatePathDistance,
  pathLengths,
  pathPointDistance,
  sampleBezierSpan,
  straightBezierHandles,
} from '@pascal-app/core'
import { type LightPath, spanKind, pathHandles, divideSpan } from './light-path'
import { MAX_SUPPORTS } from './schema'
import type { LightSettings, Vec3 } from './schema'

export type SupportPath = LightPath & Pick<LightSettings, 'anchors'>
export type SupportPatch = Pick<
  LightSettings,
  'points' | 'anchors' | 'missingSupports' | 'skippedSpans' | 'tangents' | 'spanKinds' | 'spanSag'
>
export type SupportBatch =
  | { mode: 'count'; count: number; span?: number }
  | { mode: 'spacing'; spacing: number; span?: number }

export function subdivideSupports(
  path: SupportPath,
  options: SupportBatch,
  measuredPoints: readonly Vec3[] = path.points,
): { patch: SupportPatch; inserted: number[] } {
  const spans = path.points.length - (path.closed ? 0 : 1)
  if (
    options.span !== undefined &&
    (!Number.isInteger(options.span) || options.span < 0 || options.span >= spans)
  )
    throw new Error('请选择有效的路径段。')
  if (
    options.mode === 'count' &&
    (!Number.isInteger(options.count) || options.count < 1 || options.count > MAX_SUPPORTS - 2)
  )
    throw new Error(`每段新增挂点数量需要在 1 至 ${MAX_SUPPORTS - 2} 之间。`)
  if (options.mode === 'spacing' && (!Number.isFinite(options.spacing) || options.spacing < 0.02))
    throw new Error('挂点间距至少为 0.02 米。')
  const inserted: number[] = []
  let current = path
  for (let i = 0; i < spans; i++) {
    if (options.span !== undefined && options.span !== i) continue
    const start = i + inserted.length
    const a = path.points[i]!,
      b = path.points[(i + 1) % path.points.length]!
    const kind = spanKind(path, i)
    // Additional supports on a plain suspension hang at the mounting height.
    // Authored bends are split on the curve, including the closing span.
    const suspension =
      kind === 'sag' && !path.tangents?.[i] && !path.tangents?.[(i + 1) % path.points.length]
    const handles = suspension ? straightBezierHandles(a, b) : pathHandles(path, i)
    const samples = sampleBezierSpan(a, b, handles, suspension || kind === 'straight' ? 1 : 128)
    const lengths = pathLengths(samples, pathPointDistance)
    const local = pathPointDistance(a, b)
    const scale =
      local > 1e-8
        ? pathPointDistance(measuredPoints[i]!, measuredPoints[(i + 1) % path.points.length]!) /
          local
        : 1
    const total = lengths.at(-1)! * scale
    if (total < 1e-7) continue
    const count =
      options.mode === 'count'
        ? options.count
        : Math.max(0, Math.ceil(total / options.spacing - 1e-8) - 1)
    if (current.points.length + count > MAX_SUPPORTS)
      throw new Error(`生成后超过 ${MAX_SUPPORTS} 个挂点，请减少数量或增大间距。`)
    let end = 1
    for (let j = count; j > 0; j--) {
      const at = options.mode === 'count' ? (total * j) / (count + 1) : j * options.spacing
      const u = locatePathDistance(lengths, at / scale).u
      const patch = divideSpan(current, start, u / end, suspension)
      end = u
      current = { ...current, ...patch }
    }
    for (let j = 1; j <= count; j++) inserted.push(start + j)
  }
  const { points, tangents, spanKinds, spanSag, anchors, missingSupports, skippedSpans } = current
  return {
    patch: { points, tangents, spanKinds, spanSag, anchors, missingSupports, skippedSpans },
    inserted,
  }
}

export function removeSupport(path: SupportPath, index: number): SupportPatch {
  if (path.points.length <= 2) throw new Error('路径至少保留两个挂点。')
  if (!Number.isInteger(index) || !path.points[index]) throw new Error('找不到这个挂点。')
  const retained = path.points.map((_, i) => i).filter((i) => i !== index)
  return {
    skippedSpans: path.skippedSpans?.flatMap((s) => {
      const next = retained.indexOf(s)
      return next >= 0 && (path.closed || next < retained.length - 1) ? [next] : []
    }),
    missingSupports: path.missingSupports
      ?.filter((k) => k !== index)
      .map((k) => (k > index ? k - 1 : k)),
    tangents: path.tangents?.filter((_, i) => i !== index),
    spanKinds: path.spanKinds
      ?.filter((_, i) => i !== index)
      .slice(0, retained.length - (path.closed ? 0 : 1)),
    points: retained.map((i) => [...path.points[i]!] as Vec3),
    anchors: path.anchors
      .filter((a) => a.index !== index && path.points[a.index])
      .map((a) => ({
        ...a,
        index: a.index > index ? a.index - 1 : a.index,
      })),
    spanSag: retained
      .slice(0, path.closed ? undefined : -1)
      .map((i) => path.spanSag[i] ?? path.sag),
  }
}
