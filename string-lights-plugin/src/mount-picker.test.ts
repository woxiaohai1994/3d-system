import { expect, test } from 'bun:test'
import { ItemNode, LevelNode, sceneRegistry, useScene, WallNode } from '@pascal-app/core'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import { useViewer } from '@pascal-app/viewer'
import { Group, Vector3 } from 'three'
import { defaultBoundary } from './boundary-layout'
import { shaftFraction, windingInterval } from './column-band'
import { makeLayout } from './layout'
import { acceptsMount, selectedMount, exposedEdges } from './mount-picker'
import { products } from './products'
import { changeDraftProduct, prepareHost } from './quick-install'
import { roofIslands } from './roof-perimeter'
import { LightSettings } from './schema'
import { lightSurfaceScope } from './surface-scope'
import { allowDraftExit, useLightDraft } from './store'

test('a post stroke has no lateral component, either direction selects the same band', () => {
  const a = shaftFraction(30, 10, 110, 1, 1),
    b = shaftFraction(90, 10, 110, 1, 1)
  expect(windingInterval(a, b)).toEqual({ bottom: 0.2, top: 0.8 })
  expect(windingInterval(b, a)).toEqual(windingInterval(a, b))
  expect(windingInterval(0.2, 0.21)).toBeUndefined()
  expect(shaftFraction(-50, 10, 110, 2, 1)).toBe(1)
  expect(shaftFraction(260, 10, 110, 2, 1)).toBe(0)
  expect(shaftFraction(60, 10, 110, 2, 1)).toBeCloseTo(1 / 3)
})
test('the nearest physical eave and a corner tie can be picked on a rotated roof', () => {
  const level = LevelNode.parse({ level: 0 })
  const roof = RoofNode.parse({ parentId: level.id, position: [2, 2.5, 4] })
  const seg = RoofSegmentNode.parse({
    parentId: roof.id,
    width: 6,
    depth: 4,
    roofType: 'hip',
    rotation: 0.56,
    overhang: 0.3,
  })
  const nodes = { [seg.id]: seg, [roof.id]: { ...roof, children: [seg.id] }, [level.id]: level }
  const edges = exposedEdges(roofIslands(nodes, roof.id))
  expect(edges.length).toBe(4)
  for (const edge of edges) {
    const a = new Vector3(...edge.points[0]!),
      b = new Vector3(...edge.points.at(-1)!)
    const p = a.clone().lerp(b, 0.35)
    const hit = nearestSurfaceEdges(edges, p)
    expect(hit.length).toBe(1)
    expect(hit[0]!.edge.edge).toBe(edge.edge)
    expect(hit[0]!.nearest.distanceTo(p)).toBeLessThan(1e-6)
    expect(nearestSurfaceEdges(edges, a, true, 0.12).length).toBe(2)
  }
})
test('outline suggestions respect the fixture, not the architectural side', () => {
  expect(acceptsMount('window', 'curtain')).toBe(true)
  expect(acceptsMount('window', 'icicle')).toBe(true)
  expect(acceptsMount('wall', 'strand')).toBe(true)
  expect(acceptsMount('wall', 'stake')).toBe(false)
  expect(acceptsMount('path', 'stake')).toBe(true)
  expect(acceptsMount('tree', 'clip')).toBe(false)
})

test('every compatible product keeps the selected roof and exposed side across scope changes', () => {
  const before = useScene.getState(),
    draft = useLightDraft.getState()
  try {
    const level = LevelNode.parse({ level: 0 })
    const main = RoofNode.parse({ parentId: level.id, position: [0, 3.5, -3] })
    const house = RoofSegmentNode.parse({ parentId: main.id, width: 10, depth: 6, roofType: 'hip' })
    const porch = RoofNode.parse({ parentId: level.id, position: [0, 2.5, 1] })
    const canopy = RoofSegmentNode.parse({
      parentId: porch.id,
      width: 4,
      depth: 4,
      roofType: 'hip',
    })
    const wall = WallNode.parse({ parentId: level.id, start: [-6, 0], end: [6, 0], height: 3.3 })
    const nodes = {
      [level.id]: { ...level, children: [main.id, porch.id, wall.id] },
      [main.id]: { ...main, children: [house.id] },
      [house.id]: house,
      [porch.id]: { ...porch, children: [canopy.id] },
      [canopy.id]: canopy,
      [wall.id]: wall,
    }
    useScene.setState({ nodes })
    useLightDraft.setState({
      automatic: null,
      points: [],
      settings: LightSettings.parse({}),
      lockedView: true,
    })
    const front = exposedEdges(roofIslands(nodes, canopy.id)).find((e) =>
      e.points.every((p) => p[2] > 1),
    )!
    expect(allowDraftExit()).toBe(true)
    const select = (range: 'edge' | 'loop') =>
      prepareHost(canopy.id, 'outline', undefined, undefined, {
        ...defaultBoundary,
        edge: front.edge,
        range,
        contact: 0.5,
      }).apply()
    for (const range of ['edge', 'loop', 'edge'] as const) {
      select(range)
      const points = useLightDraft.getState().points
      for (const [bulbHead, fixture] of products) {
        if (fixture === 'stake') continue
        changeDraftProduct({ bulbHead, fixture })
        const n = useLightDraft.getState().settings
        expect(n.surfaceTargets).toEqual([canopy.id])
        expect(n.points).toEqual(points)
        expect(n.boundary?.range).toBe(range)
        expect(n.boundary?.edge).toBe(front.edge)
        const layout = makeLayout(n, nodes)
        expect(layout.runs.length).toBeGreaterThan(0)
        expect(layout.runs.flat().every((p) => p[2] > 0)).toBe(true)
        expect(layout.bulbs.every((b) => b.mount[2] > 0)).toBe(true)
        if (range === 'loop') {
          expect(layout.runs.flat().some((p) => p[2] < 0.5)).toBe(true)
          const withoutRoof = { ...nodes, [house.id]: { ...house, visible: false } }
          const wallOnly = makeLayout(n, withoutRoof)
          expect(wallOnly.runs.flat().every((p) => p[2] > 0)).toBe(true)
          const roofOnly = makeLayout(n, { ...nodes, [wall.id]: { ...wall, visible: false } })
          expect(roofOnly.runs.flat().every((p) => p[2] > 0)).toBe(true)
          const unobstructed = makeLayout(n, {
            ...withoutRoof,
            [wall.id]: { ...wall, visible: false },
          })
          expect(unobstructed.runs.flat().some((p) => p[2] < 0)).toBe(true)
        }
      }
    }
    const points = useLightDraft.getState().points
    expect(allowDraftExit()).toBe(false)
    expect(useLightDraft.getState().confirmExit).toBe(true)
    expect(useLightDraft.getState().points).toEqual(points)
  } finally {
    useScene.setState(before)
    useLightDraft.setState(draft, true)
  }
})

test('solo view limits surface picking but explicit geometry queries can still target other levels', () => {
  const state = useViewer.getState()
  const level = LevelNode.parse({ level: 0 })
  try {
    useViewer.setState({ levelMode: 'solo', selection: { ...state.selection, levelId: level.id } })
    expect(lightSurfaceScope({ surfaceTargets: [] }).levelId).toBe(level.id)
    expect(lightSurfaceScope({ surfaceTargets: [] }, 'other').levelId).toBe('other')
    useViewer.setState({ levelMode: 'stacked' })
    expect(lightSurfaceScope({ surfaceTargets: [] }).levelId).toBeUndefined()
  } finally {
    useViewer.setState({ levelMode: state.levelMode, selection: state.selection })
  }
})
test('a selected wall is never redirected to an attached item in front of it', () => {
  const before = useScene.getState(),
    draft = useLightDraft.getState()
  const level = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({ parentId: level.id, start: [0, 0], end: [4, 0] })
  const item = ItemNode.parse({
    parentId: wall.id,
    asset: {
      id: 'new-piece',
      category: 'furniture',
      name: 'new',
      tags: ['藤条'],
      thumbnail: '',
      src: '/new.glb',
    },
  })
  try {
    useScene.setState({ nodes: { [level.id]: level, [wall.id]: wall, [item.id]: item } })
    useLightDraft.setState({ settings: LightSettings.parse({ fixture: 'strand' }) })
    sceneRegistry.nodes.set(level.id, new Group())
    const choice = selectedMount(
      { targetId: wall.id, point: [1, 2, 0], normal: [0, 0, 1] },
      new Vector3(0, 0, 1),
    )
    expect(choice?.settings.surfaceTargets).toEqual([wall.id])
    expect(choice?.settings.anchors.every((a) => a.nodeId === wall.id)).toBe(true)
  } finally {
    useScene.setState(before)
    useLightDraft.setState(draft)
    sceneRegistry.nodes.delete(level.id)
  }
})
