import { interpolatePathPoint, pathPointDistance, type AnyNode } from '@pascal-app/core'
import { defaultBoundary, roofEdge, wallTop } from './boundary-layout'
import { layoutOnHost } from './quick-layout'
import type { LightSettings, Vec3 } from './schema'

export type Canopy = NonNullable<LightSettings['canopy']>
export const neededSupports = (config: Canopy) => (config.pattern === 'fan' ? 3 : 4)

// The rail ends are ordinary, live supports. Only their current positions
// are used for interpolation. No frozen world-space copies of the rows.
export function canopyRows(value: LightSettings): [Vec3, Vec3][] {
  const canopy = value.canopy
  if (!canopy || value.missingSupports?.length || value.points.length < neededSupports(canopy))
    return []
  const [a, b, c, d] = value.points
  const fan = canopy.pattern === 'fan'
  const first = fan && canopy.flip && d ? d : c!
  const reversed =
    !fan &&
    pathPointDistance(a!, c!) + pathPointDistance(b!, d!) >
      pathPointDistance(a!, d!) + pathPointDistance(b!, c!)
  return Array.from({ length: canopy.rows }, (_, i) => {
    const t = (i + 0.5) / canopy.rows
    return [
      interpolatePathPoint(a!, b!, t),
      fan ? [...first] : interpolatePathPoint(c!, d!, reversed ? 1 - t : t),
    ]
  })
}

export function supportEdge(
  nodes: Record<string, AnyNode>,
  id: string,
  point: Vec3,
  normal: Vec3,
  margin: number,
) {
  const host = nodes[id]
  const config = {
    ...defaultBoundary,
    range: 'edge' as const,
    distance: Math.max(0.08, margin + 0.02),
  }
  if (host?.type === 'wall') {
    if (host.curveOffset) throw new Error('弯墙请改用挂点选取支撑。')
    return wallTop(nodes, host, config, normal)
  }
  if (host?.type === 'fence' && !host.curveOffset && !host.path?.length) {
    const rail = layoutOnHost(nodes, id, true, 0, undefined, {
      bulbSize: 2 * margin,
      cableRadius: 0.002,
    })
    return {
      points: [rail.points[0]!, rail.points.at(-1)!],
      anchors: [rail.anchors[0]!, rail.anchors.at(-1)!],
    }
  }
  if (host?.type === 'roof' || host?.type === 'roof-segment') {
    const candidates = [0, 1, 2, 3].map((edge) => roofEdge(nodes, id, { ...config, edge }))
    const distance = (points: Vec3[]) => {
      const a = points[0]!,
        b = points.at(-1)!
      const t = Math.max(
        0,
        Math.min(
          1,
          a.reduce((sum, x, k) => sum + (point[k]! - x) * (b[k]! - x), 0) /
            (pathPointDistance(a, b) ** 2 || 1),
        ),
      )
      return pathPointDistance(point, interpolatePathPoint(a, b, t))
    }
    const near = candidates.sort((u, v) => distance(u.points) - distance(v.points))[0]!
    if (near.points.length === 2) return near
  }
  throw new Error('请选直墙、直栅栏或直屋檐，其他支撑可以用挂点。')
}
