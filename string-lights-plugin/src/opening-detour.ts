import { type AnyNode, bendBezierHandles, pathPointDistance } from '@pascal-app/core'
import { Vector3 } from 'three'
import { makeLayout } from './layout'
import { knotHandles, spanKind } from './light-path'
import { bindPlanLightSupports } from './plan-light'
import type { StringLightNode } from './schema'

export function canBendAround(node: StringLightNode) {
  return (
    node.mode === 'path' &&
    node.fixture === 'strand' &&
    !node.quickMount &&
    !node.canopy &&
    !node.winding &&
    !node.foliage &&
    !node.blend &&
    !node.missingSupports?.length
  )
}

// Bend all affected spans together in the path's local frame. Keep gravity
// separate so the next whole-strand sag edit still works.
export function bendAroundOpenings(
  node: StringLightNode,
  nodes: Readonly<Record<string, AnyNode>>,
  spans: number[],
) {
  if (!canBendAround(node) || !spans.length) return
  const count = node.points.length
  const spanKinds = Array.from({ length: count - (node.closed ? 0 : 1) }, (_, i) =>
    spanKind(node, i),
  )
  const anchors = new Map(node.anchors.map((a) => [a.index, a]))
  const affected = new Set<number>()
  const directions = []
  for (const i of spans) {
    const j = (i + 1) % count
    const dir = new Vector3()
    for (const k of [i, j]) {
      const anchor = anchors.get(k)
      if (anchor?.normal) dir.add(new Vector3(...anchor.normal))
      if (anchor?.attachment?.parameters.frameT !== undefined) affected.add(k)
    }
    if (dir.lengthSq() < 1e-6) return
    directions.push({
      i,
      j,
      dir: dir.normalize(),
      length: pathPointDistance(node.points[i]!, node.points[j]!),
    })
    if (spanKinds[i] !== 'sag') spanKinds[i] = 'bezier'
  }
  // A bulb touching the edge of a projecting sash cannot be freed by
  // changing curvature alone. Only allow a small extra stand-off at a frame.
  for (const offset of affected.size ? [0, 0.012, 0.025] : [0]) {
    const points = node.points.map((point, k) => {
      const normal = anchors.get(k)?.normal
      if (!offset || !affected.has(k) || !normal) return point
      return new Vector3(...point)
        .addScaledVector(new Vector3(...normal).normalize(), offset)
        .toArray()
    })
    const base = { ...node, points, sag: 0, spanSag: [] }
    const handles = points.map((_, i) => knotHandles(base, i))
    const tangents = handles.map((h) => ({ ...h }))
    for (const shift of [0, 0.025, 0.05, 0.08, 0.12, 0.18, 0.26, 0.38]) {
      if (!shift && !offset) continue
      for (const { i, j, dir, length } of directions) {
        const pair = bendBezierHandles(
          [handles[i]!.outgoing, handles[j]!.incoming],
          dir
            .clone()
            .multiplyScalar(Math.min(length / 2, shift))
            .toArray(),
        )
        tangents[i]!.outgoing = pair[0]
        tangents[j]!.incoming = pair[1]
      }
      const patch = { tangents, spanKinds }
      const candidate = { ...node, points, ...patch }
      if (makeLayout(candidate, nodes).blockedSpans?.length) continue
      if (!offset) return patch
      const bound = bindPlanLightSupports(candidate, (id) => nodes[id], nodes)
      return { ...patch, points, anchors: bound.anchors }
    }
  }
}
