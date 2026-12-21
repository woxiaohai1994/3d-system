import {
  type AnyNode,
  getWallThickness,
  pathPointDistance,
  useLiveNodeOverrides,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import { useViewer } from '@pascal-app/viewer'
import { releaseEaveGuide } from './layout'
import { drawnKnot, pathHandles } from './light-path'
import { type LightSettings, MAX_SUPPORTS, parseLightSettings, type Vec3 } from './schema'
import { useLightDraft } from './store'
import { releaseWallGuide } from './wall-guide'

export function clearPathSettings(settings: LightSettings): LightSettings {
  return {
    ...settings,
    ...(settings.lightZone && {
      lightZone: undefined,
      mode: 'path' as const,
      scatterAttachment: null,
      scatterFrame: null,
      distribution: 'spacing' as const,
    }),
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    closed: false,
    anchors: [],
    surfaceTargets: [],
    lineStations: undefined,
    cableVisible:
      settings.lightZone || settings.foliage || settings.mountsAtPoints
        ? true
        : settings.cableVisible,
    ...(settings.mountsAtPoints && { mountsAtPoints: undefined, distribution: 'spacing' as const }),
    tangents: [],
    spanKinds: [],
    spanSag: [],
    clipMount: undefined,
    quickMount: undefined,
    modelPart: undefined,
    fenceSide: undefined,
    railSeat: undefined,
    frameRange: undefined,
    frameSeat: undefined,
    winding: undefined,
    canopy: undefined,
    missingSupports: undefined,
    skippedSpans: undefined,
    foliage: undefined,
    boundary: undefined,
    blend: null,
  }
}

export function endLightPath() {
  const viewer = useViewer.getState()
  const { nodeId, settings, quick, direct } = useLightDraft.getState()
  if (quick && !direct && viewer.sectionPreview) viewer.setSectionPreview(false)
  for (const row of Object.values(useLightDraft.getState().install?.existing ?? {}))
    if (row.changes) useLiveNodeOverrides.getState().clear(row.key)
  if (nodeId) useLiveNodeOverrides.getState().clear(nodeId)
  useLightDraft.setState({
    quick: null,
    install: undefined,
    sampling: false,
    contour: undefined,
    contourUndo: undefined,
    showOriginal: false,
    canopyPick: 'edge',
    points: [],
    anchors: [],
    nodeId: null,
    error: '',
    feedback: null,
    frameOffer: undefined,
    issue: '',
    shape: null,
    automatic: null,
    direct: null,
    confirmExit: false,
    extension: undefined,
    eaveEdits: undefined,
    brush: null,
    brushHistory: [],
    extra: null,
    settings: { ...clearPathSettings(settings), lineForm: undefined },
  })
}

// Preview and commit must agree even when pointermove and pointerdown share a frame.
export function canAppendLightPoint(points: readonly Vec3[], point: Vec3) {
  const last = points.at(-1)
  return !last || pathPointDistance(point, last) >= 0.005
}

// A drag shapes the underlying cubic. A draped span still receives its
// gravity from the same linked control as the other suspended spans.
export function draftTangent(settings: LightSettings, index: number, offset: Vec3) {
  const tangents = [...(settings.tangents ?? [])]
  const spanKinds = [...(settings.spanKinds ?? [])]
  const curve = settings.curve === 'sag' ? ('sag' as const) : ('bezier' as const)
  tangents[index] = drawnKnot(offset)
  if (index > 0) spanKinds[index - 1] = curve
  return { tangents, spanKinds, curve }
}

export function appendLightPoint(point: Vec3, anchors: LightSettings['anchors'], tangent?: Vec3) {
  const state = useLightDraft.getState()
  if (state.points.length >= MAX_SUPPORTS) throw new Error('已达到挂点上限。')
  if (!canAppendLightPoint(state.points, point)) return
  const points = [...state.points, point]
  const settings = { ...state.settings, closed: false }
  const kinds = state.points.slice(1).map((_, i) => settings.spanKinds?.[i] ?? settings.curve)
  if (state.points.length) kinds.push(settings.curve)
  settings.spanKinds = kinds
  settings.tangents = [...state.points.map((_, i) => settings.tangents?.[i] ?? null), null]
  if (tangent) Object.assign(settings, draftTangent(settings, points.length - 1, tangent))
  useLightDraft.setState({ points, anchors, settings, error: '', issue: '' })
}

export function undoLightPoint() {
  if (useLightDraft.getState().frameOffer) {
    useLightDraft.setState({ frameOffer: undefined, issue: '' })
    return
  }
  const draft = useLightDraft.getState()
  const { points, settings, anchors, shape, automatic, extension } = draft
  if (extension && extension.count === points.length && extension.owner) {
    const restored = draftPath(draft)
    useLightDraft.setState({
      extension: undefined,
      quick: 'auto',
      automatic: extension.owner,
      direct: draft.direct ? (restored.frameRange ? 'opening' : 'host') : null,
      points: restored.points,
      anchors: restored.anchors,
      settings: restored,
      feedback: null,
      issue: '',
      error: '',
    })
    return
  }
  if (settings.canopy) {
    const step = useLightDraft.getState().canopyPick === 'edge' && points.length !== 3 ? 2 : 1
    const retained = points.slice(0, -step)
    useLightDraft.setState({
      points: retained,
      anchors: anchors.filter((a) => a.index < retained.length),
      issue: '',
      error: '',
      feedback: null,
    })
    return
  }
  const { brushHistory } = useLightDraft.getState()
  const previous = brushHistory.at(-1)
  if (automatic && previous) {
    useLightDraft.setState({
      settings: previous,
      points: previous.points,
      anchors: previous.anchors,
      issue: '',
      error: '',
      brushHistory: brushHistory.slice(0, -1),
    })
    return
  }
  if (shape || automatic) {
    useLightDraft.setState({
      shape: null,
      automatic: null,
      brush: null,
      brushHistory: [],
      extra: null,
      points: shape ? [shape.center] : [],
      anchors: shape ? [shape.anchor] : [],
      issue: '',
      error: '',
      settings: {
        ...(settings.lightZone ? clearPathSettings(settings) : settings),
        quickMount: undefined,
        fenceSide: undefined,
        railSeat: undefined,
        frameRange: undefined,
        frameSeat: undefined,
        winding: undefined,
        missingSupports: undefined,
        skippedSpans: undefined,
        cableVisible:
          settings.lightZone || settings.foliage || settings.mountsAtPoints
            ? true
            : settings.cableVisible,
        ...(settings.mountsAtPoints && {
          mountsAtPoints: undefined,
          distribution: 'spacing' as const,
        }),
        foliage: undefined,
        boundary: undefined,
        closed: false,
        tangents: [],
        spanKinds: [],
        spanSag: [],
        surfaceTargets: [],
      },
    })
    return
  }
  const next = points.slice(0, draft.contourUndo?.at(-1) ?? -1)
  const skipped = settings.skippedSpans?.filter((i) => i + 1 < next.length)
  const missing = settings.missingSupports?.filter((i) => i < next.length)
  useLightDraft.setState({
    extension: extension && next.length >= extension.count ? extension : undefined,
    points: next,
    contour: next.length ? draft.contour : undefined,
    contourUndo: draft.contourUndo?.slice(0, -1),
    anchors: anchors.filter((a) => a.index < next.length),
    issue: '',
    error: '',
    automatic: null,
    brush: null,
    brushHistory: [],
    extra: null,
    settings: {
      ...settings,
      quickMount: undefined,
      fenceSide: undefined,
      railSeat: undefined,
      frameRange: undefined,
      frameSeat: next.length ? draft.contour?.frameSeat : undefined,
      winding: undefined,
      missingSupports: missing?.length ? missing : undefined,
      skippedSpans: skipped?.length ? skipped : undefined,
      cableVisible: settings.foliage || settings.mountsAtPoints ? true : settings.cableVisible,
      ...(settings.mountsAtPoints && {
        mountsAtPoints: undefined,
        distribution: 'spacing' as const,
      }),
      foliage: undefined,
      boundary: undefined,
      closed: false,
      tangents: settings.tangents?.slice(0, next.length),
      spanKinds: settings.spanKinds?.slice(0, Math.max(0, next.length - 1)),
      spanSag: settings.spanSag.slice(0, Math.max(0, next.length - 1)),
    },
  })
}

// Continuing a roof run releases the automatic boundary, not its hardware.
export function continuedClipMount(n: LightSettings) {
  return n.fixture === 'clip' && n.quickMount === 'eave' ? (n.clipMount ?? 'edge') : n.clipMount
}

export function releaseGuide(n: LightSettings) {
  const guide = n.quickMount === 'eave' ? releaseEaveGuide(n) : releaseWallGuide(n)
  const kind = guide.quickMount && guide.curve === 'straight' ? 'bezier' : guide.curve
  // The last span of a closed path ends at its first support. Keep that
  // support (and its incoming handle) when the next span starts there.
  const points = guide.closed ? [...guide.points, [...guide.points[0]!] as Vec3] : guide.points
  if (points.length >= MAX_SUPPORTS) throw new Error('已达到挂点上限，无法继续接画。')
  const first = guide.anchors.find((a) => a.index === 0)
  const anchors =
    guide.closed && first
      ? [...guide.anchors, { ...first, index: points.length - 1 }]
      : guide.anchors
  const tangents = points.map((_, i) => guide.tangents?.[i] ?? null)
  const spanKinds = points.slice(1).map((_, i) => guide.spanKinds?.[i] ?? kind)
  // Smooth handles depend on neighbours. Freeze the evaluated cubic before
  // changing the knot count, so adding a tail cannot bend an earlier span.
  for (const [i, type] of spanKinds.entries()) {
    if (type !== 'smooth') continue
    const [outgoing, incoming] = pathHandles(guide, i)
    tangents[i] = { incoming: tangents[i]?.incoming ?? [0, 0, 0], outgoing }
    tangents[i + 1] = { incoming, outgoing: tangents[i + 1]?.outgoing ?? [0, 0, 0] }
    spanKinds[i] = 'bezier'
  }
  if (guide.closed && spanKinds.at(-1) !== 'bezier' && spanKinds.at(-1) !== 'sag')
    tangents[points.length - 1] = null
  else if (
    guide.closed &&
    (guide.spanKinds?.at(-1) ?? guide.curve) !== 'smooth' &&
    guide.tangents?.[0]
  )
    tangents[points.length - 1] = { incoming: guide.tangents[0].incoming, outgoing: [0, 0, 0] }
  return {
    ...guide,
    lightZone: undefined,
    points,
    anchors,
    tangents,
    spanKinds,
    clipMount: continuedClipMount(n),
    quickMount: undefined,
    fenceSide: undefined,
    railSeat: undefined,
    frameRange: undefined,
    frameSeat: undefined,
    winding: undefined,
    boundary: undefined,
    closed: false,
    surfaceTargets: [],
  }
}

export function prepareExtension(
  source: LightSettings,
  curve: LightSettings['curve'],
  owner: string | null,
) {
  const released = releaseGuide(source)
  const settings = parseLightSettings({
    ...released,
    curve,
    blend: null,
    spanSag: released.spanSag.slice(0, released.points.length - 1),
  })
  const { points, anchors } = settings
  return {
    settings,
    points,
    anchors,
    extension:
      source.quickMount || source.closed ? { source, count: points.length, owner } : undefined,
  }
}

type Draft = ReturnType<typeof useLightDraft.getState>
// Until the first new point is placed (or after undoing it), the original
// contour still owns the geometry. Keep changes to product, colour and spacing.
export function draftPath({
  settings,
  points,
  anchors,
  extension,
}: Pick<Draft, 'settings' | 'points' | 'anchors' | 'extension'>): LightSettings {
  if (!extension || extension.count !== points.length) {
    // The automatic path already knows its host. For hand-traced frame segments
    // record support only on the generated path so releasing the guide still
    // allows picking an unrelated object on the next click.
    if (
      settings.frameSeat &&
      !settings.quickMount &&
      !settings.surfaceTargets.length &&
      anchors.length
    )
      return {
        ...settings,
        points,
        anchors,
        surfaceTargets: [...new Set(anchors.map((a) => a.nodeId))],
      }
    return { ...settings, points, anchors }
  }
  const { source } = extension
  return {
    ...settings,
    points: source.points,
    anchors: source.anchors,
    closed: source.closed,
    quickMount: source.quickMount,
    fenceSide: source.fenceSide,
    railSeat: source.railSeat,
    surfaceTargets: source.surfaceTargets,
    boundary: source.boundary,
    frameRange: source.frameRange,
    frameSeat: source.frameSeat,
    winding: source.winding,
    curve: source.curve,
    tangents: source.tangents,
    spanKinds: source.spanKinds,
    skippedSpans: source.skippedSpans,
    missingSupports: source.missingSupports,
    blend: source.blend,
    clipMount:
      settings.clipMount === continuedClipMount(source) ? source.clipMount : settings.clipMount,
  }
}

export function extendGuide() {
  const draft = useLightDraft.getState()
  if (draft.extra) throw new Error('请先选一侧接画，双侧安装后可以分别调整。')
  const path = prepareExtension(draftPath(draft), 'bezier', draft.automatic)
  useLightDraft.setState({
    ...path,
    automatic: null,
    brush: null,
    brushHistory: [],
    shape: null,
    quick: 'bezier',
    direct: draft.direct ? 'line' : null,
    issue: '',
    error: '',
    feedback: null,
  })
}

// Only propose a different face when the relevant neighbours are on the
// other side of a straight wall. Keep local height and along-wall position.
export function facingWallSupports(
  points: Vec3[],
  anchors: LightSettings['anchors'],
  canopy: boolean,
  nodes: Readonly<Record<string, AnyNode>>,
) {
  const next = [...points]
  let changed = false
  const supports = anchors.map((anchor) => {
    const wall = nodes[anchor.nodeId]
    const i = anchor.index
    if (wall?.type !== 'wall' || wall.curveOffset || !points[i]) return anchor
    const frame = nodeLevelFrame(wall.id, nodes)
    const z = frame.axes[2],
      offset = anchor.localPosition[2]
    if (
      !offset ||
      !anchor.normal ||
      Math.abs(z.reduce((sum, x, j) => sum + x * anchor.normal![j]!, 0)) < 0.95
    )
      return anchor
    const neighbours = canopy
      ? i < 2
        ? points.slice(2)
        : points.slice(0, 2)
      : [points[i - 1], points[i + 1]].filter((p): p is Vec3 => !!p)
    if (
      !neighbours.length ||
      !neighbours.every(
        (p) =>
          z.reduce((s, v, j) => s + v * (p[j]! - frame.position[j]!), 0) * Math.sign(offset) <
          -getWallThickness(wall) / 2,
      )
    )
      return anchor
    const local: Vec3 = [anchor.localPosition[0], anchor.localPosition[1], -offset]
    const referencePosition = transformPoint(frame, local)
    next[i] = referencePosition
    changed = true
    return {
      ...anchor,
      attachment: undefined,
      localPosition: local,
      referencePosition,
      normal: z.map((v) => -Math.sign(offset) * v) as Vec3,
    }
  })
  return changed ? { points: next, anchors: supports } : null
}
