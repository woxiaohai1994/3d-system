import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import type { DecorationGuide } from '@pascal-app/core/schema'
import { useViewer } from '@pascal-app/viewer'
import { Vector3 } from 'three'
import {
  type Boundary,
  carryWallEdits,
  defaultBoundary,
  previewEave,
  stakeBoundary,
  stakePaths,
  wallTop,
} from './boundary-layout'
import { clearPathSettings } from './drafting'
import { changeElevation } from './elevation'
import { buildCable, makeLayout } from './layout'
import { wallClearanceSteps } from './wall-gaps'
import { type Cover, coverDefaults, isFoliage, foliageSteps } from './foliage'
import { completeSteps } from './spread'
import { type FrameRange, frameRange } from './frame-guide'
import { fitVisibleInstallation, frameInstallation } from './install-view'
import { zoneAccepts } from './light-zones'
import { itemRim } from './item-rim'
import { pavilionEdge } from './pavilion'
import { surfaceOffset } from './placement-check'
import { layoutOnHost, mountKind } from './quick-layout'
import { type LightSettings, parseLightSettings, StringLightNode, type Vec3 } from './schema'
import { useLightDraft } from './store'

export const mountLabels = {
  column: '绕柱',
  gazebo: '沿凉亭横梁',
  door: '沿门框',
  window: '沿窗框',
  fence: '沿栅栏',
  rim: '沿物品外沿',
  bush: '灌木点灯',
  tree: '枝叶点灯',
  wreath: '花环点灯',
  vine: '藤条点灯',
  wall: '沿墙顶',
  eave: '沿屋檐',
  path: '沿路边',
}

export function adjustRim(id: string, patch: Partial<NonNullable<Boundary['rim']>>) {
  const { settings, automatic } = useLightDraft.getState()
  if (id !== automatic || settings.quickMount !== 'rim' || !settings.boundary) return
  const boundary = settings.boundary
  const rim = { shift: 0, inset: 0, ...boundary.rim, ...patch }
  if (rim.shift > 0.5 || rim.shift < -0.5) rim.shift -= Math.floor(rim.shift + 0.5)
  // A loop shift moves the lamps without re-reading the host mesh.
  if (settings.closed && boundary.rim && rim.inset === boundary.rim.inset) {
    useLightDraft.setState({ settings: { ...settings, boundary: { ...boundary, rim } }, error: '' })
    return
  }
  previewHost(id, 'outline', undefined, undefined, { ...boundary, rim })
}

export function columnPatch(
  value: LightSettings,
  patch: Partial<NonNullable<LightSettings['winding']>>,
) {
  const id = value.surfaceTargets[0]
  if (!value.winding || !id) throw new Error('请选择一根立柱。')
  const margin = surfaceOffset(value, new Vector3(0, 0, 1))
  const { points, anchors, winding } = layoutOnHost(
    useScene.getState().nodes,
    id,
    true,
    0,
    undefined,
    { bulbSize: 2 * margin, cableRadius: value.cableRadius },
    { ...value.winding, ...patch },
  )
  return { points, anchors, winding }
}

export function previewHost(...args: Parameters<typeof prepareHost>) {
  prepareHost(...args).apply()
}

export function adjustFrameSeat(id: string, seat: NonNullable<LightSettings['frameSeat']>) {
  const { automatic, settings } = useLightDraft.getState()
  if (automatic !== id || !settings.frameSeat) return
  prepareHost(
    id,
    frameRange(settings),
    undefined,
    undefined,
    undefined,
    settings.anchors[0]?.localPosition[2],
    undefined,
    undefined,
    undefined,
    seat,
  ).apply()
}

export function adjustRailSeat(id: string, seat: NonNullable<LightSettings['railSeat']>) {
  const current = useLightDraft.getState()
  if (current.automatic !== id || current.settings.quickMount !== 'fence') return
  previewHost(
    id,
    'outline',
    undefined,
    undefined,
    undefined,
    current.settings.fenceSide,
    undefined,
    undefined,
    seat,
  )
}

export function initialBoundary(kind: keyof typeof mountLabels, margin: number): Boundary {
  return {
    ...defaultBoundary,
    ...(kind === 'gazebo' ? { spans: 2, range: 'edge' as const } : {}),
    ...(kind === 'eave' || kind === 'wall' || kind === 'rim' ? { taut: true } : {}),
    distance:
      kind === 'eave' || kind === 'wall'
        ? 0
        : kind === 'path'
          ? 0.12
          : Math.max(0.055, margin + 0.02),
  }
}

// Preparing the highlighted path must not move the camera or change the draft.
export function prepareHost(...args: Parameters<typeof hostSteps>) {
  return completeSteps(hostSteps(...args))
}

// A mature plant can require thousands of leaf and clearance probes. Yield
// between samples, retaining the same seed, spacing and collision rules.
export function previewPlant(id: string) {
  const { install } = useLightDraft.getState()
  if (!install) return
  const steps = hostSteps(id)
  useLightDraft.setState({ automatic: id, sampling: true })
  const work = () => {
    const current = useLightDraft.getState()
    if (current.install?.selected !== install.selected || !current.sampling) return
    try {
      const deadline = performance.now() + 4
      do {
        const result = steps.next()
        if (result.done) {
          result.value.apply()
          useLightDraft.setState({ sampling: false })
          return
        }
      } while (performance.now() < deadline)
      requestAnimationFrame(work)
    } catch (e) {
      useLightDraft.setState({ sampling: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  // A first texture read cannot yield mid-sample. Give the camera glide its own frames.
  window.setTimeout(() => requestAnimationFrame(work), 350)
}

function* hostSteps(
  id: string,
  range: FrameRange = 'outline',
  normal?: Vec3,
  cover?: Cover,
  boundary?: Boundary,
  openingSide?: number,
  level = useViewer.getState().selection.levelId,
  hit?: Vec3,
  railSeat?: LightSettings['railSeat'],
  frameSeat?: LightSettings['frameSeat'],
) {
  const nodes = useScene.getState().nodes
  const host = nodes[id as AnyNodeId]
  // A free-form imported item needs an explicit rim boundary.
  const kind = mountKind(host) ?? (host?.type === 'item' && boundary ? 'rim' : undefined)
  const draft = useLightDraft.getState(),
    product = draft.settings
  if (!host || !kind) throw new Error('这里没有可识别的轮廓，请切换到路径。')
  const model = host.type === 'item' ? sceneRegistry.nodes.get(id) : undefined
  const guide = model?.userData.decorationGuide as DecorationGuide | undefined
  if (model && guide) {
    const parent = level && sceneRegistry.nodes.get(level)
    if (!parent) throw new Error('请等待楼层加载。')
    const fixed = guide.mode === 'points'
    if (fixed && product.fixture !== 'strand') throw new Error('这组灯位适合普通灯串。')
    model.updateWorldMatrix(true, false)
    parent.updateWorldMatrix(true, false)
    const toLevel = parent.matrixWorld.clone().invert().multiply(model.matrixWorld)
    const points = guide.points.map((p) => new Vector3(...p).applyMatrix4(toLevel).toArray())
    const anchors = guide.points.map((localPosition, index) => ({
      index,
      nodeId: id,
      localPosition,
      referencePosition: points[index]!,
    }))
    const settings = parseLightSettings({
      ...clearPathSettings(product),
      mode: 'path',
      curve: 'straight',
      closed: guide.mode === 'loop',
      points,
      anchors,
      surfaceTargets: [id],
      cableVisible: !fixed,
      mountsAtPoints: fixed,
      distribution: fixed ? 'count' : 'spacing',
      ...(fixed && { count: points.length, cableJitter: 0 }),
    })
    return {
      settings,
      apply() {
        useLightDraft.setState({
          automatic: id,
          settings,
          points,
          anchors,
          extra: null,
          error: '',
          issue: '',
          feedback: null,
        })
      },
    }
  }
  const margin = surfaceOffset(product, new Vector3(0, 0, 1))
  if (kind === 'path' && product.fixture !== 'stake')
    throw new Error('沿路边请选地插灯，普通灯串可选贝塞尔。')
  if (kind !== 'path' && product.fixture === 'stake')
    throw new Error('请点选小径铺装或在地面画路径。')
  if (
    kind === 'wall' ||
    kind === 'eave' ||
    kind === 'path' ||
    kind === 'gazebo' ||
    kind === 'rim'
  ) {
    let config = boundary ?? initialBoundary(kind, margin)
    const previous = draft.automatic && nodes[draft.automatic as AnyNodeId]
    const roofId = host.type === 'roof' ? host.id : host.parentId
    const sameRoof =
      kind === 'eave' &&
      previous &&
      product.quickMount === 'eave' &&
      (previous.id === roofId || previous.parentId === roofId)
    const eave =
      kind === 'eave'
        ? previewEave(nodes, id, config, sameRoof ? product : undefined, draft.eaveEdits)
        : undefined
    const parent = level && sceneRegistry.nodes.get(level)
    if (kind === 'path') {
      let local: Vec3 | undefined
      if (!boundary && hit && parent) {
        parent.updateWorldMatrix(true, false)
        local = new Vector3(...hit).applyMatrix4(parent.matrixWorld.clone().invert()).toArray()
      }
      config = stakeBoundary(nodes, id, config, local).boundary
    }
    const wallNormal =
      host.type === 'wall' && normal && parent
        ? new Vector3(...normal).transformDirection(parent.matrixWorld.clone().invert()).toArray()
        : normal
    const wall =
      host.type === 'wall' ? wallTop(nodes, host, config, wallNormal, !boundary) : undefined
    const sameWall =
      wall &&
      (draft.automatic === id || (boundary && product.surfaceTargets.includes(id))) &&
      product.quickMount === 'wall' &&
      product.anchors.length
    const omissions = sameWall && wall ? carryWallEdits(nodes, product, wall) : undefined
    const paths =
      kind === 'path'
        ? stakePaths(nodes, id, config, product.spacing)
        : [
            kind === 'rim'
              ? itemRim(id, level!, config, product.cableRadius, hit, undefined, normal)
              : host.type === 'item' && kind === 'gazebo'
                ? pavilionEdge(id, level!, host.asset.id, config, normal)
                : (wall ?? eave!.path),
          ]
    const layout = paths.map((path) =>
      parseLightSettings({
        ...product,
        ...path,
        skippedSpans: wall
          ? omissions
          : eave
            ? eave.skippedSpans
            : draft.automatic === id
              ? product.skippedSpans?.filter((i) => i < path.points.length - (path.closed ? 0 : 1))
              : undefined,
        mode: 'path',
        curve: 'straight',
        quickMount: kind,
        frameRange: undefined,
        frameSeat: undefined,
        fenceSide: undefined,
        railSeat: undefined,
        tangents: [],
        spanKinds: [],
        spanSag: [],
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        cableVisible: true,
        foliage: undefined,
      }),
    )
    const settings = layout[0]!
    if (layout.length > 1) settings.boundary = config
    return {
      settings,
      extra: layout[1],
      apply() {
        useLightDraft.setState({
          automatic: id,
          settings,
          extra: layout[1] ?? null,
          eaveEdits: eave?.memory,
          points: settings.points,
          anchors: settings.anchors,
          error: '',
          issue: '',
          feedback: null,
        })
        const wallChanged =
          wall &&
          (settings.anchors[0]?.nodeId !== product.anchors[0]?.nodeId ||
            settings.closed !== product.closed ||
            wall.boundary.exterior !== product.boundary?.exterior ||
            wall.boundary.reverse !== product.boundary?.reverse)
        if (draft.automatic !== id || wallChanged) {
          frameInstallation(
            wall?.anchors[0]?.nodeId ?? id,
            wall ? undefined : normal,
            sameRoof
              ? 'perspective'
              : kind === 'path' ||
                  (settings.closed && product.fixture !== 'curtain' && product.fixture !== 'icicle')
                ? 'top'
                : kind === 'eave' || kind === 'gazebo'
                  ? 'perspective'
                  : 'front',
          )
        } else if (
          kind === 'eave' &&
          (config.edge !== product.boundary?.edge || config.range !== product.boundary?.range)
        ) {
          frameInstallation(id, normal)
          fitVisibleInstallation()
        }
      },
    }
  }
  const organic = isFoliage(kind)
  if (organic && (!level || product.fixture !== 'strand'))
    throw new Error('枝叶点灯请选择普通灯串。')
  // Store a different initial pattern for adjacent copies of the same model.
  // Subsequent density edits and reloads use the saved seed.
  let seed = product.seed
  if (
    organic &&
    !draft.nodeId &&
    (draft.automatic && !draft.sampling ? draft.automatic !== id : !cover)
  ) {
    for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) & 0x7fffffff
  }
  const opening = kind === 'window' || kind === 'door'
  const picked = opening && normal && sceneRegistry.nodes.get(id)
  const dot = picked
    ? new Vector3(0, 0, 1).transformDirection(picked.matrixWorld).dot(new Vector3(...normal!))
    : 0
  const side =
    openingSide ??
    (kind === 'fence'
      ? ((draft.automatic === id ? product.fenceSide : undefined) ?? 1)
      : undefined) ??
    (Math.abs(dot) > 0.5
      ? Math.sign(dot)
      : product.anchors[0]?.nodeId === id
        ? product.anchors[0].localPosition[2]
        : undefined)
  const layout = organic
    ? yield* foliageSteps(
        id,
        level!,
        kind,
        { ...product, seed },
        cover ?? coverDefaults(kind),
        draft.nodeId,
      )
    : layoutOnHost(
        nodes,
        id,
        product.fixture !== 'strand' || draft.quick === 'straight',
        0,
        undefined,
        {
          bulbSize: 2 * margin,
          cableRadius: product.cableRadius,
          drop: product.drop,
          pitch:
            product.fixture === 'icicle' || product.fixture === 'curtain'
              ? product.dropSpacing
              : product.spacing,
        },
        draft.automatic === id ? product.winding : undefined,
        {
          range: product.fixture === 'curtain' || product.fixture === 'icicle' ? 'top' : range,
          clip: product.fixture === 'clip',
          side,
          frameSeat:
            frameSeat ??
            (opening && product.anchors[0]?.nodeId === id ? product.frameSeat : undefined),
          railSeat:
            railSeat ??
            (kind === 'fence' && draft.automatic === id && openingSide === undefined
              ? product.railSeat
              : undefined),
        },
      )
  const frame = 'frameRange' in layout ? layout.frameRange : undefined
  const sameStrand =
    kind === 'fence' && draft.automatic === id && !!railSeat && product.fixture === 'strand'
  const settings = parseLightSettings({
    ...product,
    seed,
    mode: layout.mode,
    curve: layout.curve,
    quickMount: kind,
    position: layout.position,
    rotation: layout.rotation,
    closed: layout.closed,
    frameRange: frame,
    frameSeat: 'frameSeat' in layout ? layout.frameSeat : undefined,
    fenceSide: 'fenceSide' in layout ? layout.fenceSide : undefined,
    railSeat: 'railSeat' in layout ? layout.railSeat : undefined,
    skippedSpans:
      draft.automatic === id && frame === product.frameRange && !railSeat?.run
        ? product.skippedSpans
        : undefined,
    surfaceTargets: 'surfaceTargets' in layout ? layout.surfaceTargets : [id],
    points: layout.points,
    anchors: layout.anchors,
    spanKinds: layout.spanKinds,
    spanSag: sameStrand ? product.spanSag : layout.spanSag,
    tangents: layout.tangents,
    sag: sameStrand ? product.sag : layout.sag,
    foliage: layout.foliage,
    winding: 'winding' in layout ? layout.winding : undefined,
    boundary: undefined,
    cableVisible: !organic,
  })
  return {
    settings,
    extra: undefined,
    apply() {
      useLightDraft.setState({
        automatic: id,
        settings,
        extra: null,
        points: settings.points,
        anchors: settings.anchors,
        error: '',
        issue: '',
        feedback: null,
      })
      if (
        draft.sampling ||
        draft.automatic !== id ||
        (opening &&
          Math.sign(settings.anchors[0]!.localPosition[2]) !==
            Math.sign(product.anchors[0]?.localPosition[2] ?? 0))
      )
        frameInstallation(
          id,
          opening ? undefined : normal,
          kind === 'column' ||
            organic ||
            (host.type === 'window' &&
              ['bay', 'bow'].includes(host.windowType) &&
              settings.anchors[0]!.localPosition[2] > 0)
            ? 'perspective'
            : 'front',
        )
    },
  }
}

// Start from the original installation each time. A failed trial must never
// move the next candidate or publish a transient change to the scene.
export function* wallAdjustments(
  nodes: ReturnType<typeof useScene.getState>['nodes'],
  id: string,
  base: LightSettings,
) {
  const wall = nodes[id as AnyNodeId]
  const config = base.boundary
  if (wall?.type !== 'wall' || base.quickMount !== 'wall' || !config) return
  // Height may change on request. Never change the chosen contact distance.
  const indices = base.points.map((_, i) => i)
  const spans: number[] = []
  const path = buildCable(base, spans, nodes)
  for (const down of wallClearanceSteps(base, nodes, path, spans)) {
    const height = base.position[1] + base.points[0]![1] - down / 100
    yield { settings: { ...base, ...changeElevation(base, indices, height) }, down }
  }
}

// Score curtain coverage along the wall. A few extra-long drops below a
// window should not beat a row spanning the whole top of that window.
export function wallCoverage(layout: ReturnType<typeof makeLayout>) {
  if (layout.visibleColumns !== undefined) {
    const shown = layout.visibleColumns
    return shown / Math.max(1, shown + layout.skippedColumns + (layout.floorColumns ?? 0))
  }
  return layout.bulbs.length / Math.max(1, layout.requested)
}

export async function findWallAdjustment() {
  const { settings: base, automatic, nodeId } = useLightDraft.getState()
  const { levelId } = useViewer.getState().selection
  const nodes = useScene.getState().nodes
  if (!automatic || !levelId || !sceneRegistry.nodes.has(levelId)) return
  let best: { settings: LightSettings; down: number } | undefined
  let coverage = 0
  for (const option of wallAdjustments(nodes, automatic, base)) {
    await new Promise((resolve) => setTimeout(resolve, 16))
    const draft = useLightDraft.getState()
    if (
      draft.settings !== base ||
      draft.automatic !== automatic ||
      nodes !== useScene.getState().nodes ||
      useViewer.getState().selection.levelId !== levelId ||
      !draft.issue
    )
      return
    const trial = StringLightNode.parse({
      ...option.settings,
      id: nodeId ?? undefined,
      parentId: levelId,
      metadata: { lightDraft: true },
    })
    const layout = makeLayout(trial, nodes)
    const visible = wallCoverage(layout)
    if (visible <= coverage) continue
    if (visible >= 0.9) return option
    best = option
    coverage = visible
  }
  return best
}

export function changeDraftProduct(patch: Partial<import('./schema').LightSettings>) {
  const before = useLightDraft.getState()
  const next = parseLightSettings({ ...before.settings, ...patch })
  if (before.settings.lightZone) {
    if (!zoneAccepts(before.settings.lightZone, next.fixture))
      throw new Error('请为当前布灯区域选择兼容的灯款。')
    if (next.mode === 'scatter') next.distribution = before.settings.distribution
    useLightDraft.setState({ settings: next })
    return
  }
  if (before.settings.foliage && next.fixture !== 'strand')
    throw new Error('枝叶点灯请选择普通灯串。')
  if (before.settings.canopy && next.fixture !== 'strand') throw new Error('天幕请选择普通灯串。')
  if (before.points.length && before.settings.fixture !== 'stake' && next.fixture === 'stake')
    throw new Error('请完成当前路径后，在地面新建地插灯。')
  if (before.points.length && before.settings.fixture === 'stake' && next.fixture !== 'stake')
    throw new Error('请完成地插路径后，再选择其他灯款。')
  useLightDraft.setState({ settings: next })
  if (!before.automatic || before.install?.parts) return
  try {
    const range = frameRange(before.settings)
    previewHost(before.automatic, range, undefined, next.foliage, next.boundary)
  } catch (e) {
    useLightDraft.setState(before)
    throw e
  }
}
