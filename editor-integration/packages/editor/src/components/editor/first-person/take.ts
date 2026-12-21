import { type AnyNodeId, useInteractive, useScene } from '@pascal-app/core'
import { retainViewportFrames } from '@pascal-app/viewer'
import type { Group, Object3D, Vector3 } from 'three'
import { create } from 'zustand'
import { armView } from './arm-view'
import { viewAspect, type WalkthroughCamera } from './entry-view'
import type { PadView } from './pad'
import type { propSession } from './prop-actions'
import { compactPauses, TAKE_FPS } from './take-timing'
import { createTakeWriter, type TakeWriter } from '../../studio/video'
import { useWalker } from './walker-state'

export type TakeStatus = {
  phase: 'idle' | 'recording' | 'review' | 'exporting'
  seconds: number
  compact: number
  progress: number
  views: PadView[]
  message: string
}
const idle: TakeStatus = {
  views: [],
  phase: 'idle',
  seconds: 0,
  compact: 0,
  progress: 0,
  message: '',
}
export const useWalkTake = create<TakeStatus>(() => idle)

export function lensPose(camera: WalkthroughCamera) {
  return {
    position: camera.position.clone(),
    rotation: camera.quaternion.clone(),
    near: camera.near,
    fov: 'fov' in camera ? camera.fov : null,
    zoom: camera.zoom,
  }
}

function openings() {
  const { doors, windows, items } = useInteractive.getState()
  return { doors, windows, items }
}

type Sample = {
  time: number
  eye: ReturnType<typeof lensPose>
  shoulder: ReturnType<typeof lensPose>
  pose: Float32Array
  view: PadView
  activity: string
  busy: boolean
  hands: boolean
  openings: ReturnType<typeof openings>
  props: Map<Object3D, Vector3>
}

// The actor is local to the live controller. Sample its world anchor and the
// animated joints so switching output views never re-simulates input or physics.
function actorParts(model: Group) {
  const anchor = model.getObjectByName('WalkthroughActor')
  if (!anchor) return []
  const parts: Object3D[] = [model.parent!, model, anchor]
  anchor.traverse((o) => {
    if (o.type === 'Bone' || o.type === 'SkinnedMesh' || o.parent === anchor.children[0])
      parts.push(o)
  })
  return parts
}

function snapshot(parts: Object3D[]) {
  const pose = new Float32Array(parts.length * 11)
  parts.forEach((obj, i) => {
    const k = i * 11
    obj.position.toArray(pose, k)
    obj.quaternion.toArray(pose, k + 3)
    obj.scale.toArray(pose, k + 7)
    pose[k + 10] = Number(obj.visible)
  })
  return pose
}

function restore(parts: Object3D[], pose: Float32Array) {
  parts.forEach((obj, i) => {
    const k = i * 11
    obj.position.fromArray(pose, k)
    obj.quaternion.fromArray(pose, k + 3)
    obj.scale.fromArray(pose, k + 7)
    obj.visible = !!pose[k + 10]
  })
}

function setOpenings(next: Sample['openings']) {
  const previous = openings()
  if (
    previous.doors === next.doors &&
    previous.windows === next.windows &&
    previous.items === next.items
  )
    return
  useInteractive.setState(next)
  for (const kind of ['doors', 'windows'] as const) {
    for (const id of new Set([
      ...Object.keys(previous[kind]),
      ...Object.keys(next[kind]),
    ]) as Set<AnyNodeId>) {
      if (previous[kind][id] !== next[kind][id]) useScene.getState().markDirty(id)
    }
  }
}

// Only moved objects need a track. Earlier frames use their pre-pickup position.
const propStarts = new Map<Object3D, Vector3>()
function snapshotProps() {
  return new Map(Array.from(propStarts.keys(), (root) => [root, root.position.clone()] as const))
}
function restoreProps(positions: Map<Object3D, Vector3>) {
  for (const [root, start] of propStarts) {
    root.position.copy(positions.get(root) ?? start)
    root.updateMatrixWorld(true)
  }
}
let samples: Sample[] = []
let compact: Sample[] = []
let parts: Object3D[] = []
let start = 0
let aspect = 1
let activityUntil = 0
let playback:
  | {
      sample: Sample
      view: 'eye' | 'follow' | 'original'
      done?: () => void
      cancel: () => void
      restore: () => void
    }
  | undefined

export function resetTake() {
  playback?.cancel()
  playback?.restore()
  propStarts.clear()
  samples = []
  compact = []
  parts = []
  start = activityUntil = 0
  useWalkTake.setState(idle)
}

export function sampleTake(
  camera: WalkthroughCamera,
  eye: Sample['eye'],
  model: Group | null,
  action: string,
  props: ReturnType<typeof propSession>,
) {
  if (useWalkTake.getState().phase !== 'recording') return
  const now = performance.now()
  if (model && !parts.length) {
    parts = actorParts(model)
    if (!parts.length) return
  }
  if (!start) {
    start = now
    aspect = viewAspect(camera)
  }
  const time = Math.min(120, (now - start) / 1000)
  const last = samples.at(-1)
  if (last && Math.floor(last.time * TAKE_FPS) === Math.floor(time * TAKE_FPS)) return
  for (const [root, startPosition] of props.originals)
    if (!propStarts.has(root)) propStarts.set(root, startPosition)
  const state = openings()
  const actor = useWalker.getState()
  const view: PadView = model ? (actor.follow ? 'follow' : 'eye') : 'drone'
  const activity =
    view + '-' + actor.index + '-' + actor.seated + '-' + action + '-' + (props.held?.id ?? '')
  if (
    last &&
    (activity !== last.activity ||
      state.doors !== last.openings.doors ||
      state.windows !== last.openings.windows ||
      state.items !== last.openings.items)
  )
    activityUntil = time + 0.8
  samples.push({
    eye,
    view,
    shoulder: model ? lensPose(camera) : eye,
    pose: model ? snapshot(parts) : new Float32Array(0),
    openings: state,
    props: snapshotProps(),
    time,
    activity,
    busy: time < activityUntil || !!props.gesture,
    hands: !!props.gesture || !!props.held,
  })
  if (!last || Math.floor(last.time) !== Math.floor(time))
    useWalkTake.setState({ seconds: Math.floor(time) })
  if (time >= 120) stopTake()
}

function stopTake() {
  if (samples.length < 2) {
    resetTake()
    useWalkTake.setState({ message: '请等人偶加载后再录制一段' })
    return
  }
  compact = compactPauses(samples)
  useWalkTake.setState({
    phase: 'review',
    views: [...new Set(samples.map((s) => s.view))],
    seconds: samples.at(-1)!.time,
    compact: compact.at(-1)!.time,
  })
}

export function prepareTakeFrame() {
  if (playback) setOpenings(playback.sample.openings)
}

export function applyTakeFrame(camera: WalkthroughCamera) {
  if (!playback) return
  const { sample, view } = playback
  const follow =
    sample.view !== 'drone' && (view === 'original' ? sample.view === 'follow' : view === 'follow')
  const lens = follow ? sample.shoulder : sample.eye
  camera.position.copy(lens.position)
  camera.quaternion.copy(lens.rotation)
  camera.near = lens.near
  if ('fov' in camera && lens.fov !== null) camera.fov = lens.fov
  camera.zoom = lens.zoom
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  if (sample.pose.length) restore(parts, sample.pose)
  restoreProps(sample.props)
  // The shoulder pose may also hide the actor when backed into a corner.
  if (parts[1]) {
    armView(parts[1], !follow && sample.hands)
    if (!follow) parts[1].visible = sample.hands && sample.view !== 'drone'
  }
}

export function finishTakeFrame() {
  if (!playback?.done) return
  const done = playback.done
  playback.done = undefined
  done()
}

export type TakeCommand =
  | 'start'
  | 'stop'
  | 'clear'
  | 'cancel'
  | 'eye'
  | 'follow'
  | 'eye-short'
  | 'follow-short'
  | 'original'
  | 'original-short'

export function takeCommand(command: TakeCommand, writer = createTakeWriter) {
  const { phase } = useWalkTake.getState()
  if (command === 'cancel') {
    playback?.cancel()
    return
  }
  if (phase === 'exporting') return
  if (command === 'clear') resetTake()
  if (command === 'start' && phase === 'idle') {
    resetTake()
    useWalkTake.setState({ phase: 'recording' })
  }
  if (command === 'stop' && phase === 'recording') stopTake()
  if (
    phase === 'review' &&
    ['eye', 'follow', 'eye-short', 'follow-short', 'original', 'original-short'].includes(command)
  ) {
    void exportTake(
      command.endsWith('-short') ? compact : samples,
      command.startsWith('original') ? 'original' : command.startsWith('follow') ? 'follow' : 'eye',
      writer,
    )
  }
}

let liveCamera: WalkthroughCamera | undefined
let liveCanvas: HTMLCanvasElement | undefined
export function bindTakeSurface(camera: WalkthroughCamera, canvas: HTMLCanvasElement) {
  liveCamera = camera
  liveCanvas = canvas
  let release: (() => void) | undefined
  function sync({ phase }: TakeStatus) {
    if (phase === 'recording' || phase === 'exporting') {
      release ??= retainViewportFrames()
    } else {
      release?.()
      release = undefined
    }
  }
  const unsubscribe = useWalkTake.subscribe(sync)
  sync(useWalkTake.getState())
  return () => {
    unsubscribe()
    release?.()
    resetTake()
    liveCamera = undefined
    liveCanvas = undefined
  }
}

async function exportTake(
  track: Sample[],
  view: 'original' | 'eye' | 'follow',
  createWriter: typeof createTakeWriter,
) {
  const camera = liveCamera,
    canvas = liveCanvas
  if (!camera || !canvas || !track.length) return
  const original = {
    pose: snapshot(parts),
    props: snapshotProps(),
    state: openings(),
    lens: lensPose(camera),
  }
  const width = aspect >= 1 ? 1280 : Math.max(2, Math.round(640 * aspect) * 2)
  const height = aspect >= 1 ? Math.max(2, Math.round(640 / aspect) * 2) : 1280
  const total = Math.max(1, Math.ceil(track.at(-1)!.time * TAKE_FPS))
  let writer: TakeWriter | undefined
  let cancelled = false
  let message = ''
  const job = {
    sample: track[0]!,
    view,
    restore: () => {
      playback = undefined
      restore(parts, original.pose)
      if (parts[1]) armView(parts[1], false)
      restoreProps(original.props)
      setOpenings(original.state)
      camera.position.copy(original.lens.position)
      camera.quaternion.copy(original.lens.rotation)
      if ('fov' in camera && original.lens.fov !== null) camera.fov = original.lens.fov
      camera.zoom = original.lens.zoom
      camera.near = original.lens.near
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld(true)
    },
    done: undefined as (() => void) | undefined,
    cancel: () => {
      cancelled = true
      job.done?.()
      writer?.cancel()
    },
  }
  playback = job
  useWalkTake.setState({ phase: 'exporting', progress: 0, message: '' })
  try {
    writer = await createWriter({ width, height, view })
    let cursor = 0
    for (let i = 0; i < total && !cancelled; i++) {
      const t = i / TAKE_FPS
      while (cursor + 1 < track.length && track[cursor + 1]!.time <= t) cursor++
      const a = track[cursor]!,
        b = track[cursor + 1] ?? a
      job.sample = t - a.time <= b.time - t ? a : b
      await new Promise<void>((resolve) => {
        job.done = resolve
      })
      if (cancelled) break
      await writer.add(canvas)
      if (i % 5 === 0) useWalkTake.setState({ progress: Math.round(((i + 1) * 100) / total) })
    }
    if (!cancelled) {
      await writer.finish()
      message = '已导出到电脑'
    }
  } catch (err) {
    if (!cancelled) {
      console.error('Walkthrough export', err)
      message = '导出失败，请检查连接和电脑 H.264 支持'
    }
    writer?.cancel()
  } finally {
    if (cancelled) writer?.cancel()
    if (playback === job) {
      job.restore()
      if (useWalkTake.getState().phase === 'exporting')
        useWalkTake.setState({ phase: 'review', message })
    }
  }
}
