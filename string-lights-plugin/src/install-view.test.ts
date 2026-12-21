import { expect, test } from 'bun:test'
import { type CameraPose, emitter, LevelNode, sceneRegistry, useScene } from '@pascal-app/core'
import { RoofNode, RoofSegmentNode, WallNode } from '@pascal-app/core/schema'
import { useViewer } from '@pascal-app/viewer'
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Vector3,
} from 'three'
import { defaultBoundary, roofEdge } from './boundary-layout'
import {
  applyLightView,
  assessInstallPose,
  clipInspectionPose,
  fitVisibleInstallation,
  frameInstallation,
  setInstallCamera,
  switchInstallView,
  useInstallViews,
} from './install-view'
import { previewHost } from './quick-install'
import { LightSettings } from './schema'
import { useLightDraft } from './store'

test('camera scores distinguish hidden supports, collapsed handles and out-of-frame points', () => {
  const front: CameraPose = {
    projection: 'orthographic',
    position: [0, 1, 10],
    target: [0, 1, 0],
    viewWidth: 8,
  }
  const points = [new Vector3(-2, 1, 0), new Vector3(2, 1, 0)]
  const clear = assessInstallPose(front, points, 800, 1, () => false)
  expect(clear.visible).toBe(1)
  expect(
    assessInstallPose({ ...front, position: [10, 1, 0] }, points, 800, 1, () => false).separated,
  ).toBe(0.5)
  const half = assessInstallPose(
    front,
    points,
    800,
    1,
    (ray, distance) => ray.origin.x > 0 && distance > 9,
  )
  expect(half.visible).toBe(0.5)
  expect(half.score).toBeLessThan(clear.score)
  expect(assessInstallPose({ ...front, viewWidth: 3 }, points, 800, 1, () => false).visible).toBe(0)
  expect(
    assessInstallPose({ ...front, position: [10, 1, 0] }, points, 800, 1, () => false).score,
  ).toBeLessThan(clear.score)
})

test('selecting an opening before the canvas mounts queues framing once and respects lock and original orbit target', () => {
  const host = new Mesh(new BoxGeometry(4, 2, 0.2), new MeshBasicMaterial())
  const camera = new OrthographicCamera(-12, 12, 9, -9, 0.01, 1000)
  camera.position.set(6, 8, 10)
  const focus = new Vector3(-1, 1, 0)
  camera.lookAt(focus)
  camera.updateMatrixWorld()
  const initial = useLightDraft.getState()
  const poses: CameraPose[] = []
  const id = 'window_testframe'
  const collect = (p: CameraPose) => poses.push(p)
  emitter.on('camera-controls:apply-pose', collect)
  sceneRegistry.nodes.set(id, host)
  try {
    useLightDraft.setState({
      quick: 'auto',
      automatic: id,
      points: [
        [-2, 1, 0],
        [2, 1, 0],
      ],
      lockedView: false,
    })
    frameInstallation(id, undefined, 'front')
    expect(poses.length).toBe(0)
    setInstallCamera(camera, { getTarget: (out) => out.copy(focus) })
    expect(poses.length).toBe(1)
    expect(useInstallViews.getState().choices[0]?.mode).toBe('front')
    setInstallCamera(camera)
    expect(poses.length).toBe(1)
    switchInstallView('restore')
    expect(poses.at(-1)?.target).toEqual(focus.toArray())
    expect(poses.at(-1)?.viewWidth).toBeCloseTo(24)
    useLightDraft.setState({ lockedView: true })
    frameInstallation(id, undefined, 'top')
    expect(poses.length).toBe(2)
    switchInstallView('top')
    expect(poses.length).toBe(3)
  } finally {
    useLightDraft.setState(initial)
    setInstallCamera()
    emitter.off('camera-controls:apply-pose', collect)
    sceneRegistry.nodes.delete(id)
    host.geometry.dispose()
    host.material.dispose()
  }
})

test('returning from a detail refits clipped supports, respecting zoom, lock and restore', () => {
  const initial = useLightDraft.getState()
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.01, 100)
  camera.position.set(0, 10, 0.01)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const poses: CameraPose[] = []
  const capture = (p: CameraPose) => poses.push(p)
  emitter.on('camera-controls:apply-pose', capture)
  try {
    useLightDraft.setState({
      quick: 'auto',
      automatic: 'roof_test',
      lockedView: false,
      points: [
        [-1, 0, 0],
        [1, 0, 0],
      ],
    })
    setInstallCamera(camera, { getTarget: (out) => out.set(0, 0, 0) })
    switchInstallView('top')
    fitVisibleInstallation(800)
    expect(poses).toHaveLength(1)
    useLightDraft.setState({
      points: [
        [-6, 0, 0],
        [6, 0, 0],
      ],
      lockedView: true,
    })
    fitVisibleInstallation()
    expect(poses).toHaveLength(1)
    useLightDraft.setState({ lockedView: false })
    fitVisibleInstallation()
    expect(poses).toHaveLength(2)
    expect(poses[1]!.viewWidth).toBeGreaterThan(12)
    switchInstallView('restore')
    fitVisibleInstallation()
    expect(poses).toHaveLength(3)
    expect(poses[2]!.viewWidth).toBeCloseTo(4)
  } finally {
    useLightDraft.setState(initial)
    setInstallCamera()
    emitter.off('camera-controls:apply-pose', capture)
  }
})

test('roof comparison frames both tiers in one oblique view, while a locked camera is left alone', () => {
  const level = LevelNode.parse({ level: 0 })
  const roof = RoofNode.parse({ parentId: level.id })
  const main = RoofSegmentNode.parse({
    parentId: roof.id,
    width: 6,
    depth: 4,
    roofType: 'flat',
    wallHeight: 0.5,
  })
  const top = RoofSegmentNode.parse({
    ...main,
    id: undefined,
    width: 3,
    depth: 2,
    position: [0, 3, 0],
  })
  const nodes = {
    [level.id]: level,
    [main.id]: main,
    [top.id]: top,
    [roof.id]: { ...roof, children: [main.id, top.id] },
  }
  const low = roofEdge(nodes, main.id, defaultBoundary)
  const high = roofEdge(nodes, top.id, defaultBoundary)
  const oldNodes = useScene.getState().nodes
  const draft = useLightDraft.getState()
  const camera = new OrthographicCamera(-8, 8, 5, -5, 0.01, 100)
  const poses: CameraPose[] = []
  const capture = (p: CameraPose) => poses.push(p)
  const host = new Mesh(new BoxGeometry(6, 1, 4), new MeshBasicMaterial())
  try {
    sceneRegistry.nodes.set(top.id, host)
    emitter.on('camera-controls:apply-pose', capture)
    useScene.setState({ nodes })
    useLightDraft.setState({
      quick: 'auto',
      automatic: main.id,
      points: low.points,
      settings: {
        ...draft.settings,
        fixture: 'clip',
        curve: 'straight',
        ...low,
        quickMount: 'eave',
      },
    })
    setInstallCamera(camera)
    switchInstallView('roofs')
    expect(poses).toHaveLength(1)
    const pose = poses[0]!
    expect(pose.target[1]).toBeCloseTo((low.points[0]![1] + high.points[0]![1]) / 2)
    expect(pose.position[0]).toBeGreaterThan(pose.target[0])
    expect(pose.position[1]).toBeGreaterThan(pose.target[1])
    const samples = [...low.points, ...high.points].map((p) => new Vector3(...p))
    expect(assessInstallPose(pose, samples, 1000, 1.6, () => false).visible).toBe(1)
    useLightDraft.setState({
      automatic: top.id,
      points: high.points,
      lockedView: true,
      settings: {
        ...draft.settings,
        fixture: 'clip',
        curve: 'straight',
        ...high,
        quickMount: 'eave',
      },
    })
    frameInstallation(top.id, undefined, 'perspective')
    expect(poses).toHaveLength(1)
    switchInstallView('roofs')
    expect(poses[1]).toEqual(pose)
  } finally {
    emitter.off('camera-controls:apply-pose', capture)
    sceneRegistry.nodes.delete(top.id)
    host.geometry.dispose()
    host.material.dispose()
    useScene.setState({ nodes: oldNodes })
    useLightDraft.setState(draft)
    setInstallCamera()
  }
})

test('imported socket close-ups stay on the continuous run when an extra knot divides it', () => {
  const value = LightSettings.parse({
    fixture: 'clip',
    points: [
      [0, 1, 0],
      [2, 1, 0],
      [4, 1, 0],
      [4, 1, 3],
    ],
    curve: 'straight',
    spacing: 0.1,
    asset: {
      id: 'inspection',
      name: 'Inspection',
      src: '/inspection.glb',
      dimensions: [0.05, 0.1, 0.05],
    },
  })
  const pose = clipInspectionPose(value)!
  expect(Math.abs(pose.target[0] - 2)).toBeLessThan(0.15)
  expect(pose.target[2]).toBeCloseTo(0)
  expect(clipInspectionPose({ ...value, clipAngle: 180 })).toEqual(pose)
  const wide = clipInspectionPose({ ...value, modelScale: 8 })!
  expect(wide.target).toEqual(pose.target)
  expect(wide.viewWidth!).toBeGreaterThan(pose.viewWidth!)
})

test('a rotated level resolves the selected physical face and restores the view after a wall loop', () => {
  const level = LevelNode.parse({ level: 0 })
  const corners: [number, number][] = [
    [-4, -3],
    [4, -3],
    [4, 3],
    [-4, 3],
  ]
  const walls = corners.map((start, i) =>
    WallNode.parse({
      parentId: level.id,
      start,
      end: corners[(i + 1) % 4],
      backSide: 'exterior',
      frontSide: 'interior',
    }),
  )
  const wall = walls[0]!
  const data = useScene.getState().nodes
  const viewer = useViewer.getState()
  const draft = useLightDraft.getState()
  const parent = new Group()
  parent.rotation.y = Math.PI / 2
  const host = new Mesh(new BoxGeometry(8, 3, 0.2), new MeshBasicMaterial())
  parent.add(host)
  parent.updateMatrixWorld(true)
  const camera = new OrthographicCamera(-8, 8, 5, -5, 0.01, 100)
  camera.position.set(8, 5, 10)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  const poses: CameraPose[] = []
  const capture = (p: CameraPose) => poses.push(p)
  try {
    useScene.setState({
      nodes: { [level.id]: level, ...Object.fromEntries(walls.map((w) => [w.id, w])) },
    })
    useViewer.setState({
      selection: { ...viewer.selection, levelId: level.id },
      levelMode: 'stacked',
      wallMode: 'up',
    })
    sceneRegistry.nodes.set(level.id, parent)
    sceneRegistry.nodes.set(wall.id, host)
    emitter.on('camera-controls:apply-pose', capture)
    useLightDraft.setState({
      quick: 'auto',
      settings: { ...draft.settings, fixture: 'strand' },
      lockedView: false,
    })
    setInstallCamera(camera)
    previewHost(wall.id, 'outline', [-1, 0, 0])
    const edge = useLightDraft.getState().settings
    expect(edge.boundary?.exterior).toBe(true)
    expect(edge.closed).toBe(false)
    expect(poses.at(-1)?.projection).toBe('orthographic')
    expect(poses.at(-1)?.fov).toBeUndefined()
    expect(poses.at(-1)!.position[0]).toBeLessThan(poses.at(-1)!.target[0])
    previewHost(wall.id, 'outline', [1, 0, 0])
    const loop = useLightDraft.getState().settings
    expect(loop.boundary?.exterior).toBe(false)
    expect(loop.closed).toBe(true)
    expect(poses.at(-1)?.projection).toBe('orthographic')
    expect(useViewer.getState()).toMatchObject({ wallMode: 'cutaway', levelMode: 'solo' })
    switchInstallView('restore')
    expect(useViewer.getState()).toMatchObject({ wallMode: 'up', levelMode: 'stacked' })
    expect(poses.at(-1)!.position).toEqual([8, 5, 10])
    useLightDraft.setState({ lockedView: true })
    frameInstallation(wall.id, undefined, 'top')
    expect(useViewer.getState().sectionPreview).toBeUndefined()
  } finally {
    emitter.off('camera-controls:apply-pose', capture)
    useLightDraft.setState(draft)
    setInstallCamera()
    useViewer.setState(viewer, true)
    useScene.setState({ nodes: data })
    sceneRegistry.nodes.delete(level.id)
    sceneRegistry.nodes.delete(wall.id)
    host.geometry.dispose()
    host.material.dispose()
  }
})

test('every lighting reframing preserves the live lens and projection, including saved wide poses', () => {
  const poses: CameraPose[] = []
  const capture = (p: CameraPose) => poses.push(p)
  emitter.on('camera-controls:apply-pose', capture)
  try {
    const wide: CameraPose = {
      projection: 'perspective',
      fov: 106,
      target: [0, 1, 0],
      position: [1, 3, 6],
      viewWidth: 5,
    }
    for (const camera of [
      new PerspectiveCamera(38),
      new PerspectiveCamera(72),
      new OrthographicCamera(),
    ]) {
      applyLightView(wide, camera)
      const sent = poses.at(-1)!
      expect(sent.projection).toBe(
        camera instanceof OrthographicCamera ? 'orthographic' : 'perspective',
      )
      expect(sent.fov).toBeUndefined()
      expect(sent.viewWidth).toBe(5)
      expect(sent.target).toEqual(wide.target)
    }
  } finally {
    emitter.off('camera-controls:apply-pose', capture)
  }
})
