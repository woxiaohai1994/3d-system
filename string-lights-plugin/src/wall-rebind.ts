import {
  type AttachmentLifecycle,
  type AnyNode,
  getWallCurveFrameAt,
  getWallCurveParameter,
  getWallThickness,
  interpolatePathPoint,
  pathPointDistance,
  type WallNode,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import { type LightAnchor, resolveLightAnchor } from './attachment'
import { bindPlanLightSupports, planLightContext } from './plan-light'
import { resolveLightNode } from './resolved-light'
import { MAX_SUPPORTS, type StringLightNode, type Vec3 } from './schema'

type Knot = { point: Vec3; anchor: LightAnchor; span: number }

function nearestPart(parts: WallNode[], p: Vec3) {
  let best = parts[0]!,
    distance = Infinity
  for (const w of parts) {
    const t = getWallCurveParameter(w, p[0], p[2])
    const { point } = getWallCurveFrameAt(w, t)
    const d = Math.hypot(point.x - p[0], point.y - p[2])
    if (d < distance) {
      best = w
      distance = d
    }
  }
  return best
}

// An automatic run has one outgoing wall per corner. Splitting it needs
// a support on each new face, in travel order (not wall creation order).
function splitRun(knot: Knot, end: Vec3, wall: WallNode, parts: WallNode[], distance: number) {
  const { point: a, anchor, span } = knot
  const start = getWallCurveParameter(wall, a[0], a[2])
  const finish = getWallCurveParameter(wall, end[0], end[2])
  if (Math.abs(start - finish) < 1e-7) return []
  const f = getWallCurveFrameAt(wall, start)
  const side = Math.sign((a[0] - f.point.x) * f.normal.x + (a[2] - f.point.y) * f.normal.y) || 1
  const offset = side * (getWallThickness(wall) / 2 + distance)
  const forward = finish > start
  const seams: Knot[] = []
  for (const part of (forward ? parts : [...parts].reverse()).slice(1)) {
    const t = getWallCurveParameter(wall, ...(forward ? part.start : part.end))
    const u = (t - start) / (finish - start)
    if (u <= 1e-6 || u >= 1 - 1e-6) continue
    const { point, normal } = getWallCurveFrameAt(wall, t)
    seams.push({
      point: [
        point.x + normal.x * offset,
        interpolatePathPoint(a, end, u)[1],
        point.y + normal.y * offset,
      ],
      anchor: { ...anchor, nodeId: part.id, normal: [normal.x * side, 0, normal.y * side] },
      span,
    })
  }
  return seams
}

function redundant(a: Vec3, b: Vec3, c: Vec3) {
  const length = pathPointDistance(a, c)
  if (length < 1e-6) return false
  const t = pathPointDistance(a, b) / length
  return t < 1 && pathPointDistance(b, interpolatePathPoint(a, c, t)) < 1e-5
}

function wallRun(node: StringLightNode) {
  return (
    node.quickMount === 'wall' &&
    node.boundary &&
    node.mode === 'path' &&
    !node.blend &&
    !node.canopy &&
    node.curve === 'straight' &&
    !node.tangents?.some(Boolean) &&
    !node.spanKinds?.length &&
    !node.spanSag.length &&
    !node.missingSupports?.length &&
    !node.position.some(Boolean) &&
    !node.rotation.some(Boolean) &&
    node.anchors.length === node.points.length &&
    node.anchors.every((a, i) => a.index === i)
  )
}

// A corner belongs to its outgoing wall. When that wall disappears, the
// incoming run still needs its end, now supported by its own wall.
export function remainingWallRun(
  node: StringLightNode,
  nodes: Readonly<Record<string, AnyNode>>,
  removed: ReadonlySet<string>,
) {
  if (!wallRun(node)) return
  const count = node.points.length - (node.closed ? 0 : 1)
  const gone = (i: number) => removed.has(node.anchors[i]!.nodeId)
  const offset = node.closed ? node.anchors.findIndex((_, i) => gone(i)) + 1 : 0
  const spans = Array.from({ length: count }, (_, i) => (i + offset) % count).filter(
    (i) => !gone(i),
  )
  if (!spans.length || spans.length === count) return
  const live = resolveLightNode(
    node,
    planLightContext(node, (id) => nodes[id], nodes),
  ).node
  const points: Vec3[] = [],
    anchors: LightAnchor[] = [],
    missingSupports: number[] = [],
    skippedSpans: number[] = []
  const append = (index: number, span: number) => {
    anchors.push({ ...node.anchors[span]!, index: points.length })
    points.push(live.points[index]!)
  }
  for (const [j, span] of spans.entries()) {
    if (node.skippedSpans?.includes(span)) skippedSpans.push(points.length)
    append(span, span)
    const end = (span + 1) % live.points.length
    const next = spans[j + 1]
    if (next === end) continue
    append(end, span)
    if (next !== undefined) {
      missingSupports.push(points.length)
      points.push(interpolatePathPoint(live.points[end]!, live.points[next]!, 0.5))
    }
  }
  if (points.length > MAX_SUPPORTS) return
  const patch = {
    points,
    anchors,
    closed: false,
    surfaceTargets: [...new Set(anchors.map((a) => a.nodeId))],
    boundary: { ...node.boundary!, range: 'edge' as const, edge: 0 },
    skippedSpans: node.skippedSpans && skippedSpans,
    missingSupports: missingSupports.length ? missingSupports : undefined,
  }
  patch.anchors = bindPlanLightSupports({ ...node, ...patch }, (id) => nodes[id], nodes).anchors
  return patch
}

export const rebindWallSupports: NonNullable<AttachmentLifecycle<StringLightNode>['rebind']> = (
  node,
  previous,
  next,
  replacements,
) => {
  if (!node.anchors.some((a) => replacements.has(a.nodeId))) return
  const live = resolveLightNode(
    node,
    planLightContext(node, (id) => previous[id], previous),
  ).node
  const automatic = wallRun(node)
  const knots: Knot[] = []
  const anchors = node.anchors.map((a) => {
    const wall = previous[a.nodeId]
    const parts = replacements.get(a.nodeId)?.filter((w): w is WallNode => w.type === 'wall')
    const point = live.points[a.index]!
    let anchor = a
    if (parts?.length && wall?.type === 'wall') {
      const old = resolveLightAnchor(a, previous)
      const p = transformPoint(nodeLevelFrame(old.nodeId, previous), old.point)
      anchor = { ...a, nodeId: nearestPart(parts, p).id, attachment: undefined }
    }
    if (automatic) {
      const knot = { point, anchor, span: a.index }
      knots.push(knot)
      if (
        parts &&
        parts.length > 1 &&
        wall?.type === 'wall' &&
        (node.closed || a.index + 1 < live.points.length)
      )
        knots.push(
          ...splitRun(
            knot,
            live.points[(a.index + 1) % live.points.length]!,
            wall,
            parts,
            node.boundary!.distance,
          ),
        )
    }
    return anchor
  })
  const patch = {
    points: live.points,
    anchors,
    skippedSpans: node.skippedSpans,
    surfaceTargets: node.surfaceTargets,
  }
  if (automatic && knots.length <= MAX_SUPPORTS) {
    const keep = knots.filter(({ point, anchor, span }, i) => {
      const prior = knots[i - 1]
      const following = knots[i + 1] ?? (node.closed ? knots[0] : undefined)
      if (
        !prior ||
        !following ||
        prior.anchor.nodeId !== anchor.nodeId ||
        node.anchors[prior.span]!.nodeId === node.anchors[span]!.nodeId ||
        node.skippedSpans?.includes(prior.span) !== node.skippedSpans?.includes(span)
      )
        return true
      return !redundant(prior.point, point, following.point)
    })
    patch.points = keep.map((k) => k.point)
    patch.anchors = keep.map((k, index) => ({ ...k.anchor, index }))
    patch.skippedSpans =
      node.skippedSpans && keep.flatMap((k, i) => (node.skippedSpans!.includes(k.span) ? [i] : []))
  }
  const hosts = patch.anchors.map((a) => a.nodeId)
  patch.surfaceTargets = [
    ...new Set([...hosts, ...node.surfaceTargets.filter((id) => !replacements.has(id))]),
  ]
  const rebound = bindPlanLightSupports({ ...node, ...patch }, (id) => next[id], next)
  patch.anchors = rebound.anchors
  return patch
}
