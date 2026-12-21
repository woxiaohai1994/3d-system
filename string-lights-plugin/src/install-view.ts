import {
  type AnyNodeId,
  bezierPoint,
  type CameraPose,
  emitter,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { createSceneSurfaceQuery } from '@pascal-app/editor/surfaces'
import { useViewer } from '@pascal-app/viewer'
import { Box3, type Camera, Euler, Ray, Vector3 } from 'three'
import { create } from 'zustand'
import { layoutBounds } from './bulb-shape'
import { hasDrops } from './drop-path'
import { buildCable, makeLayout } from './layout'
import { pathHandles } from './light-path'
import { comparisonEaves, eaveRun, roofIslands } from './roof-perimeter'
import type { LightSettings, Vec3 } from './schema'
import { useLightDraft } from './store'

export type InstallView =
  | 'front'
  | 'top'
  | 'side'
  | 'perspective'
  | 'reverse'
  | 'high'
  | 'roofs'
  | 'restore'
type FrameView = Exclude<InstallView, 'restore'>
type Candidate = {
  mode: FrameView
  pose: CameraPose
  score: number
  visible: number
  separated: number
}
export const useInstallViews = create<{ choices: Candidate[]; open: boolean }>(() => ({
  choices: [],
  open: false,
}))
let original: CameraPose | undefined
let direction = new Vector3(0, 0, 1)
let current: Camera | undefined
let controls: { getTarget?: (out: Vector3, end?: boolean) => Vector3 } | null | undefined
let target: Box3 | undefined
let queued: FrameView | undefined
let clientWidth = 1000
let framed: FrameView | undefined

export function setInstallCamera(camera?: Camera, rig?: typeof controls, width?: number) {
  current = camera
  controls = rig
  clientWidth = width || 1000
  if (!camera && !useLightDraft.getState().quick) {
    target = undefined
    original = undefined
    framed = undefined
    queued = undefined
    useInstallViews.setState({ choices: [], open: false })
  }
  if (camera && queued) {
    const mode = queued
    queued = undefined
    if (!useLightDraft.getState().lockedView && useLightDraft.getState().automatic) recommend(mode)
  }
}

export function frameInstallation(id: string, normal?: Vec3, auto?: FrameView) {
  const host = sceneRegistry.nodes.get(id)
  if (!host) return
  host.updateWorldMatrix(true, true)
  target = new Box3().setFromObject(host)
  const draft = useLightDraft.getState()
  let face = draft.anchors.find((a) => a.normal)?.normal
  if (draft.settings.quickMount === 'bush') {
    // For a painted patch, its mean outward direction faces the user.
    // The first sample on a full loop would arbitrarily face the narrow end.
    const mean = new Vector3()
    for (const anchor of draft.anchors) if (anchor.normal) mean.add(new Vector3(...anchor.normal))
    face =
      draft.settings.foliage?.cells && mean.length() > 0.15 * draft.anchors.length
        ? mean.normalize().toArray()
        : undefined
  }
  const level = sceneRegistry.nodes.get(useViewer.getState().selection.levelId ?? '')
  direction = normal
    ? new Vector3(...normal)
    : face && level
      ? new Vector3(...face).transformDirection(level.matrixWorld)
      : new Vector3(0, 0, 1).transformDirection(host.matrixWorld)
  direction.setY(0).normalize()
  if (direction.lengthSq() < 0.01) direction.set(0, 0, 1)
  if (!auto || draft.lockedView || draft.install) return
  if (current) recommend(auto)
  else queued = auto
}

function setup() {
  if (!current) return
  const draft = useLightDraft.getState()
  const levelId = useViewer.getState().selection.levelId
  const parent = sceneRegistry.nodes.get(levelId ?? '')
  // The end supports can both be visible while another wall hides the entire centre.
  const coverage = [...draft.points, ...(draft.extra?.points ?? [])]
  if (draft.settings.canopy && draft.points.length >= 3) {
    for (const row of makeLayout({ ...draft.settings, points: draft.points }).runs)
      coverage.push(row[0]!, row[Math.floor(row.length / 2)]!, row.at(-1)!)
  } else if (draft.settings.quickMount === 'wall' && draft.points.length >= 2) {
    const cable = buildCable({ ...draft.settings, points: draft.points, anchors: draft.anchors })
    if (cable.length === 2) {
      const handles = pathHandles(draft.settings, 0)
      for (const t of [0.25, 0.5, 0.75])
        coverage.push(bezierPoint(cable[0]!, cable[1]!, handles, t))
    }
    for (let i = 1; i < cable.length - 1; i += Math.max(1, Math.floor(cable.length / 16)))
      coverage.push(cable[i]!)
  } else if (!draft.settings.canopy && draft.points.length >= 2 && draft.points.length <= 4) {
    const path = { ...draft.settings, points: draft.points }
    const steps = path.points.length === 2 ? [0.25, 0.5, 0.75] : [0.5]
    const count = path.points.length - (path.closed ? 0 : 1)
    for (let i = 0; i < count; i++) {
      const handles = pathHandles(path, i)
      for (const t of steps)
        coverage.push(
          bezierPoint(path.points[i]!, path.points[(i + 1) % path.points.length]!, handles, t),
        )
    }
  }
  const points = coverage.map((p) => {
    const v = new Vector3(...p)
      .applyEuler(new Euler(...draft.settings.rotation))
      .add(new Vector3(...draft.settings.position))
    return parent ? parent.localToWorld(v) : v
  })
  const whole = draft.settings.boundary || new Set(draft.anchors.map((a) => a.nodeId)).size > 1
  const box =
    !whole && target && !target.isEmpty() ? target.clone() : new Box3().setFromPoints(points)
  if (!points.length || box.isEmpty()) return
  for (const point of points) box.expandByPoint(point)
  if (hasDrops(draft.settings)) {
    for (const p of [...points]) {
      const bottom = p.clone()
      bottom.y -= draft.settings.dropLength
      box.expandByPoint(bottom)
      points.push(bottom)
    }
  }
  const center = box.getCenter(new Vector3())
  const aspect = current.projectionMatrix.elements[5]! / current.projectionMatrix.elements[0]!
  const samples =
    points.length <= 10
      ? points
      : Array.from({ length: 10 }, (_, i) => points[Math.round((i * (points.length - 1)) / 9)]!)
  let roofs: Box3 | undefined
  if (draft.settings.quickMount === 'eave' && draft.automatic) {
    const nodes = useScene.getState().nodes
    const host = nodes[draft.automatic as AnyNodeId]
    const islands =
      host &&
      (host.type === 'roof' ||
        (host.type === 'roof-segment' &&
          host.parentId &&
          nodes[host.parentId as AnyNodeId]?.type === 'roof'))
        ? roofIslands(nodes, draft.automatic)
        : []
    const neighbours = comparisonEaves(nodes, draft.automatic)
    if (islands.length > 1 || neighbours.length) {
      roofs = box.clone()
      for (const neighbour of neighbours) {
        for (const [x, z] of neighbour.ring) {
          const v = new Vector3(x, neighbour.base, z)
          roofs.expandByPoint(parent ? parent.localToWorld(v) : v)
        }
      }
      for (const { runs } of islands)
        for (let i = 0; i < runs.length; i++)
          for (const { point } of eaveRun(runs, i, draft.settings.boundary?.distance ?? 0.12)) {
            const v = new Vector3(...point)
            roofs.expandByPoint(parent ? parent.localToWorld(v) : v)
          }
    }
  }
  return { center, aspect, samples, box, roofs, levelId, camera: current }
}
type Framing = NonNullable<ReturnType<typeof setup>>

// Leave room for the camera hints and the bottom tool shelf on short viewports.
function openingExtent(width: number, aspect: number) {
  return Math.max(0.27, Math.min(0.365, 0.5 - (126 * aspect) / width))
}

function facadeView(settings: LightSettings) {
  return (
    settings.quickMount === 'window' ||
    settings.quickMount === 'door' ||
    (settings.quickMount === 'wall' && !settings.closed)
  )
}

// A lighting action may reframe a subject. Lens and projection always belong to
// the live editor camera, including when restoring an old preview pose.
export function applyLightView(pose: CameraPose, camera = current) {
  const projection = camera
    ? 'isOrthographicCamera' in camera
      ? 'orthographic'
      : 'perspective'
    : useViewer.getState().cameraMode
  const { position, target, viewWidth } = pose
  emitter.emit('camera-controls:apply-pose', { projection, position, target, viewWidth })
}

function candidate(mode: FrameView, frame: Framing): CameraPose {
  const { aspect } = frame
  const box = mode === 'roofs' && frame.roofs ? frame.roofs : frame.box
  const center = box.getCenter(new Vector3())
  const side = new Vector3(direction.z, 0, -direction.x)
  const axis =
    mode === 'roofs'
      ? new Vector3(0.56, box.max.y - box.min.y > 0.2 ? 0.37 : 1.3, 1).normalize()
      : mode === 'top'
        ? new Vector3(0, 1, 0.001).normalize()
        : mode === 'high'
          ? direction.clone().setY(2.05).normalize()
          : mode === 'front'
            ? direction
            : mode === 'side'
              ? side
              : direction
                  .clone()
                  .addScaledVector(side, mode === 'reverse' ? -0.7 : 0.7)
                  .setY(0.55)
                  .normalize()
  const right = new Vector3(axis.z, 0, -axis.x).normalize()
  const up = new Vector3().crossVectors(axis, right)
  const size = box.getSize(new Vector3())
  const extent = (a: Vector3) =>
    Math.abs(a.x) * size.x + Math.abs(a.y) * size.y + Math.abs(a.z) * size.z
  const settings = useLightDraft.getState().settings
  const close = !!settings.foliage && size.length() < 1
  const facade = mode === 'front' && (facadeView(settings) || settings.quickMount === 'column')
  const perspective = !('isOrthographicCamera' in frame.camera)
  const opening = settings.quickMount === 'window' || settings.quickMount === 'door'
  const planePadding = opening && facade ? 1.18 : 1
  const width =
    planePadding *
    Math.max(
      opening || mode === 'roofs'
        ? (extent(up) * aspect) / (2 * openingExtent(clientWidth, aspect))
        : 0,
      close ? 0.44 : 1.2,
      Math.max(extent(right), extent(up) * aspect) * (perspective && !facade ? 1.58 : 1.37),
    )
  const distance = perspective
    ? (width * frame.camera.projectionMatrix.elements[0]!) / 2
    : Math.max(width * 1.16, extent(axis) * 0.6 + 1)
  return {
    position: center.clone().addScaledVector(axis, distance).toArray(),
    target: center.toArray(),
    projection: perspective ? 'perspective' : 'orthographic',
    viewWidth: width,
  }
}
function readPose({ camera, center }: Framing): CameraPose {
  const eye = camera.getWorldPosition(new Vector3())
  const focus =
    controls?.getTarget?.(new Vector3(), false) ??
    camera.getWorldDirection(new Vector3()).multiplyScalar(eye.distanceTo(center)).add(eye)
  const ortho = 'isOrthographicCamera' in camera
  return {
    position: eye.toArray(),
    target: focus.toArray(),
    projection: ortho ? 'orthographic' : 'perspective',
    viewWidth: (2 * (ortho ? 1 : eye.distanceTo(focus))) / camera.projectionMatrix.elements[0]!,
    fov: 'fov' in camera ? Number(camera.fov) : 50,
  }
}

export function assessInstallPose(
  pose: CameraPose,
  samples: Vector3[],
  width: number,
  aspect: number,
  blocked: (ray: Ray, limit: number) => unknown,
  yLimit = 0.445,
) {
  const eye = new Vector3(...pose.position)
  const axis = new Vector3(...pose.target).sub(eye)
  const distance = axis.length()
  axis.normalize()
  const right = new Vector3(-axis.z, 0, axis.x).normalize()
  const up = new Vector3().crossVectors(right, axis)
  const projected: Array<[number, number]> = []
  let visible = 0,
    clear = 0
  for (const sample of samples) {
    const delta = sample.clone().sub(eye)
    const depth = delta.dot(axis)
    if (depth <= 0.02) continue
    const ortho = pose.projection === 'orthographic'
    const factor = (ortho ? 1 : distance / depth) / (pose.viewWidth ?? 1)
    const x = delta.dot(right) * factor,
      y = delta.dot(up) * factor
    if (Math.abs(x) > 0.475 || Math.abs(y) * aspect > yLimit) continue
    const origin = ortho ? sample.clone().addScaledVector(axis, -depth) : eye
    if (
      blocked(new Ray(origin, ortho ? axis : delta.normalize()), origin.distanceTo(sample) - 0.025)
    )
      continue
    visible++
    if (!projected.some(([a, b]) => Math.hypot(a - x, b - y) * width < 32)) clear++
    projected.push([x, y])
  }
  const total = Math.max(1, samples.length)
  const spread = projected.reduce(
    (extent, [x, y]) => Math.max(extent, Math.abs(x), Math.abs(y) * aspect),
    0,
  )
  return {
    visible: visible / total,
    separated: clear / total,
    score: (0.56 * visible + 0.28 * clear) / total + Math.min(1, spread / 0.32) * 0.16,
  }
}

function rank(preferred: FrameView, frame: Framing) {
  const { nodeId: id, settings, automatic } = useLightDraft.getState()
  // The wire is deliberately hidden inside the host. Rank views by
  // obstructions between the user and that plant, not its own needles.
  const excludeIds = id ? [id] : []
  if (settings.foliage && automatic) excludeIds.push(automatic)
  const query = createSceneSurfaceQuery({
    levelId: frame.levelId,
    excludeIds,
  })
  const live = readPose(frame)
  const start = new Vector3(...live.position).sub(frame.center).normalize()
  const assess = (pose: CameraPose) =>
    assessInstallPose(pose, frame.samples, clientWidth, frame.aspect, query)
  const views: FrameView[] = ['front', 'perspective', 'reverse', 'high', 'top', 'side']
  if (frame.roofs) views.push('roofs')
  const ranked = views
    .map((mode) => {
      const pose = candidate(mode, frame)
      const metrics = assess(pose)
      const change = start.angleTo(new Vector3(...pose.position).sub(frame.center))
      const bonus =
        mode === 'roofs' && metrics.visible >= 0.75 && metrics.separated >= 0.75
          ? 0.28
          : mode === preferred || (preferred === 'perspective' && mode === 'reverse')
            ? 0.13
            : 0
      const edgeOn = mode === 'top' && hasDrops(useLightDraft.getState().settings)
      return {
        mode,
        pose,
        visible: metrics.visible,
        separated: metrics.separated,
        score: metrics.score + bonus - change * 0.04 - (edgeOn ? 0.3 : 0),
      }
    })
    .sort((a, b) => b.score - a.score)
  return {
    front: ranked.find((c) => c.mode === 'front')?.pose,
    best: ranked[0]!,
    choices: ranked.slice(0, 3),
    live,
    base: assess(live).score,
  }
}
function recommend(preferred: FrameView) {
  const frame = setup()
  if (!frame) return
  const settings = useLightDraft.getState().settings
  if (settings.quickMount === 'wall' && settings.closed && preferred === 'top') {
    switchInstallView('top')
    return
  }
  if (useViewer.getState().sectionPreview) useViewer.getState().setSectionPreview(false)
  // Keep the same comparison while the user moves the preview between roofs.
  if (framed === 'roofs' && frame.roofs) {
    fitVisibleInstallation()
    return
  }
  const { best, choices, live, base, front } = rank(preferred, frame)
  // Changing the mounting face is an explicit request to see that side.
  // The opposite side of a window can score as visible through its glazing.
  if (preferred === 'front' && facadeView(settings) && front) {
    original ??= live
    framed = 'front'
    useInstallViews.setState({
      choices,
      open: !choices.some((c) => c.mode === 'front' && c.visible >= 0.6),
    })
    applyLightView(front)
    return
  }
  const uncertain = best.separated < 0.65 || best.score - choices[1]!.score < 0.045
  useInstallViews.setState({ choices, open: uncertain })
  const reveal =
    facadeView(useLightDraft.getState().settings) && best.visible >= 0.6 && best.score - base > 0.3
  if (reveal || (!uncertain && (best.mode === 'roofs' || best.score - base > 0.115))) {
    original ??= live
    framed = best.mode
    applyLightView(best.pose)
  }
}
export function framePickedHost() {
  const id = useLightDraft.getState().automatic
  if (!id || !current) return
  // A round shaft has no preferred front. Keep the user's current azimuth.
  const column = useLightDraft.getState().settings.quickMount === 'column'
  const towardEye = current.getWorldDirection(new Vector3()).negate()
  frameInstallation(id, column ? towardEye.toArray() : undefined)
  switchInstallView('front')
}
export function toggleInstallViews() {
  if (useInstallViews.getState().open) {
    useInstallViews.setState({ open: false })
    return
  }
  const frame = setup()
  if (!frame) return
  const draft = useLightDraft.getState()
  const preferred =
    draft.settings.fixture === 'stake' || (draft.settings.closed && draft.settings.boundary)
      ? 'top'
      : new Set(draft.anchors.map((a) => a.nodeId)).size > 1
        ? 'perspective'
        : 'front'
  useInstallViews.setState({ choices: rank(preferred, frame).choices, open: true })
}

export function switchInstallView(view: InstallView, chosen?: CameraPose) {
  if (!current) return
  queued = undefined
  useInstallViews.setState({ open: false })
  const settings = useLightDraft.getState().settings
  const section = view === 'top' && settings.quickMount === 'wall'
  const viewer = useViewer.getState()
  if (section !== !!viewer.sectionPreview) viewer.setSectionPreview(section)
  if (view === 'restore') {
    framed = undefined
    if (original) applyLightView(original)
    original = undefined
    return
  }
  const frame = setup()
  if (!frame) return
  original ??= readPose(frame)
  framed = view
  const front = view === 'front' && facadeView(useLightDraft.getState().settings)
  const close = !chosen && front ? rank('front', frame).front : undefined
  applyLightView(chosen ?? close ?? candidate(view, frame))
}

// Keep the user's zoom while the outline fits. If the viewport shrinks or a
// short edge becomes a loop again, refit the same view without changing modes.
export function fitVisibleInstallation(width?: number) {
  if (width) clientWidth = width
  const draft = useLightDraft.getState()
  if (!framed || !draft.automatic || draft.lockedView) return
  const frame = setup()
  if (!frame) return
  const live = readPose(frame)
  const goal = candidate(framed, frame)
  const directionOf = (pose: CameraPose) =>
    new Vector3(...pose.position).sub(new Vector3(...pose.target)).normalize()
  if (width && directionOf(live).dot(directionOf(goal)) < 0.995) return
  const opening = draft.settings.quickMount === 'window' || draft.settings.quickMount === 'door'
  const metric = assessInstallPose(
    live,
    frame.samples,
    clientWidth,
    frame.aspect,
    () => false,
    opening ? openingExtent(clientWidth, frame.aspect) + 0.012 : undefined,
  )
  if (metric.visible < 1) applyLightView(goal)
}

function inspectionFrame(value: LightSettings) {
  const rotation = new Euler(...value.rotation)
  const translation = new Vector3(...value.position)
  const { levelId, selectedIds } = useViewer.getState().selection
  const level = sceneRegistry.nodes.get(levelId ?? '')
  const toWorld = (point: Vec3) => {
    const v = new Vector3(...point).applyEuler(rotation).add(translation)
    return level ? level.localToWorld(v) : v
  }
  const up = new Vector3(0, 1, 0)
  if (level) {
    level.updateWorldMatrix(true, false)
    up.transformDirection(level.matrixWorld)
  }
  const query = createSceneSurfaceQuery({ levelId, excludeIds: selectedIds })
  const aspect = current
    ? current.projectionMatrix.elements[5]! / current.projectionMatrix.elements[0]!
    : 1.6
  return { rotation, level, toWorld, up, query, aspect }
}

// Look along the longest run from the mounted side. The fixed pivot is the
// target, so rotating the sockets does not move the camera.
export function clipInspectionPose(value: LightSettings): CameraPose | undefined {
  if (value.fixture !== 'clip' || value.points.length < 2) return
  const lamps = makeLayout(value).bulbs
  if (!lamps.length) return
  // A covered middle can leave a single lamp next to a roof joint. Inspect
  // the longest continuous exposed run, keeping the pivot fixed as bulbs turn.
  const groups: (typeof lamps)[] = []
  for (const lamp of lamps) {
    const group = groups.at(-1)
    const prev = group?.at(-1)
    if (
      !group ||
      !prev ||
      lamp.station !== prev.station + 1 ||
      new Vector3(...prev.tangent).dot(new Vector3(...lamp.tangent)) < 0.7
    )
      groups.push([lamp])
    else group.push(lamp)
  }
  const { rotation, level, toWorld, up, query, aspect } = inspectionFrame(value)
  const box = value.asset ? layoutBounds(value) : undefined
  const extent = box ? Math.max(box.min.length(), box.max.length()) : 0
  const zoom = Math.max(1, extent / 0.18)
  let best: CameraPose | undefined
  let visible = -1
  for (const run of groups.sort((a, b) => b.length - a.length).slice(0, 4)) {
    const index = Math.floor(run.length / 2)
    const lamp = run[index]!
    const away = lamp.clip?.away ?? lamp.clipNormal
    if (!away) continue
    const normal = new Vector3(...away).applyEuler(rotation)
    if (level) normal.transformDirection(level.matrixWorld)
    const edge =
      lamp.clip?.support === 'edge' ||
      value.quickMount === 'eave' ||
      (!value.quickMount && value.clipMount)
    const center = toWorld(lamp.mount).addScaledVector(up, edge && !value.asset ? 0.1 : 0.01)
    const side = new Vector3().crossVectors(up, normal)
    const samples = run.slice(Math.max(0, index - 2), index + 3).map((b) => toWorld(b.mount))
    for (const sign of [1, -1]) {
      const eye = center
        .clone()
        .addScaledVector(normal, 0.56 * zoom + (zoom - 1) * 0.2)
        .addScaledVector(side, 0.53 * sign)
        .addScaledVector(up, value.asset ? 0.23 * zoom : edge ? 0.08 : 0.14)
      const pose: CameraPose = {
        projection: 'perspective',
        position: eye.toArray(),
        target: center.toArray(),
        viewWidth: 0.86 * zoom,
        fov: 36,
      }
      const metrics = assessInstallPose(pose, samples, clientWidth, aspect, query)
      if (metrics.visible === 1) return pose
      if (metrics.visible > visible) {
        visible = metrics.visible
        best = pose
      }
    }
  }
  return best
}
