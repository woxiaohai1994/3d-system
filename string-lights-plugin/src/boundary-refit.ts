import type { AnyNode, AttachmentLifecycle } from '@pascal-app/core'
import { captureLightAnchor, resolveLightAnchor } from './attachment'
import { type Boundary, roofOutline, wallTop } from './boundary-layout'
import { refitRail } from './fence-refit'
import { refitFrame } from './frame-guide'
import { previousRoofProjection, roofIslands, roofRuns } from './roof-perimeter'
import { isStringLight, type StringLightNode, type Vec3 } from './schema'

type Scene = Readonly<Record<string, AnyNode>>
type Path = ReturnType<typeof wallTop>
type Outline = {
  path: ReturnType<typeof wallTop>
  stations: number[]
  keys?: string[]
  labels?: string[]
}
type CornerEdit = NonNullable<Boundary['detached']>[number]
const cornerKey = (e: CornerEdit) => e.nodeId + e.corner
const near = (a: number, b: number) => Math.abs(a - b) < 1e-5

// The facade picker uses world directions. A saved path belongs to a physical
// edge even if a parent rotated by a quarter turn since installation.
function savedRoofOutline(
  node: StringLightNode,
  previous: Scene,
  id: string,
  config: Boundary,
  projection?: ReturnType<typeof roofRuns>,
) {
  const seg = previous[id],
    parent = seg?.parentId && previous[seg.parentId]
  if (seg?.type !== 'roof-segment' || !seg.visible || !parent || parent.type !== 'roof') return
  const oldRuns = projection ?? roofRuns(previous, id, roofIslands(previous, id, config.sections))
  for (let i = 0; i < oldRuns.length; i++) {
    const edge = (config.edge + i) % oldRuns.length
    if (oldRuns[edge]?.host.s.id !== id) continue
    const match = roofOutline(previous, id, { ...config, edge }, oldRuns)
    if (sameSupports(node, match.path)) return match
  }
}

export function editableWallBoundary(node: StringLightNode, nodes: Scene) {
  if (
    node.quickMount !== 'wall' ||
    !node.boundary ||
    node.curve !== 'straight' ||
    node.blend ||
    node.canopy ||
    node.missingSupports?.length ||
    node.spanKinds?.length ||
    node.spanSag.length ||
    node.tangents?.some(Boolean) ||
    node.rotation.some(Boolean) ||
    node.position.some(Boolean)
  )
    return
  const id = node.anchors[0]?.nodeId
  const outline = id && wallPath(nodes, id, node.boundary)
  if (outline && sameSupports(node, outline.path)) return outline.path.boundary
}

function eaveSource(node: StringLightNode) {
  const id = node.anchors[0]?.nodeId
  if (
    !id ||
    node.quickMount !== 'eave' ||
    !node.boundary ||
    node.curve !== 'straight' ||
    node.blend ||
    node.missingSupports?.length ||
    node.tangents?.some(Boolean) ||
    node.spanKinds?.length ||
    node.spanSag.length ||
    node.position.some(Boolean) ||
    node.rotation.some(Boolean)
  )
    return
  return { id, config: node.boundary }
}

export function editableEaveBoundary(node: StringLightNode, nodes: Scene) {
  const source = eaveSource(node)
  if (source) return savedRoofOutline(node, nodes, source.id, source.config)?.path.boundary
}

export function splitEavePreview(node: StringLightNode, nodes: Scene) {
  const source = eaveSource(node)
  if (!source || !node.closed || node.surfaceTargets.length < 2) return
  const projection = previousRoofProjection(nodes, node.surfaceTargets)
  if (!projection) return
  const match = roofPaths(node, nodes, nodes, source.id, source.config, projection)
  if (!match || match.after.path.surfaceTargets.length >= node.surfaceTargets.length) return
  const patch = fitOutline(node, nodes, match.before, match.after)
  if (patch) return { ...node, ...patch }
}

// Refits share the transaction's before/after graph. Decide ownership before
// moving either loop, so update order cannot give the first fixture both roofs.
function joinedSections(
  node: StringLightNode,
  previous: Scene,
  next: Scene,
  id: string,
  islands: ReturnType<typeof roofIslands>,
) {
  if (!node.boundary) return
  const group = islands.find((part) => part.ids.includes(id))
  if (!group) return
  const own = (node.boundary.sections ?? node.surfaceTargets).filter((k) => group.ids.includes(k))
  if (group.ids.every((k) => own.includes(k))) return
  if (node.boundary.sections) return own
  if (!eaveSource(node)) return
  const level = node.parentId && previous[node.parentId]
  if (!level || level.type !== 'level') return
  let prior: string[] | undefined
  for (const key of level.children) {
    const other: unknown = previous[key]
    if (!next[key] || !isStringLight(other) || other.id === node.id || !eaveSource(other)) continue
    if (
      !other.surfaceTargets.some((k) => group.ids.includes(k)) ||
      other.surfaceTargets.some((k) => own.includes(k))
    )
      continue
    // Two sides of a single outline already know about one another. Only
    // preserve independent paths if their original supports were separate.
    prior ??= roofIslands(previous, id).find((part) => part.ids.includes(id))?.ids ?? []
    if (other.surfaceTargets.some((k) => prior!.includes(k))) continue
    if (editableEaveBoundary(other, previous)) return own
  }
}

function roofPaths(
  node: StringLightNode,
  previous: Scene,
  next: Scene,
  id: string,
  config: Boundary,
  projection?: ReturnType<typeof roofRuns>,
) {
  const parent = previous[id]?.parentId
  if (!parent || next[parent]?.type !== 'roof') return
  const before = savedRoofOutline(node, previous, id, config, projection)
  if (!before) return
  const remaining = node.surfaceTargets.find((k) => next[k]?.visible)
  if (!remaining) return
  const islands = roofIslands(next, remaining)
  const sections = joinedSections(node, previous, next, remaining, islands)
  const scope = { ...config }
  if (sections?.length) scope.sections = sections
  else delete scope.sections
  const runs = roofRuns(
    next,
    remaining,
    sections ? roofIslands(next, remaining, sections) : islands,
  )
  const first = config.detached?.find((e) => e.first)
  const original = first && runs.findIndex((run) => run.key === cornerKey(first))
  const start =
    original !== undefined && original >= 0
      ? original
      : runs.findIndex((run) => run.key === before.keys[0])
  if (start < 0 && !node.closed) return
  const after = roofOutline(next, remaining, { ...scope, edge: Math.max(0, start) }, runs)
  return { before, after }
}

// Local height offsets survive changes to the segment elevation. Dormant
// corners do not participate in ownership, placement or collision queries.
function recoverCorners(
  node: StringLightNode,
  next: Scene,
  before: Outline,
  after: Outline,
  lifts: number[],
) {
  const restored = new Map<number, CornerEdit>()
  if (!node.closed || !before.labels || !after.labels) return restored
  const parent = next[after.path.surfaceTargets[0]!]!.parentId
  const dormant = new Map<string, CornerEdit>()
  for (const e of node.boundary?.detached ?? []) {
    if (next[e.nodeId]?.parentId === parent) dormant.set(cornerKey(e), e)
  }
  const hasFirst = [...dormant.values()].some((e) => e.first)
  const active = new Set(after.labels)
  const split = node.surfaceTargets.some(
    (id) => next[id]?.parentId === parent && !after.path.surfaceTargets.includes(id),
  )
  for (const [i, key] of before.labels.entries()) {
    const nodeId = node.anchors[i]!.nodeId
    if (!split || active.has(key) || next[nodeId]?.parentId !== parent) continue
    dormant.set(key, {
      nodeId,
      corner: key.slice(nodeId.length),
      lift: lifts[i]!,
      skip: !!node.skippedSpans?.includes(i),
      first: i === 0 && !hasFirst,
    })
  }
  for (const [i, key] of after.labels.entries()) {
    const edit = dormant.get(key)
    if (!edit) continue
    restored.set(i, edit)
    dormant.delete(key)
  }
  if (dormant.size) after.path.boundary.detached = [...dormant.values()]
  else delete after.path.boundary.detached
  return restored
}

function wallPath(nodes: Scene, id: string, config: Boundary): Outline | undefined {
  const wall = nodes[id]
  if (wall?.type !== 'wall' || !wall.parentId) return
  const path = wallTop(nodes, wall, { ...config, edge: 0 })
  return { path, stations: path.points.map((_, index) => index) }
}

function sameSupports(node: StringLightNode, path: Path) {
  return (
    node.closed === path.closed &&
    path.anchors.length === node.anchors.length &&
    path.anchors.every((p, i) => {
      const a = node.anchors[i]!
      return (
        a.index === i &&
        a.nodeId === p.nodeId &&
        near(a.localPosition[0], p.localPosition[0]) &&
        near(a.localPosition[2], p.localPosition[2]) &&
        node.points[i]!.every((v, k) => near(v, a.referencePosition[k]!))
      )
    })
  )
}

// An integer is a corner, a fraction is a pitch break within that facade.
// Match existing peaks by face, interpolate a new one between its neighbours.
function liftAt(stations: number[], lifts: number[], at: number) {
  const match = stations.findIndex(
    (v) => Math.floor(v) === Math.floor(at) && Number.isInteger(v) === Number.isInteger(at),
  )
  if (match >= 0) return lifts[match]!
  const a = lifts[stations.indexOf(Math.floor(at))]!
  const b = lifts[stations.indexOf(Math.ceil(at))] ?? lifts[0]!
  return a + (b - a) * (at - Math.floor(at))
}

function oldStation(before: Outline, after: Outline, at: number) {
  if (!before.keys || !after.keys) return at
  if (!after.path.closed && at === 1) return 1
  const key = after.keys[Math.floor(at)]!
  const old = before.keys.indexOf(key)
  if (old >= 0) return old + (at - Math.floor(at))
  return undefined
}

function remapSkips(skips: number[], before: Outline, after: Outline) {
  const count = after.stations.length - (after.path.closed ? 0 : 1)
  return after.stations.slice(0, count).flatMap((at, i) => {
    const start = oldStation(before, after, at)
    if (start === undefined) return []
    const end = start + (after.stations[i + 1] ?? after.keys?.length ?? count) - at
    return skips.some((j) => {
      const a = before.stations[j],
        b = before.stations[j + 1] ?? before.keys?.length ?? count
      return a !== undefined && a < end - 1e-7 && b > start + 1e-7
    })
      ? [i]
      : []
  })
}

// Old scenes only retained rectangular coordinates. Recover the original
// trim before the first shape edit, while that geometry is still available.
function upgradeFrameAnchors(node: StringLightNode, previous: Scene, changed: ReadonlySet<string>) {
  let updated = false
  const anchors = node.anchors.map((anchor) => {
    if (!changed.has(anchor.nodeId) || anchor.attachment?.parameters.frameT !== undefined)
      return anchor
    const host = previous[anchor.nodeId]
    if (host?.type !== 'door' && host?.type !== 'window') return anchor
    const { point } = resolveLightAnchor(anchor, previous)
    const { attachment } = captureLightAnchor({ ...anchor, localPosition: point }, previous)
    if (attachment?.parameters.frameT === undefined) return anchor
    updated = true
    return { ...anchor, attachment }
  })
  if (updated) return { anchors }
}

export const refitBoundary: NonNullable<AttachmentLifecycle<StringLightNode>['refit']> = (
  node,
  previous,
  next,
  changed,
) => {
  if (node.quickMount === 'fence' && node.railSeat) {
    if (node.surfaceTargets.some(id=>changed.has(id))) return refitRail(node, previous, next)
    return
  }
  if (node.quickMount === 'door' || node.quickMount === 'window') {
    const outline = refitFrame(node, previous, next, changed)
    if (outline) return outline
  }
  if (!node.boundary) return upgradeFrameAnchors(node, previous, changed)
  const config = node.boundary
  if (
    node.mode !== 'path' ||
    node.blend ||
    node.canopy ||
    node.anchors.length !== node.points.length ||
    node.missingSupports?.length ||
    node.position.some(Boolean) ||
    node.rotation.some(Boolean)
  )
    return
  const id = node.anchors[0]!.nodeId
  if (!node.surfaceTargets.some((key) => changed.has(key))) {
    const roof = previous[id]?.parentId
    if (
      node.quickMount !== 'eave' ||
      !roof ||
      ![...changed].some((key) => (next[key] ?? previous[key])?.parentId === roof)
    )
      return
  }
  let before: Outline | undefined, after: Outline | undefined
  if (node.quickMount === 'eave') {
    const match = roofPaths(node, previous, next, id, config)
    if (!match) return
    before = match.before
    after = match.after
  } else if (node.quickMount === 'wall') {
    before = wallPath(previous, id, config)
    after = wallPath(next, id, config)
    // A partition or newly opened room must never reroute onto a different set of walls.
    if (
      !before ||
      !after ||
      before.path.anchors.length !== after.path.anchors.length ||
      after.path.anchors.some((p, i) => p.nodeId !== before!.path.anchors[i]!.nodeId)
    )
      return
  }
  if (!before || !after || !sameSupports(node, before.path)) return
  return fitOutline(node, next, before, after)
}

function fitOutline(node: StringLightNode, next: Scene, before: Outline, after: Outline) {
  const { path, stations } = after
  const resized = node.points.length !== stations.length
  if (resized && (node.tangents?.some(Boolean) || node.spanKinds?.length || node.spanSag.length))
    return
  const lifts = before.path.anchors.map(
    (p, i) => node.anchors[i]!.localPosition[1] - p.localPosition[1],
  )
  const restored = recoverCorners(node, next, before, after, lifts)
  const anchors = path.anchors.map((p, i) => {
    const old = oldStation(before, after, stations[i]!)
    const dy =
      restored.get(i)?.lift ??
      (old === undefined
        ? lifts.every((h) => near(h, lifts[0]!))
          ? lifts[0]!
          : 0
        : liftAt(before.stations, lifts, old))
    const shift = ([x, y, z]: Vec3): Vec3 => [x, y + dy, z]
    return captureLightAnchor(
      {
        ...p,
        localPosition: shift(p.localPosition),
        referencePosition: shift(p.referencePosition),
      },
      next,
    )
  })
  const skipped = new Set(remapSkips(node.skippedSpans ?? [], before, after))
  for (const [i, e] of restored) {
    if (e.skip) skipped.add(i)
    else skipped.delete(i)
  }
  return {
    anchors,
    points: anchors.map((a) => a.referencePosition),
    boundary: path.boundary,
    surfaceTargets: path.surfaceTargets,
    ...((resized || !!after.keys) && (node.skippedSpans || skipped.size)
      ? { skippedSpans: [...skipped].sort((a, b) => a - b) }
      : {}),
  }
}
