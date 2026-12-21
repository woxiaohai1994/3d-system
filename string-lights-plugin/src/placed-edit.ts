import { type AnyNodeId, sceneRegistry, useScene, useLiveNodeOverrides } from '@pascal-app/core'
import { Euler, Quaternion, Line3, Matrix4, Vector3 } from 'three'
import {
  ALL_LINES,
  reviewedRow,
  updateScope,
  type InstallRow,
  type InstallScope,
} from './install-plan'
import { useLayerView } from './light-layers'
import { lineRange } from './line-form'
import { divideSpan } from './light-path'
import { bindPlanLightSupports } from './plan-light'
import { currentSupportPath } from './support-edit'
import { isStringLight, parseLightSettings, type LightSettings, type Vec3 } from './schema'
import { useLightDraft } from './store'

export type LineKey = number | string
export type Patch = Partial<LightSettings>
export function lineMatrix(row: Pick<InstallRow, 'levelId' | 'settings'>) {
  const level = sceneRegistry.nodes.get(row.levelId),
    n = row.settings
  if (!level || !n) return
  level.updateWorldMatrix(true, false)
  return level.matrixWorld
    .clone()
    .multiply(new Matrix4().makeTranslation(...n.position))
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...n.rotation)))
}
export function canReshape(n: LightSettings) {
  return (
    n.mode === 'path' &&
    n.fixture !== 'stake' &&
    n.points.length >= 2 &&
    !n.foliage &&
    !n.canopy &&
    !n.winding &&
    !n.blend &&
    !n.mountsAtPoints &&
    !n.lightZone &&
    !n.missingSupports?.length
  )
}
export function selectLine(review: LineKey) {
  useLayerView.setState({
    review,
    hoverLine: -1,
    ...(review !== -1 && review !== ALL_LINES && { lastStrand: review }),
  })
  if (review !== -1 && useLightDraft.getState().install?.editingLine)
    updateScope({ editingLine: false })
  useLightDraft.setState({ error: '', issue: '', brush: null })
}
export function checkpoint(review: LineKey, cfg = useLightDraft.getState().install!) {
  return { review, lines: cfg.lines, existing: cfg.existing, undoEdit: cfg.undoEdit }
}
export function restoreEdit(snapshot: NonNullable<InstallScope['undoEdit']>) {
  const { review, ...scope } = snapshot
  const current = useLightDraft.getState().install?.existing
  if (current && current !== scope.existing) {
    const overrides = new Map(useLiveNodeOverrides.getState().overrides)
    for (const id of Object.keys(current)) {
      const patch = scope.existing?.[id]?.changes
      if (current[id]?.changes === patch) continue
      if (patch) overrides.set(id, patch)
      else overrides.delete(id)
    }
    useLiveNodeOverrides.setState({ overrides })
  }
  updateScope(scope)
  selectLine(review)
}
export function undoLineEdit() {
  const last = useLightDraft.getState().install?.undoEdit
  if (last) restoreEdit(last)
}
function patchedRow(row: InstallRow, patch: Patch, saved: boolean) {
  const settings = parseLightSettings({ ...row.settings, ...patch })
  const next = { ...row, original: row.original ?? row.settings, settings }
  if (saved) next.changes = { ...row.changes, ...patch }
  return next
}
export function editAllLines(
  derive: (n: LightSettings) => Patch | undefined,
  before = checkpoint(ALL_LINES),
) {
  const cfg = useLightDraft.getState().install
  if (!cfg) return
  const overrides: [string, Patch][] = []
  const update = (row: InstallRow, saved: boolean) => {
    const patch = row.settings && derive(row.settings)
    if (!patch) return row
    const next = patchedRow(row, patch, saved)
    if (saved) overrides.push([row.key, next.changes!])
    return next
  }
  // Validate the entire gesture before publishing any previews or changing the draft.
  const lines = before.lines?.map((row) => update(row, false))
  const existing =
    before.existing &&
    Object.fromEntries(Object.entries(before.existing).map(([id, row]) => [id, update(row, true)]))
  if (overrides.length) useLiveNodeOverrides.getState().setMany(overrides)
  updateScope({ lines, existing, undoEdit: before })
}
export function editLine(key: LineKey, patch: Patch, before = checkpoint(key)) {
  const cfg = useLightDraft.getState().install
  const row = reviewedRow(cfg, key)
  if (!cfg || !row?.settings) return
  const next = patchedRow(row, patch, typeof key === 'string')
  if (typeof key === 'string') {
    useLiveNodeOverrides.getState().set(key, next.changes!)
    updateScope({ existing: { ...cfg.existing, [key]: next }, undoEdit: before })
  } else updateScope({ lines: cfg.lines!.map((r, i) => (i === key ? next : r)), undoEdit: before })
}

// Convert the visible trimmed ends to real supports before changing the path.
// The next shape then spans exactly the edited endpoints, even beyond the scan.
export function visibleSupports(n: LightSettings) {
  if (!n.lineForm || n.points.length !== 2 || n.closed) return n.points
  const { from, to } = lineRange(n, n.lineForm)
  if (from === 0 && to === 1) return n.points
  return [from, to].map((t) =>
    new Vector3(...n.points[0]!).lerp(new Vector3(...n.points[1]!), t).toArray(),
  )
}

export function manualPath(n: LightSettings, points: Vec3[], anchors = n.anchors): Patch {
  return {
    points,
    anchors,
    lineStations: undefined,
    lineForm: n.lineForm && { ...n.lineForm, from: 0, to: 1 },
    quickMount: undefined,
    frameRange: undefined,
    frameSeat: undefined,
    railSeat: undefined,
    boundary: undefined,
    modelPart: undefined,
  }
}
export function bindPath(
  row: Pick<InstallRow, 'levelId' | 'settings'>,
  patch: Patch,
  matrix: Matrix4,
) {
  const level = sceneRegistry.nodes.get(row.levelId)!
  const points = patch.points!
  const anchors = (patch.anchors ?? row.settings!.anchors).map((a) => {
    const host = sceneRegistry.nodes.get(a.nodeId)
    if (!host) return a
    const world = new Vector3(...points[a.index]!).applyMatrix4(matrix)
    return {
      ...a,
      attachment: undefined,
      localPosition: host.worldToLocal(world.clone()).toArray(),
      referencePosition: level.worldToLocal(world).toArray(),
    }
  })
  return { ...patch, anchors }
}

export function translateLine(n: LightSettings, delta: Vector3): Patch {
  return {
    ...manualPath(
      n,
      n.points.map((p) => new Vector3(...p).add(delta).toArray()),
    ),
    lineForm: n.lineForm,
    lineStations: n.lineStations,
  }
}
export function splitLine(n: LightSettings, point: Vector3): Patch {
  const points = visibleSupports(n)
  let best = Infinity,
    span = 0,
    fraction = 0
  for (let i = 0; i < points.length - (n.closed ? 0 : 1); i++) {
    const segment = new Line3(
      new Vector3(...points[i]!),
      new Vector3(...points[(i + 1) % points.length]!),
    )
    if (segment.distance() < 0.01) continue
    const t = segment.closestPointToPointParameter(point, true)
    const dist = segment.at(t, new Vector3()).distanceToSquared(point)
    if (dist < best) {
      best = dist
      span = i
      fraction = t
    }
  }
  if (!(fraction > 0.001 && fraction < 0.999)) throw Error('请在两个挂点之间添加。')
  const split = divideSpan({ ...n, points }, span, fraction)
  if (n.lineForm && n.lineForm.kind !== 'straight') split.points[span + 1] = point.toArray()
  const a = n.anchors.find((a) => a.index === span),
    b = n.anchors.find((a) => a.index === (span + 1) % points.length)
  if (a && a.nodeId === b?.nodeId)
    split.anchors.push({ ...a, index: span + 1, attachment: undefined })
  split.anchors.sort((a, b) => a.index - b.index)
  return { ...split, ...manualPath(n, split.points, split.anchors) }
}

export function lineHeight(n: LightSettings) {
  const first = new Vector3(...n.points[0]!).applyEuler(new Euler(...n.rotation))
  return first.y + n.position[1]
}
export function liftLine(n: LightSettings, dy: number, levelId?: string | null): Patch {
  const rotation = new Euler(...n.rotation)
  const offset = new Vector3(0, dy, 0).applyQuaternion(
    new Quaternion().setFromEuler(rotation).invert(),
  )
  const current = isStringLight(n) ? currentSupportPath(n) : n
  const patch = translateLine(current, offset)
  if (!current.anchors.length) return patch
  if (isStringLight(current)) {
    const nodes = useScene.getState().nodes
    const bound = bindPlanLightSupports(
      { ...current, ...patch },
      (id) => nodes[id as AnyNodeId],
      nodes,
    )
    return { ...patch, anchors: bound.anchors }
  }
  if (!levelId) throw Error('请先选择楼层。')
  const row = { levelId, settings: n }
  const m = lineMatrix(row)
  if (!m) throw Error('请等待楼层加载。')
  return bindPath(row, patch, m)
}
