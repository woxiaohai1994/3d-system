import { type AnyNode, getFenceRun } from '@pascal-app/core'
import { Vector3 } from 'three'
import { captureLightAnchor } from './attachment'
import { surfaceOffset } from './bulb-shape'
import { fenceNeighbours, RailRangeError } from './fence-guide'
import { layoutOnHost } from './quick-layout'
import type { StringLightNode } from './schema'

type Scene = Readonly<Record<string, AnyNode>>

// Only refit untouched automatic stations. A hand-edited path belongs to its
// own anchors, even if it originally came from a rail.
export function refitRail(n: StringLightNode, previous: Scene, next: Scene, updated = n) {
  const id = n.surfaceTargets[0]
  const nextId = updated.surfaceTargets[0]
  if (
    !nextId ||
    n.quickMount !== 'fence' ||
    !n.railSeat ||
    !id ||
    n.mode !== 'path' ||
    n.blend ||
    n.canopy ||
    previous[id]?.type !== 'fence' ||
    next[nextId]?.type !== 'fence' ||
    n.missingSupports?.length ||
    n.anchors.length !== n.points.length ||
    n.position.some(Boolean) ||
    n.rotation.some(Boolean) ||
    n.anchors.some((a) => !n.surfaceTargets.includes(a.nodeId)) ||
    n.spanKinds?.length ||
    (n.closed && !n.railSeat.run)
  )
    return
  const fit = (value: StringLightNode, nodes: Scene) =>
    layoutOnHost(
      nodes,
      value.surfaceTargets[0]!,
      value.curve !== 'sag',
      0,
      undefined,
      { bulbSize: 2 * surfaceOffset(value, new Vector3(0, 0, 1)), cableRadius: value.cableRadius },
      undefined,
      {
        range: 'outline',
        clip: value.fixture === 'clip',
        side: value.fenceSide,
        railSeat: value.railSeat,
      },
    )
  if (!previous[id]?.visible || !next[nextId]?.visible) return
  try {
    const before = fit(n, previous)
    if (
      before.points.length !== n.points.length ||
      before.points.some((p, i) => p.some((x, j) => Math.abs(x - n.points[i]![j]!) > 0.0001))
    )
      return
    if (n.tangents && JSON.stringify(n.tangents) !== JSON.stringify(before.tangents)) return
    const after = fit(updated, next)
    if (n.points.length !== after.points.length && (n.spanSag?.length || n.skippedSpans?.length))
      return
    return {
      fenceSide: after.fenceSide,
      closed: after.closed,
      surfaceTargets: after.surfaceTargets,
      railSeat: after.railSeat,
      points: after.points,
      anchors: after.anchors.map((a) => captureLightAnchor(a, next)),
      tangents: after.tangents,
      curve: after.curve,
    }
  } catch (e) {
    // A trimmed section can disappear after shortening a host. Leave the
    // existing attachments intact until a section is available again.
    if (e instanceof RailRangeError) return
    throw e
  }
}

// Only an entire run can safely be re-elected after a deletion. A partial
// selection or two disconnected remainders keep the original break markers.
export function remainingFenceRun(n: StringLightNode, nodes: Scene, removed: ReadonlySet<string>) {
  const seat = n.railSeat,
    first = nodes[n.surfaceTargets[0] ?? '']
  if (
    n.quickMount !== 'fence' ||
    !seat?.run?.all ||
    seat.run.portion !== 1 ||
    first?.type !== 'fence'
  )
    return
  const targets = n.surfaceTargets.filter((id) => !removed.has(id))
  if (!targets.length || targets.length === n.surfaceTargets.length) return
  const left = getFenceRun(first, fenceNeighbours(nodes, first), 1e-5, (f) =>
    n.surfaceTargets.includes(f.id),
  ).parts.find((p) => p.host.id === targets[0])
  if (!left) return
  const next = { ...nodes }
  for (const id of removed) delete next[id]
  const side = n.fenceSide ?? 1
  const fit = refitRail(n, nodes, next, {
    ...n,
    surfaceTargets: targets,
    fenceSide: left.reverse ? (side === 1 ? -1 : 1) : side,
    railSeat: {
      ...seat,
      cross: left.reverse ? -seat.cross : seat.cross,
      run: { ...seat.run, shift: 0 },
    },
  })
  if (
    !fit ||
    fit.surfaceTargets.length !== targets.length ||
    !fit.surfaceTargets.every((id) => targets.includes(id))
  )
    return
  return fit
}
