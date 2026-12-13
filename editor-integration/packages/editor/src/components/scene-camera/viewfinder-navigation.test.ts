import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  CameraMotionPose,
  getEffectiveNode,
  SceneCameraNode,
  SiteNode,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import { createSourceCameraRig, useViewer } from '@pascal-app/viewer'
import { Matrix4, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { runRedo, runUndo } from '../../lib/history'
import useInteractionScope from '../../store/use-interaction-scope'
import { useSceneAnimation } from '../scene-animation/store'
import { useObjectMotion } from './motion-object-store'
import { bindRigKeyboard, type RigGesture } from './rig-keyboard'
import { rigSelectionTransform } from './rig-selection-transform'
import { rigPose, rigSnapshot, selectRigControl, useRigEditor } from './rig-state'
import { rigViewfinderRect, rigViewfinderSurface } from './rig-viewfinder-surface'
import { registerRigWidgetDrag } from './rig-widget-drag'
import { useCameraStudio } from './store'
import {
  bindViewfinderWheel,
  canNavigateViewfinder,
  startViewfinderNavigation,
} from './viewfinder-navigation'
import { createFreeViewfinderEdit } from './viewfinder-navigation-math'

const saved = {
  window: globalThis.window,
  element: globalThis.HTMLElement,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  scene: useScene.getState(),
  live: useLiveNodeOverrides.getState(),
  temporal: useScene.temporal.getState(),
  interaction: useInteractionScope.getState(),
  animation: useSceneAnimation.getState(),
  studio: useCameraStudio.getState(),
  rig: useRigEditor.getState(),
  viewer: useViewer.getState(),
  object: useObjectMotion.getState(),
}
let cleanup: (() => void)[] = []
beforeEach(() => {
  globalThis.window = new EventTarget() as Window & typeof globalThis
  globalThis.HTMLElement = class extends EventTarget {} as typeof HTMLElement
  globalThis.requestAnimationFrame = () => 0
  globalThis.cancelAnimationFrame = () => {}
  useInteractionScope.getState().end()
})
afterEach(() => {
  for (const release of cleanup.reverse()) release()
  cleanup = []
  useLiveNodeOverrides.setState(saved.live, true)
  useScene.setState(saved.scene, true)
  useSceneAnimation.setState(saved.animation, true)
  useCameraStudio.setState(saved.studio, true)
  useRigEditor.setState(saved.rig, true)
  useViewer.setState(saved.viewer, true)
  useObjectMotion.setState(saved.object, true)
  useInteractionScope.getState().end()
  useInteractionScope.setState(saved.interaction, true)
  useScene.temporal.setState(saved.temporal, true)
  globalThis.window = saved.window
  globalThis.HTMLElement = saved.element
  globalThis.requestAnimationFrame = saved.requestAnimationFrame
  globalThis.cancelAnimationFrame = saved.cancelAnimationFrame
})
function setup(type?: 'dolly' | 'crane' | '2d') {
  const pose = CameraMotionPose.parse({
    position: [0, 2, 10],
    rotation: [0, 0, 0],
    verticalFov: 42,
    orthographicHeight: 10,
    orbitDistance: 10,
  })
  const site = SiteNode.parse({})
  const node = SceneCameraNode.parse({
    ...pose,
    rig: type ? createSourceCameraRig(type, pose) : null,
    parentId: site.id,
  })
  site.children = [node.id]
  useScene.setState({
    nodes: { [site.id]: site, [node.id]: node },
    rootNodeIds: [site.id],
    readOnly: false,
  })
  useSceneAnimation.setState({
    open: false,
    playing: false,
    exporting: false,
    previewing: false,
    cameraView: false,
    pickingRigAim: false,
    pickingAnchor: null,
    lockedIds: [],
  })
  const canvas = Object.assign(new EventTarget(), {
    width: 640,
    height: 360,
    hasAttribute: () => true,
    focus: () => {},
    getBoundingClientRect: () => ({ left: 40, top: 50, width: 640, height: 360 }) as DOMRect,
  }) as unknown as HTMLCanvasElement
  useCameraStudio.setState({
    open: true,
    minimized: false,
    activeId: node.id,
    canvas,
    ready: true,
    error: null,
    pickingFocus: false,
  })
  useViewer.setState({ inputDragging: false })
  useRigEditor.setState({ poseCameraId: type ? node.id : null })
  useScene.temporal.getState().clear()
  return { node, canvas }
}
function event(type: string, values: object = {}) {
  const e = new Event(type, { cancelable: true })
  Object.assign(e, { pointerId: 1, button: 0, clientX: 460, clientY: 250, ...values })
  window.dispatchEvent(e)
  return e
}
function press(f: ReturnType<typeof setup>, button = 0, values: Partial<PointerEvent> = {}) {
  const e = Object.assign(new Event('pointerdown', { cancelable: true }), {
    pointerId: 1,
    button,
    clientX: 400,
    clientY: 230,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...values,
  }) as PointerEvent
  Object.defineProperty(e, 'target', { value: f.canvas })
  const release = startViewfinderNavigation(f.node, f.canvas, e)
  if (release) cleanup.push(release)
  return release
}
function wheel(f: ReturnType<typeof setup>) {
  const e = new Event('wheel', { cancelable: true })
  Object.assign(e, { clientX: 400, clientY: 230, deltaY: -60, deltaMode: 0 })
  f.canvas.dispatchEvent(e)
  return e
}

for (const button of [0, 1, 2])
  test(`free camera pointer ${button} keeps one commit and undo`, () => {
    const f = setup()
    expect(press(f, button)).not.toBeNull()
    event('pointermove')
    expect(useLiveNodeOverrides.getState().get(f.node.id)?.position).not.toEqual(f.node.position)
    expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
    event('pointerup', { button })
    expect(useScene.temporal.getState().pastStates).toHaveLength(1)
    useScene.temporal.getState().undo()
    expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
  })
for (const end of ['Escape', 'blur', 'collapse', 'lock'])
  test(`free camera ${end} restores the preview without commit`, () => {
    const f = setup()
    press(f)
    event('pointermove')
    if (end === 'Escape') event('keydown', { key: 'Escape' })
    else if (end === 'blur') event('blur')
    else if (end === 'collapse') useCameraStudio.setState({ minimized: true })
    else useSceneAnimation.setState({ lockedIds: [f.node.id] })
    expect(useLiveNodeOverrides.getState().get(f.node.id)).toBeUndefined()
    expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
    expect(useInteractionScope.getState().scope.kind).toBe('idle')
  })
test('free camera wheel and orthographic height remain independent of rig tools', () => {
  const f = setup()
  const binding = bindViewfinderWheel(f.canvas, () => f.node)
  cleanup.push(binding.dispose)
  expect(wheel(f).defaultPrevented).toBe(true)
  expect(useLiveNodeOverrides.getState().get(f.node.id)?.orbitDistance).toBeLessThan(
    f.node.orbitDistance,
  )
  binding.finish(false)
  expect(useLiveNodeOverrides.getState().get(f.node.id)).toBeUndefined()
  const node = { ...f.node, projection: 'orthographic' as const }
  const edit = createFreeViewfinderEdit(
    node,
    CameraMotionPose.parse(node),
    new Matrix4(),
    16 / 9,
    'dolly',
  )!
  expect(edit(0, -0.1).orthographicHeight).toBeCloseTo(node.orthographicHeight * Math.exp(-0.3))
})
test('letterbox margins and read-only cameras reject navigation', () => {
  const f = setup()
  f.canvas.getBoundingClientRect = () => ({ left: 40, top: 50, width: 640, height: 640 }) as DOMRect
  const e = { button: 0, pointerId: 1, clientX: 100, clientY: 60 } as PointerEvent
  expect(startViewfinderNavigation(f.node, f.canvas, e)).toBeNull()
  useScene.setState({ readOnly: true })
  expect(press(f)).toBeNull()
})

function bindSource(f: ReturnType<typeof setup>, selected: string[], mode: RigGesture['mode']) {
  const active = selected.at(-1)!
  useRigEditor.setState({
    control: active,
    selectedControls: selected,
    selectionCameraId: f.node.id,
    mode,
    pivot: 'MEDIAN_POINT',
    cursor: [0, 0, 0],
  })
  const rig = rigPose(f.node).rig!,
    data = rigSnapshot(f.node)!
  const selection = rigSelectionTransform(
    rig,
    data,
    selected,
    active,
    mode,
    'MEDIAN_POINT',
    new Vector3(),
    new Matrix4().fromArray(rig.native!.placement),
  )
  const observer = new PerspectiveCamera(50, 1, 0.1, 1000)
  observer.position.set(20, 10, 20)
  observer.lookAt(0, 0, 0)
  observer.updateMatrixWorld()
  const object = new Object3D(),
    scene = new Scene()
  object.position.copy(selection.center)
  scene.add(object)
  scene.updateMatrixWorld(true)
  const initial = object.clone()
  const mainCanvas = Object.assign(new EventTarget(), {
    style: { touchAction: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
  }) as unknown as HTMLCanvasElement
  const controls = new TransformControls(observer, mainCanvas)
  controls.disconnect()
  controls.attach(object)
  controls.setMode(mode)
  let gesture: RigGesture | null = null,
    result = rig,
    commits = 0
  const binding = bindRigKeyboard(
    controls,
    mainCanvas,
    (mode) => {
      controls.setMode(mode)
      return true
    },
    () => {
      result = rig
      object.copy(initial)
      controls.dragging = false
    },
    (value) => {
      gesture = value
    },
    undefined,
    () => rigViewfinderSurface(f.node, f.canvas),
  )
  controls.addEventListener('objectChange', () => {
    result = selection.apply(
      object.position.clone().sub(initial.position),
      binding.transformMatrix(),
      binding.rotationInput(),
      result,
    )
  })
  controls.addEventListener('mouseUp', () => commits++)
  const unregister = registerRigWidgetDrag(f.canvas, {
    control: active,
    mode: () => mode,
    start: binding.startDrag,
  })
  cleanup.push(() => {
    binding()
    unregister()
    controls.dispose()
  })
  return {
    binding,
    controls,
    observer,
    get result() {
      return result
    },
    get gesture() {
      return gesture
    },
    get commits() {
      return commits
    },
  }
}
for (const type of ['dolly', 'crane', '2d'] as const)
  for (const mode of ['translate', 'rotate', 'scale'] as const)
    test(`${type} viewfinder drag uses selected Aim and ${mode}, preserving the active tool`, async () => {
      const f = setup(type),
        h = bindSource(f, ['Aim'], mode),
        before = rigPose(f.node).rig!
      expect(press(f)).not.toBeNull()
      await Promise.resolve()
      event('pointermove')
      expect(h.gesture?.mode).toBe(mode)
      expect(useRigEditor.getState()).toMatchObject({
        control: 'Aim',
        mode,
        selectedControls: ['Aim'],
      })
      expect(h.result.native!.bones.Camera).toEqual(before.native!.bones.Camera)
      if (type !== '2d' || mode === 'translate')
        expect(h.result.native!.bones.Aim).not.toEqual(before.native!.bones.Aim)
      else expect(h.result.native!.bones.Aim).toEqual(before.native!.bones.Aim)
      event('pointerup')
      expect(h.commits).toBe(1)
      expect(h.controls.camera).toBe(h.observer)
      expect(h.controls.getMode()).toBe(mode)
    })
test('preview source gesture shares constraints and cancels both selected bones', async () => {
  const f = setup('dolly'),
    h = bindSource(f, ['Camera', 'Aim'], 'translate'),
    before = rigPose(f.node).rig!
  press(f)
  await Promise.resolve()
  event('pointermove')
  event('keydown', { key: 'x' })
  event('keydown', { key: '2' })
  expect(h.gesture?.axis).toBe('X')
  expect(h.result.native!.bones.Camera!.location).not.toEqual(before.native!.bones.Camera!.location)
  expect(h.result.native!.bones.Aim!.location).not.toEqual(before.native!.bones.Aim!.location)
  event('keydown', { key: 'Escape' })
  expect(h.result).toEqual(before)
  event('pointerup')
  expect(h.commits).toBe(0)
})
test('preview surface becoming invalid cancels the source gesture and restores observer', async () => {
  const f = setup('dolly'),
    h = bindSource(f, ['Aim'], 'translate'),
    before = rigPose(f.node).rig!
  press(f)
  await Promise.resolve()
  event('pointermove')
  useCameraStudio.setState({ minimized: true })
  h.binding.validateSurface()
  expect(h.gesture).toBeNull()
  expect(h.result).toEqual(before)
  expect(h.controls.camera).toBe(h.observer)
})
test('right, middle and wheel cannot bypass source selection or move Camera', () => {
  const f = setup('dolly')
  useRigEditor.setState({ control: 'Aim', mode: 'rotate' })
  expect(press(f, 1)).toBeNull()
  expect(press(f, 2)).toBeNull()
  const binding = bindViewfinderWheel(f.canvas, () => f.node)
  cleanup.push(binding.dispose)
  wheel(f)
  expect(useLiveNodeOverrides.getState().get(f.node.id)).toBeUndefined()
  expect(useRigEditor.getState()).toMatchObject({ control: 'Aim', mode: 'rotate' })
  expect(
    createFreeViewfinderEdit(f.node, rigPose(f.node), new Matrix4(), 16 / 9, 'orbit'),
  ).toBeNull()
})
test('source input rectangle excludes letterbox margins', () => {
  const f = setup('dolly')
  f.canvas.getBoundingClientRect = () => ({ left: 40, top: 50, width: 640, height: 640 }) as DOMRect
  expect(rigViewfinderRect(f.canvas)).toMatchObject({ left: 40, top: 190, width: 640, height: 360 })
})

test('clicking the clean viewfinder preserves the pose control selected in the main scene', () => {
  const f = setup('dolly'),
    h = bindSource(f, ['Aim'], 'translate')
  expect(press(f)).not.toBeNull()
  event('pointerup', { clientX: 400, clientY: 230 })
  expect(useRigEditor.getState().selectedControls).toEqual(['Aim'])
  expect(useViewer.getState().inputDragging).toBe(false)
  expect(h.commits).toBe(0)
})

test('viewfinder cannot start a pose drag before a control is selected', () => {
  const f = setup('dolly')
  useRigEditor.setState({ selectionCameraId: f.node.id, selectedControls: [] })
  expect(press(f)).toBeNull()
  expect(useViewer.getState().inputDragging).toBe(false)
})

test('closing the viewfinder cancels a pending pose drag before it moves a control', () => {
  const f = setup('dolly'),
    h = bindSource(f, ['Aim'], 'translate')
  expect(press(f)).not.toBeNull()
  useCameraStudio.setState({ minimized: true })
  event('pointermove')
  event('pointerup')
  expect(useRigEditor.getState().selectedControls).toEqual(['Aim'])
  expect(useViewer.getState().inputDragging).toBe(false)
  expect(h.gesture).toBeNull()
  expect(h.commits).toBe(0)
})

test('Object rig navigation accepts the ordinary canvas without source hit targets or pose selection', () => {
  const f = setup('crane')
  useRigEditor.setState({
    poseCameraId: null,
    control: '',
    selectedControls: [],
    selectionCameraId: f.node.id,
  })
  expect(canNavigateViewfinder(f.node, f.canvas)).toBe(true)
  const first = press(f)
  expect(first).not.toBeNull()
  expect(useViewer.getState().inputDragging).toBe(true)
  expect(useRigEditor.getState().selectedControls).toEqual([])
  first!()
  useRigEditor.setState({ poseCameraId: 'other-camera' })
  expect(canNavigateViewfinder(f.node, f.canvas)).toBe(true)
  const second = press(f)
  expect(second).not.toBeNull()
  second!()
  useCameraStudio.setState({ activeId: 'other-camera' })
  expect(canNavigateViewfinder(f.node, f.canvas)).toBe(false)
  useCameraStudio.setState({ activeId: f.node.id })
  selectRigControl(
    f.node.id,
    rigSnapshot(f.node)!.widgets.map((w) => w.name),
    'Aim',
  )
  expect(canNavigateViewfinder(f.node, f.canvas)).toBe(true)
})

for (const type of ['dolly', 'crane', '2d'] as const)
  for (const button of [0, 1, 2])
    test(`${type} Object preview pointer ${button} edits only camera body with one Undo and Redo`, () => {
      const f = setup(type),
        originalAim = rigSnapshot(f.node)!.widgets.find(
          (widget) => widget.name === 'Aim',
        )!.boneMatrix
      useRigEditor.setState({
        poseCameraId: null,
        control: 'Aim',
        selectedControls: ['Aim'],
        selectionCameraId: f.node.id,
        mode: 'scale',
      })
      useCameraStudio.setState({ transformMode: 'rotate' })
      expect(press(f, button)).not.toBeNull()
      event('pointermove')
      const preview = useLiveNodeOverrides.getState().get(f.node.id)?.rig as SceneCameraNode['rig']
      expect(preview?.native?.cameraOffsetMatrix).toBeDefined()
      expect(preview?.native?.cameraOffsetMatrix).not.toEqual(
        f.node.rig!.native!.cameraOffsetMatrix,
      )
      expect(preview?.native?.placement).toEqual(f.node.rig!.native!.placement)
      expect(preview?.native?.objectTransform).toEqual(f.node.rig!.native!.objectTransform)
      expect(preview?.native?.bones).toEqual(f.node.rig!.native!.bones)
      expect(preview?.target).toEqual(f.node.rig!.target)
      expect(preview?.focus).toEqual(f.node.rig!.focus)
      expect(
        rigSnapshot(f.node)!.widgets.find((widget) => widget.name === 'Aim')!.boneMatrix,
      ).toEqual(originalAim)
      expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
      expect(useRigEditor.getState()).toMatchObject({
        poseCameraId: null,
        control: 'Aim',
        mode: 'scale',
      })
      const observed: (number[] | undefined)[] = [],
        sample = () => {
          const current = useScene.getState().nodes[f.node.id] as SceneCameraNode
          observed.push(getEffectiveNode(current).rig?.native?.cameraOffsetMatrix)
        },
        releaseScene = useScene.subscribe(sample),
        releaseLive = useLiveNodeOverrides.subscribe(sample)
      try {
        event('pointerup', { button })
      } finally {
        releaseScene()
        releaseLive()
      }
      const committed = useScene.getState().nodes[f.node.id] as SceneCameraNode
      expect(observed.length).toBeGreaterThan(0)
      for (const offset of observed) expect(offset).toEqual(preview!.native!.cameraOffsetMatrix)
      expect(committed.rig?.native?.cameraOffsetMatrix).toEqual(preview!.native!.cameraOffsetMatrix)
      expect(committed.rig?.native?.placement).toEqual(f.node.rig!.native!.placement)
      expect(committed.rig?.native?.objectTransform).toEqual(f.node.rig!.native!.objectTransform)
      expect(committed.rig?.native?.bones).toEqual(f.node.rig!.native!.bones)
      expect(committed.rig?.target).toEqual(f.node.rig!.target)
      expect(committed.rig?.focus).toEqual(f.node.rig!.focus)
      expect(
        rigSnapshot(committed)!.widgets.find((widget) => widget.name === 'Aim')!.boneMatrix,
      ).toEqual(originalAim)
      expect(useScene.temporal.getState().pastStates).toHaveLength(1)
      expect(useViewer.getState().inputDragging).toBe(false)
      expect(useInteractionScope.getState().scope.kind).toBe('idle')
      expect(runUndo().kind).toBe('applied')
      expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
      expect(runRedo().kind).toBe('applied')
      expect(useScene.getState().nodes[f.node.id]).toEqual(committed)
    })

for (const end of ['Escape', 'Pose mode', 'collapse', 'lock', 'blur'] as const)
  test(`Object preview ${end} cancels the camera body preview without writing bones or history`, () => {
    const f = setup('dolly')
    useRigEditor.setState({ poseCameraId: null })
    expect(press(f, 2)).not.toBeNull()
    event('pointermove')
    expect(useLiveNodeOverrides.getState().get(f.node.id)?.rig).toBeDefined()
    if (end === 'Escape') event('keydown', { key: 'Escape' })
    else if (end === 'Pose mode') useRigEditor.setState({ poseCameraId: f.node.id })
    else if (end === 'collapse') useCameraStudio.setState({ minimized: true })
    else if (end === 'lock') useSceneAnimation.setState({ lockedIds: [f.node.id] })
    else event('blur')
    expect(useLiveNodeOverrides.getState().get(f.node.id)).toBeUndefined()
    expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
    expect(useScene.temporal.getState().pastStates).toHaveLength(0)
    expect(useViewer.getState().inputDragging).toBe(false)
    expect(useInteractionScope.getState().scope.kind).toBe('idle')
    event('pointerup', { button: 2 })
    expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
  })

test('Object viewfinder click without movement creates no undo and wheel commits only camera body once', () => {
  const f = setup('crane')
  useRigEditor.setState({ poseCameraId: null })
  press(f)
  event('pointerup', { clientX: 400, clientY: 230 })
  expect(useScene.temporal.getState().pastStates).toHaveLength(0)
  const binding = bindViewfinderWheel(f.canvas, () => f.node)
  cleanup.push(binding.dispose)
  wheel(f)
  wheel(f)
  const preview = useLiveNodeOverrides.getState().get(f.node.id)?.rig as SceneCameraNode['rig']
  expect(preview?.native?.cameraOffsetMatrix).toBeDefined()
  expect(preview?.native?.placement).toEqual(f.node.rig!.native!.placement)
  expect(preview?.native?.objectTransform).toEqual(f.node.rig!.native!.objectTransform)
  expect(preview?.native?.bones).toEqual(f.node.rig!.native!.bones)
  expect(preview?.target).toEqual(f.node.rig!.target)
  expect(preview?.focus).toEqual(f.node.rig!.focus)
  binding.finish(true)
  expect(useScene.temporal.getState().pastStates).toHaveLength(1)
  const committed = useScene.getState().nodes[f.node.id] as SceneCameraNode
  expect(committed.rig?.native?.cameraOffsetMatrix).toEqual(preview!.native!.cameraOffsetMatrix)
  expect(committed.rig?.native?.placement).toEqual(f.node.rig!.native!.placement)
  expect(committed.rig?.native?.bones).toEqual(f.node.rig!.native!.bones)
  expect(runUndo().kind).toBe('applied')
  expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
})

function objectViewfinder(timeline = false) {
  const f = setup('dolly')
  useRigEditor.setState({ poseCameraId: null })
  if (timeline) {
    useSceneAnimation.setState({
      open: true,
      cameraId: f.node.id,
      workspace: 'shot',
      time: 0,
      draft: null,
    })
    useCameraStudio.setState({
      open: false,
      viewfinderId: f.node.id,
      viewfinderCanvas: f.canvas,
      viewfinderCollapsed: false,
    })
  }
  return f
}

for (const timeline of [false, true])
  for (const button of [0, 1, 2]) {
    test(`${timeline ? 'timeline' : 'scene'} Object pointer ${button} returning to origin creates no undo or offset`, () => {
      const f = objectViewfinder(timeline),
        originalNodes = structuredClone(useScene.getState().nodes)
      expect(press(f, button)).not.toBeNull()
      event('pointermove')
      expect(rigPose(f.node).rig?.native?.cameraOffsetMatrix).toBeDefined()
      event('pointermove', { clientX: 400, clientY: 230 })
      event('pointerup', { button, clientX: 400, clientY: 230 })
      expect(useScene.getState().nodes).toEqual(originalNodes)
      expect(useLiveNodeOverrides.getState().get(f.node.id)?.rig).toBeUndefined()
      expect(useSceneAnimation.getState().draft).toBeNull()
      expect(useScene.temporal.getState().pastStates).toHaveLength(0)
      expect(useViewer.getState().inputDragging).toBe(false)
      expect(useInteractionScope.getState().scope.kind).toBe('idle')
    })

    test(`${timeline ? 'timeline' : 'scene'} singular Object placement pointer ${button} creates no history`, () => {
      const f = objectViewfinder(timeline)
      f.node.rig!.native!.placement = new Matrix4().makeScale(0, 0, 0).toArray()
      const originalNodes = structuredClone(useScene.getState().nodes)
      press(f, button)
      event('pointermove')
      event('pointerup', { button })
      expect(useScene.getState().nodes).toEqual(originalNodes)
      expect(useLiveNodeOverrides.getState().get(f.node.id)?.rig).toBeUndefined()
      expect(useSceneAnimation.getState().draft).toBeNull()
      expect(useScene.temporal.getState().pastStates).toHaveLength(0)
      expect(useViewer.getState().inputDragging).toBe(false)
      expect(useInteractionScope.getState().scope.kind).toBe('idle')
    })
  }

test('entering Pose mode cancels an active Object wheel edit before source widgets take ownership', () => {
  const f = setup('dolly')
  useRigEditor.setState({ poseCameraId: null })
  const binding = bindViewfinderWheel(f.canvas, () => f.node)
  cleanup.push(binding.dispose)
  wheel(f)
  expect(useLiveNodeOverrides.getState().get(f.node.id)?.rig).toBeDefined()
  useRigEditor.setState({ poseCameraId: f.node.id })
  expect(useLiveNodeOverrides.getState().get(f.node.id)).toBeUndefined()
  binding.finish(true)
  expect(useScene.temporal.getState().pastStates).toHaveLength(0)
  expect(useScene.getState().nodes[f.node.id]).toEqual(f.node)
})
