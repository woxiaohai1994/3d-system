import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNodeId,
  BuildingNode,
  ItemNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Ray, Vector3 } from 'three'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import { appendLightPoint } from '../../../string-lights-plugin/src/drafting'
import {
  beginLightDrawing,
  finishLightDrawing,
  placeLightLine,
  undoPlacedLine,
  undoDrawingPoint,
} from '../../../string-lights-plugin/src/drawing-session'
import { chooseFace, choosePart } from '../../../string-lights-plugin/src/install-plan'
import { LightSettings, type StringLightNode } from '../../../string-lights-plugin/src/schema'
import { allowDraftExit, useLightDraft } from '../../../string-lights-plugin/src/store'
import { lightSurfaceScope } from '../../../string-lights-plugin/src/surface-scope'
import { querySceneSurface } from '../../packages/editor/src/lib/scene-surface-query'

const savedScene = useScene.getState(),
  savedViewer = useViewer.getState(),
  savedEditor = useEditor.getState(),
  savedDraft = useLightDraft.getState()
const registry = new Map(sceneRegistry.nodes)
const building = BuildingNode.parse({})
const lower = LevelNode.parse({ level: 0, parentId: building.id })
const upper = LevelNode.parse({ level: 1, parentId: building.id })
const asset = {
  id: 'fixture',
  name: 'Fixture',
  src: '/fixture.glb',
  thumbnail: '',
  category: 'furniture',
}
const eave = ItemNode.parse({ parentId: upper.id, name: 'Upper eave', asset })
const fence = ItemNode.parse({ parentId: lower.id, name: 'Fence', asset })
let restore: () => void, raf: typeof requestAnimationFrame, caf: typeof cancelAnimationFrame
beforeEach(() => {
  raf = globalThis.requestAnimationFrame
  caf = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = () => 0
  globalThis.cancelAnimationFrame = () => {}
  restore = nodeRegistry._snapshot()
  registerNode(stringLightDefinition as never)
  useScene.setState({
    nodes: Object.fromEntries([building, lower, upper, eave, fence].map((n) => [n.id, n])),
    rootNodeIds: [building.id],
    readOnly: false,
  })
  useScene.temporal.getState().resume()
  useScene.temporal.getState().clear()
  useViewer
    .getState()
    .setSelection({ buildingId: building.id, levelId: lower.id, selectedIds: [eave.id] })
  useLightDraft.setState({
    settings: LightSettings.parse({}),
    points: [],
    anchors: [],
    nodeId: null,
    guideOnly: false,
    feedback: null,
  })
  sceneRegistry.nodes.clear()
  const root = new Group(),
    roof = new Mesh(new BoxGeometry(4, 0.2, 1), new MeshBasicMaterial()),
    rail = new Mesh(new BoxGeometry(4, 0.2, 0.15), new MeshBasicMaterial())
  roof.position.set(0, 5, -2)
  rail.position.set(0, 1.2, 3)
  sceneRegistry.nodes.set(lower.id, root)
  sceneRegistry.nodes.set(eave.id, roof)
  sceneRegistry.nodes.set(fence.id, rail)
})
afterEach(() => {
  useScene.temporal.getState().clear()
  useScene.setState(savedScene)
  useViewer.setState(savedViewer)
  useEditor.setState(savedEditor)
  useLightDraft.setState(savedDraft)
  sceneRegistry.nodes.clear()
  registry.forEach((o, id) => {
    sceneRegistry.nodes.set(id, o)
  })
  restore()
  globalThis.requestAnimationFrame = raf
  globalThis.cancelAnimationFrame = caf
})

test('preselecting a house does not restrict ordinary drawing; two different-level surfaces remain eligible', () => {
  beginLightDrawing()
  expect(useLightDraft.getState().settings.surfaceTargets).toEqual([])
  expect(useLightDraft.getState().guideOnly).toBe(false)
  const scope = lightSurfaceScope(useLightDraft.getState().settings)
  const a = querySceneSurface(new Ray(new Vector3(0, 10, -2), new Vector3(0, -1, 0)), scope)!
  const b = querySceneSurface(new Ray(new Vector3(0, 10, 3), new Vector3(0, -1, 0)), scope)!
  expect(a.targetId).toBe(eave.id)
  expect(b.targetId).toBe(fence.id)
  appendLightPoint(a.point, [
    { index: 0, nodeId: a.targetId, localPosition: a.localPoint, referencePosition: a.point },
  ])
  appendLightPoint(b.point, [
    ...useLightDraft.getState().anchors,
    { index: 1, nodeId: b.targetId, localPosition: b.localPoint, referencePosition: b.point },
  ])
  expect(useLightDraft.getState().nodeId).toBeNull()
  expect(finishLightDrawing()).toBe(true)
  const [id] = useViewer.getState().selection.selectedIds
  if (!id) throw Error('Missing selected light')
  const node = useScene.getState().nodes[id as AnyNodeId] as unknown as StringLightNode
  expect(node.anchors.map((a) => a.nodeId)).toEqual([eave.id, fence.id])
  expect(node.points[0]![1]).toBeCloseTo(5.1)
  expect(node.points[1]![1]).toBeCloseTo(1.3)
  expect(useViewer.getState().selection.selectedIds).toEqual([id])
  expect(useEditor.getState().tool).toBeNull()
  expect(useLightDraft.getState().points).toEqual([])
})

test('explicit target restriction stays explicit, and a later ordinary drawing leaves guided-only scope', () => {
  useLightDraft.setState({
    settings: LightSettings.parse({ surfaceSnap: false, surfaceTargets: [fence.id] }),
  })
  beginLightDrawing()
  // Starting a new path drops the previous draft's target and height lock.
  expect(useLightDraft.getState().settings.surfaceSnap).toBe(true)
  expect(useLightDraft.getState().settings.surfaceTargets).toEqual([])
  beginLightDrawing([fence.id])
  expect(useLightDraft.getState().settings.surfaceTargets).toEqual([fence.id])
  beginLightDrawing([eave.id])
  expect(useLightDraft.getState().guideOnly).toBe(true)
  expect(useLightDraft.getState().settings.surfaceTargets).toEqual([eave.id])
  beginLightDrawing()
  expect(useLightDraft.getState().settings.surfaceTargets).toEqual([])
})

test('a first-point draft has a visible plan marker and does not commit a scene object', () => {
  beginLightDrawing()
  const before = Object.keys(useScene.getState().nodes).length
  appendLightPoint([1, 3, 2], [])
  expect(Object.keys(useScene.getState().nodes)).toHaveLength(before)
  const node = stringLightDefinition.schema.parse({
    ...LightSettings.parse({}),
    parentId: lower.id,
    points: [
      [1, 3, 2],
      [1, 3, 2],
    ],
    metadata: { lightDraft: true },
  })
  const plan = stringLightDefinition.floorplan!(node, {
    resolve: () => undefined,
    children: [],
    siblings: [],
  } as never)
  expect(plan?.kind).toBe('group')
  if (plan?.kind === 'group')
    expect(
      plan.children.some((c) => c.kind === 'circle' && c.cx === 1 && c.cy === 2 && c.r === 0.09),
    ).toBe(true)
  finishLightDrawing()
  expect(Object.keys(useScene.getState().nodes)).toHaveLength(before)
})

test('placing multiple lines keeps the same host and saves only confirmed paths in one undo step', () => {
  beginLightDrawing(undefined, 'auto')
  useLightDraft.setState({
    install: { selected: [fence.id], focus: true, excluded: [], scope: 'single', parts: [] },
  })
  const hover = (y: number) =>
    chooseFace({
      corners: [
        [-2, 1, 3],
        [2, 1, 3],
        [2, 1.4, 3],
        [-2, 1.4, 3],
      ],
      edge: 0,
      normal: [0, 0, 1],
      section: [
        [-2, y, 3],
        [2, y, 3],
      ],
    })
  const lights = () =>
    Object.values(useScene.getState().nodes).filter(
      (n) => (n.type as string) === 'xiaohai:string-light',
    ) as unknown as StringLightNode[]
  hover(1.05)
  expect(allowDraftExit()).toBe(true)
  expect(placeLightLine()).toBe(true)
  undoPlacedLine()
  hover(1.13)
  expect(finishLightDrawing()).toBe(false)
  expect(lights()).toHaveLength(0)
  hover(1.05)
  expect(placeLightLine()).toBe(true)
  expect(useLightDraft.getState().install?.focus).toBe(true)
  expect(useLightDraft.getState().automatic).toBe(fence.id)
  expect(useLightDraft.getState().points).toEqual([])
  hover(1.05)
  expect(placeLightLine()).toBe(false)
  hover(1.2)
  expect(placeLightLine()).toBe(true)
  undoPlacedLine()
  expect(useLightDraft.getState().install?.lines).toHaveLength(1)
  hover(1.35)
  expect(placeLightLine()).toBe(true)
  hover(1.27)
  expect(lights()).toHaveLength(0)
  expect(finishLightDrawing()).toBe(true)
  expect(lights().map((n) => n.points[0]![1])).toEqual([1.05, 1.35])
  expect(lights().every((n) => n.anchors.every((a) => a.nodeId === fence.id))).toBe(true)
  expect(useViewer.getState().selection.selectedIds).toEqual([lights()[1]!.id])
  expect(useLightDraft.getState().install).toBeUndefined()
  useScene.temporal.getState().undo()
  expect(lights()).toHaveLength(0)
})

test('two supports on a scanned model return to line hover and can be followed by a traced path', () => {
  beginLightDrawing(undefined, 'auto')
  useLightDraft.setState({
    install: { selected: [fence.id], focus: true, excluded: [], scope: 'single', parts: [] },
  })
  choosePart(undefined, false, 'segment')
  appendLightPoint([-2, 1, 3], [])
  undoDrawingPoint()
  expect(useLightDraft.getState().automatic).toBe(fence.id)
  choosePart(undefined, false, 'segment')
  appendLightPoint([-2, 1, 3], [])
  appendLightPoint([2, 1, 3], [])
  expect(placeLightLine()).toBe(true)
  expect(useLightDraft.getState().automatic).toBe(fence.id)
  expect(useLightDraft.getState().install?.manual).toBeUndefined()
  choosePart(undefined, false, 'line')
  appendLightPoint([-2, 1.3, 3], [])
  appendLightPoint([0, 1.3, 3], [])
  appendLightPoint([2, 1.2, 3], [])
  expect(placeLightLine()).toBe(true)
  expect(useLightDraft.getState().install?.manual).toBe('line')
  appendLightPoint([-2, 1.4, 3], [])
  appendLightPoint([2, 1.4, 3], [])
  expect(finishLightDrawing()).toBe(true)
  const lights = Object.values(useScene.getState().nodes).filter(
    (n) => (n.type as string) === 'xiaohai:string-light',
  ) as unknown as StringLightNode[]
  expect(lights.map((n) => n.points.length)).toEqual([2, 3, 2])
  expect(lights.every((n) => n.surfaceTargets[0] === fence.id)).toBe(true)
})
