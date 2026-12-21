import { type AnyNode, type AnyNodeId, resolveLevelId, useScene } from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { Vector3 } from 'three'
import { surfaceOffset } from './bulb-shape'
import { buildCable } from './layout'
import { frameRange, openingExteriorSide } from './frame-guide'
import { buildingFor } from './groups'
import { isFoliage } from './foliage'
import { readLightZones, zoneLayout, zoneAccepts } from './light-zones'
import { installedLights } from './installed'
import { prepareHost } from './quick-install'
import { mountKind } from './quick-layout'
import { clearPathSettings, draftPath } from './drafting'
import { faceLine, type FaceOutline } from './face-outline'
import { type ModelPart, partPath, anchoredPath } from './model-parts'
import { parseLightSettings, type LightSettings } from './schema'
import { followsFace, useLightDraft } from './store'

export type InstallScope = {
  selected: string[]
  scope: 'selected' | 'single' | 'facade' | 'level' | 'building' | 'parts'
  excluded: string[]
  lines?: InstallRow[]
  existing?: Record<string, InstallRow>
  undoEdit?: Pick<InstallScope, 'lines' | 'existing' | 'undoEdit'> & { review: number | string }
  focus: boolean
  previousView?: ReturnType<typeof import('@pascal-app/editor').useEditor.getState>['viewMode']
  parts?: ModelPart[]
  part?: string
  flip?: boolean
  manual?: 'line' | 'rectangle' | 'segment'
  face?: FaceOutline
  rows?: import('./repeated-surface').SurfaceRow[]
  localOnly?: boolean
  editingLine?: boolean
  includeExisting?: boolean
}
type Draft = ReturnType<typeof useLightDraft.getState>

// Drafts use array indices and saved strands use their node IDs.
export const ALL_LINES = -2
export function placedRows(cfg: InstallScope) {
  return [
    ...Object.values(cfg.existing ?? {}).map((row) => ({ row, key: row.key })),
    ...(cfg.lines ?? []).map((row, key) => ({ row, key })),
  ]
}
export function isReviewing(cfg: InstallScope | undefined, key: number | string) {
  return key === ALL_LINES ? !!cfg && placedRows(cfg).length > 1 : !!reviewedRow(cfg, key)
}
export function reviewedRow(cfg: InstallScope | undefined, key: number | string) {
  return typeof key === 'string' ? cfg?.existing?.[key] : cfg?.lines?.[key]
}
export function changedRows(cfg?: InstallScope) {
  return Object.values(cfg?.existing ?? {}).filter(
    (r): r is InstallRow & { changes: Partial<LightSettings> } => !!r.changes,
  )
}

export function frameLine(d: Draft) {
  return (
    !d.nodeId &&
    d.install?.scope === 'single' &&
    !!d.automatic &&
    !!d.settings.frameRange &&
    d.settings.fixture !== 'curtain' &&
    d.settings.fixture !== 'icicle'
  )
}

export function sameLine(a: LightSettings['points'], b: LightSettings['points']) {
  const same = (p: number[], q: number[]) => p.every((v, i) => Math.abs(v - q[i]!) < 0.0001)
  return (
    a.length === b.length &&
    (a.every((p, i) => same(p, b[i]!)) || a.every((p, i) => same(p, b[a.length - 1 - i]!)))
  )
}

export function samePath(first: LightSettings, second: LightSettings) {
  if (!sameLine(first.points, second.points)) return false
  if (!first.lineForm && !second.lineForm) return true
  return sameLine(buildCable(first), buildCable(second))
}

export function placedLineIndex(d: Draft) {
  const path = draftPath(d)
  return (
    d.install?.lines?.findIndex(
      (row) =>
        samePath(row.settings!, path) ||
        (frameLine(d) && row.original && samePath(row.original, path)),
    ) ?? -1
  )
}

export function alreadyPlaced(d: Draft) {
  return placedLineIndex(d) >= 0
}

// A moving preview is never a pending click, even when the pointer travels
// across another face on its way to the Finish button.
export function finishPlacedOnly(d: Draft, review: number | string = -1) {
  if (isReviewing(d.install, review) && !d.install?.manual) return true
  return (
    (followsFace(d) && !d.install?.editingLine) ||
    (changedRows(d.install).length > 0 && !d.points.length) ||
    (!!d.install?.lines?.length &&
      (d.points.length < 2 || (d.install.scope === 'single' && alreadyPlaced(d))))
  )
}

type Nodes = ReturnType<typeof useScene.getState>['nodes']
type Opening = Extract<AnyNode, { type: 'window' | 'door' }>
export const opening = (n?: AnyNode): n is Opening => n?.type === 'window' || n?.type === 'door'
export function hasOutside(host: Opening, nodes: Nodes) {
  const wall = host.parentId ? nodes[host.parentId as AnyNodeId] : null
  return wall?.type === 'wall' && (wall.frontSide === 'exterior' || wall.backSide === 'exterior')
}
export function faceOf(host: Opening, nodes: Nodes, s: LightSettings) {
  return (s.anchors[0]?.localPosition[2] ?? 0) * openingExteriorSide(nodes, host) < 0 ? -1 : 1
}
function facadeNormal(host: Opening, nodes: Nodes) {
  return new Vector3(...nodeLevelFrame(host.id, nodes).axes[2]).multiplyScalar(
    openingExteriorSide(nodes, host),
  )
}
export function windowTargets(host: Opening, scope: InstallScope['scope'], nodes: Nodes) {
  const building = buildingFor(nodes, host.id)
  const normal = facadeNormal(host, nodes)
  return [
    host.id,
    ...Object.values(nodes)
      .filter((n) => {
        if (
          !opening(n) ||
          n.type !== host.type ||
          n.id === host.id ||
          !n.visible ||
          !hasOutside(n, nodes)
        )
          return false
        if (!building || buildingFor(nodes, n.id) !== building) return false
        if (scope === 'level') return resolveLevelId(host, nodes) === resolveLevelId(n, nodes)
        if (scope === 'facade') return normal.dot(facadeNormal(n, nodes)) > 0.985
        return scope === 'building'
      })
      .map((n) => n.id),
  ]
}

export type InstallRow = {
  id: string
  key: string
  label: string
  levelId: string
  settings?: LightSettings
  original?: LightSettings
  changes?: Partial<LightSettings>
  part?: ModelPart
  reason?: string
}
function otherLayout(id: string, level: `level_${string}`, d: Draft, nodes: Nodes) {
  const s = d.settings,
    host = nodes[id as AnyNodeId],
    source = nodes[d.automatic as AnyNodeId]
  if (!host || !source) throw Error('找不到物品')
  if (s.lightZone) {
    const zones = readLightZones(host)
    const zone = zones.find((z) => z.id === s.lightZone!.id && z.rule === s.lightZone!.rule)
    if (!zone || !zoneAccepts(zone, s.fixture)) throw Error('没有相同部位')
    return parseLightSettings({ ...clearPathSettings(s), ...zoneLayout(nodes, id, zone) })
  }
  const kind = mountKind(host)
  if (opening(source) && opening(host) && source.type === host.type) {
    const side = faceOf(source, nodes, s) * openingExteriorSide(nodes, host)
    return prepareHost(
      id,
      frameRange(s),
      undefined,
      undefined,
      undefined,
      side,
      level,
      undefined,
      undefined,
      s.frameSeat,
    ).settings
  }
  if (isFoliage(kind) && s.foliage) {
    const cover = { ...s.foliage, cells: undefined }
    return prepareHost(id, 'outline', undefined, cover, undefined, undefined, level).settings
  }
  if (!kind || kind !== s.quickMount || kind === 'path' || kind === 'rim') throw Error('装法不同')
  return prepareHost(
    id,
    'outline',
    undefined,
    undefined,
    undefined,
    s.fenceSide,
    level,
    undefined,
    s.railSeat,
  ).settings
}
export function planInstallation(d: Draft, nodes: Nodes): InstallRow[] {
  const cfg = d.install,
    primary = d.automatic
  if (!cfg || !primary || !d.points.length) return []
  const host = nodes[primary as AnyNodeId]
  if (!host) return []
  const part = cfg.parts?.find((p) => p.key === cfg.part)
  const parts =
    part && cfg.scope === 'parts'
      ? [part, ...cfg.parts!.filter((p) => p !== part && p.kind === part.kind)]
      : [part]
  const ids =
    cfg.scope === 'selected'
      ? cfg.selected
      : cfg.scope !== 'single' && opening(host)
        ? windowTargets(host, cfg.scope, nodes)
        : [primary]
  const index = installedLights(nodes)
  const collection = cfg.scope !== 'single'
  const rows: InstallRow[] = []
  for (const id of ids)
    for (const piece of parts) {
      const node = nodes[id as AnyNodeId]
      const levelId = node ? resolveLevelId(node, nodes) : ''
      const key = piece?.key ?? id
      const row: InstallRow = {
        id,
        key,
        levelId,
        part: piece,
        label:
          piece?.label ||
          node?.name ||
          (opening(node) ? (node.type === 'window' ? '窗' : '门') : '物品'),
      }
      rows.push(row)
      if (!node || !nodes[levelId as AnyNodeId] || node.visible === false) {
        row.reason = '不可用'
        continue
      }
      if (cfg.excluded.includes(key)) {
        row.reason = '已排除'
        continue
      }
      try {
        const s = piece
          ? partPath(id, levelId, piece, !!cfg.flip, d.settings)
          : id === primary
            ? draftPath(d)
            : otherLayout(id, levelId as `level_${string}`, d, nodes)
        if (
          collection &&
          !cfg.includeExisting &&
          index.byHost.get(id)?.some((light) => {
            if (light.modelPart?.key !== piece?.key || light.lightZone?.id !== s.lightZone?.id)
              return false
            if (opening(node)) return faceOf(node, nodes, s) === faceOf(node, nodes, light)
            return light.quickMount === s.quickMount
          })
        ) {
          row.reason = '已有灯串'
          continue
        }
        row.settings = s
      } catch (e) {
        row.reason = e instanceof Error ? e.message : '无法安装'
      }
    }
  return rows
}
// Keep the exact sampled positions shared by the viewport, scope list and commit.
const plans = new WeakMap<
  InstallScope,
  {
    nodes: Nodes
    settings: LightSettings
    points: Draft['points']
    anchors: Draft['anchors']
    rows: InstallRow[]
  }
>()
const empty: InstallRow[] = []
export function installationRows(d: Draft, nodes: Nodes) {
  if (!d.install || !d.automatic) return empty
  const previous = plans.get(d.install)
  if (
    previous?.nodes === nodes &&
    previous.settings === d.settings &&
    previous.points === d.points &&
    previous.anchors === d.anchors
  )
    return previous.rows
  const rows = planInstallation(d, nodes)
  plans.set(d.install, { nodes, settings: d.settings, points: d.points, anchors: d.anchors, rows })
  return rows
}
export function toggleTarget(row: InstallRow) {
  const cfg = useLightDraft.getState().install
  if (!cfg || (row.reason && row.reason !== '已排除')) return
  updateScope({
    excluded: cfg.excluded.includes(row.key)
      ? cfg.excluded.filter((k) => k !== row.key)
      : [...cfg.excluded, row.key],
  })
}
export function updateScope(patch: Partial<InstallScope>) {
  useLightDraft.setState((d) =>
    d.install ? { install: { ...d.install, ...patch }, error: '' } : {},
  )
}
export function chooseFace(face: FaceOutline, closed = false) {
  const draft = useLightDraft.getState()
  const cfg = draft.install
  if (!cfg) return
  const id = cfg.selected[0]!
  const level = resolveLevelId(
    useScene.getState().nodes[id as AnyNodeId]!,
    useScene.getState().nodes,
  )
  const { corners } = face
  const line = closed ? corners : faceLine(face)
  const normal = new Vector3(...face.normal)
  // Leave the actual lamp envelope outside the picked face. On a low
  // eave the socket sits over the edge and the bulb hangs vertically.
  const eave =
    !closed &&
    normal.y > 0.1 &&
    normal.y < 0.997 &&
    Math.abs(line[0]![1] - line[1]![1]) < 0.005 &&
    corners.every((p) => p[1] >= line[0]![1] - 0.005)
  const direction = eave ? normal.clone().setY(0).normalize() : normal
  const clearance = surfaceOffset(draft.settings, direction)
  const world = line.map((p) => new Vector3(...p).addScaledVector(direction, clearance))
  const settings = parseLightSettings({
    ...clearPathSettings(draft.settings),
    mode: 'path',
    curve: 'straight',
    closed,
    cableVisible: true,
    surfaceSnap: true,
    lineStations: closed ? undefined : face.stations,
    ...anchoredPath(id, level, world, normal),
  })
  useLightDraft.setState({
    settings,
    install: {
      ...cfg,
      face,
      editingLine: closed ? false : cfg.editingLine,
      scope: 'single',
      excluded: [],
      manual: undefined,
      part: undefined,
    },
    contour: undefined,
    contourUndo: undefined,
    automatic: id,
    direct: 'host',
    quick: 'auto',
    points: settings.points,
    anchors: settings.anchors,
    feedback: null,
    issue: '',
    error: '',
  })
}

export function choosePart(part?: ModelPart, flip = false, manual?: InstallScope['manual']) {
  const d = useLightDraft.getState(),
    cfg = d.install
  if (!cfg) return
  const id = cfg.selected[0]!,
    nodes = useScene.getState().nodes
  const level = resolveLevelId(nodes[id as AnyNodeId]!, nodes)
  const settings = part
    ? partPath(id, level, part, flip, d.settings)
    : parseLightSettings({
        ...clearPathSettings(d.settings),
        mode: 'path',
        curve: 'straight',
        surfaceSnap: true,
        surfaceTargets: [id],
      })
  useLightDraft.setState({
    settings,
    contour: undefined,
    contourUndo: undefined,
    install: {
      ...cfg,
      scope: 'single',
      excluded: [],
      part: part?.key,
      editingLine: false,
      face: manual && manual !== 'segment' ? cfg.face : undefined,
      flip,
      manual: part ? undefined : manual,
    },
    automatic: manual ? null : id,
    points: part ? settings.points : [],
    anchors: part ? settings.anchors : [],
    direct: manual ? 'line' : 'host',
    quick: manual ? 'straight' : 'auto',
    issue: '',
    error: '',
    feedback: null,
  })
}
