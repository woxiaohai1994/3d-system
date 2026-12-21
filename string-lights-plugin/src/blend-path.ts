import { bezierPoint, fitBezierPath, locatePathParameter } from '@pascal-app/core'
import { pathHandles, spanKind, type LightPath } from './light-path'
import { MAX_SUPPORTS } from './schema'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { LightSettings, Vec3 } from './schema'

export type BlendedPath = Pick<
  LightSettings,
  'points' | 'sag' | 'spanSag' | 'closed' | 'curve' | 'tangents' | 'spanKinds'
>
type Path = LightPath & Pick<LightSettings, 'position' | 'rotation'>

export function blendPaths(a: Path, b: Path, fraction: number, reverse = false): BlendedPath {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1)
    throw new Error('混合位置需要在 0 至 1 之间。')
  if (a.closed !== b.closed) throw new Error('两条边界需要同时为开放路径，或同时为闭合路径。')
  const spansA = a.points.length - (a.closed ? 0 : 1)
  const spansB = b.points.length - (b.closed ? 0 : 1)
  const knots = [
    ...Array.from({ length: a.points.length }, (_, i) => i / spansA),
    ...Array.from({ length: b.points.length }, (_, i) => i / spansB),
  ]
    .sort((x, y) => x - y)
    .filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-8)
  if (knots.length > MAX_SUPPORTS)
    throw new Error(`两条边界合并后超过 ${MAX_SUPPORTS} 个挂点，请减少边界挂点。`)
  const matrix = (p: Path) =>
    new Matrix4().compose(
      new Vector3(...p.position),
      new Quaternion().setFromEuler(new Euler(...p.rotation)),
      new Vector3(1, 1, 1),
    )
  const ma = matrix(a),
    mb = matrix(b)
  // Interpolate the two mounting curves first. Gravity is applied once by
  // the finished strand so the interior spans can still be adjusted together.
  const boundary = (path: Path, spans: number, transform: Matrix4, backward = false) => {
    const base = { ...path, sag: 0, spanSag: [] }
    const segment = (t: number) => locatePathParameter(spans, backward ? 1 - t : t)
    return {
      point(t: number) {
        const { start: i, fraction: u } = segment(t)
        const p = bezierPoint(
          path.points[i]!,
          path.points[(i + 1) % path.points.length]!,
          pathHandles(base, i),
          u,
        )
        return new Vector3(...p).applyMatrix4(transform)
      },
      sag(t: number) {
        const i = segment(t).start
        return spanKind(path, i) === 'sag' ? (path.spanSag[i] ?? path.sag) : 0
      },
      kind(t: number) {
        return spanKind(path, segment(t).start)
      },
    }
  }
  const left = boundary(a, spansA, ma),
    right = boundary(b, spansB, mb, reverse)
  const point = (t: number) => left.point(t).lerp(right.point(t), fraction).toArray() as Vec3
  const mix = (x: number, y: number) => x + (y - x) * fraction
  const guide = fitBezierPath(point, knots, a.closed)
  const spanSag: number[] = []
  const spanKinds: LightSettings['curve'][] = []
  for (const [i, t] of knots.slice(0, a.closed ? undefined : -1).entries()) {
    const next = knots[i + 1] ?? 1,
      mid = (t + next) / 2
    const kinds = [left.kind(mid), right.kind(mid)]
    const curved = kinds.some((k) => k === 'bezier' || k === 'smooth')
    spanKinds.push(kinds.includes('sag') ? 'sag' : curved ? 'bezier' : 'straight')
    spanSag.push(mix(left.sag(mid), right.sag(mid)))
  }
  return {
    ...guide,
    spanKinds,
    spanSag,
    sag: mix(a.curve === 'sag' ? a.sag : 0, b.curve === 'sag' ? b.sag : 0),
    closed: a.closed,
    curve: a.curve === b.curve ? a.curve : 'sag',
  }
}
