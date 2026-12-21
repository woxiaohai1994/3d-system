import { expect, test } from 'bun:test'
import {
  bezierPoint,
  FenceNode,
  SlabNode,
  spatialGridManager as grid,
  locatePathDistance,
  pathLengths,
  MotionSegment,
  sampleFenceSpline,
  getFenceControlHandle,
  type BezierPoint,
  capturePointAttachment,
  resolvePointAttachment,
  LevelNode,
  WallNode,
  WindowNode,
  sceneRegistry,
  useScene,
  type AnyNode,
} from '@pascal-app/core'
import { createTransformMotionEvaluator } from '@pascal-app/viewer'
import { BoxGeometry, CatmullRomCurve3, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { subdivideSupports } from './support-operations'
import { blendPaths } from './blend-path'
import { heartKnots } from './path-template'
import { changeElevation, heightIndices } from './elevation'
import { canAppendLightPoint } from './drafting'
import { buildLightGeometry } from './geometry'
import { buildCable, makeLayout } from './layout'
import { drawnKnot, divideSpan, pathHandles, linkedSag, spanDepth } from './light-path'
import { LightSettings, StringLightNode } from './schema'
import { defaultBoundary, stakePaths } from './boundary-layout'
import { checkLightChange, commitLight } from './commands'
import { lightLayoutIssue } from './placement-check'
import { layoutOnHost } from './quick-layout'

const points: BezierPoint[] = [
  [0, 3, 0],
  [2, 2, 1],
  [3, 4, 1],
  [6, 3, 3],
]
test('existing smooth strands retain the same geometry on the shared core evaluator', () => {
  for (const closed of [false, true]) {
    const light = LightSettings.parse({ points, closed, curve: 'smooth' })
    const cable = buildCable(light),
      original = new CatmullRomCurve3(
        points.map((p) => new Vector3(...p)),
        closed,
        'centripetal',
      )
    for (const [i, p] of cable.entries()) {
      expect(new Vector3(...p).distanceTo(original.getPoint(i / (cable.length - 1)))).toBeLessThan(
        1e-9,
      )
    }
  }
})
test('inserting a knot leaves both halves of a drawn cubic on the same curve after saving', () => {
  const original = LightSettings.parse({
    points,
    curve: 'bezier',
    tangents: [drawnKnot([1, 2, 0]), drawnKnot([1, -1, 0])],
  })
  const split = LightSettings.parse(
    JSON.parse(JSON.stringify({ ...original, ...divideSpan(original, 0, 0.5) })),
  )
  for (let i = 0; i <= 32; i++) {
    const u = i / 32,
      span = u < 0.5 ? 0 : 1
    const p = bezierPoint(points[0]!, points[1]!, pathHandles(original, 0), u)
    const q = bezierPoint(
      split.points[span]!,
      split.points[span + 1]!,
      pathHandles(split, span),
      u * 2 - span,
    )
    expect(new Vector3(...p).distanceTo(new Vector3(...q))).toBeLessThan(1e-9)
  }
})
test('all suspended spans change together, a fixed curve between them and the anchors stay put', () => {
  const light = LightSettings.parse({
    points,
    sag: 0.2,
    spanSag: [0.1, 0.4, 0.3],
    spanKinds: ['sag', 'bezier', 'sag'],
    naturalness: 0.36,
  })
  const next = { ...light, ...linkedSag(light, 0.5) }
  for (const i of [0, 2]) expect(spanDepth(next, i)).toBeGreaterThan(spanDepth(light, i))
  expect(pathHandles(next, 1)).toEqual(pathHandles(light, 1))
  expect(next.points).toEqual(points)
  expect(buildCable(next)).toEqual(buildCable({ ...next, colors: ['#111111'] }))
})
test('opening attachment stays on the frame when the backing wall gets thicker', () => {
  const lv = LevelNode.parse({ level: 0 }),
    wall = WallNode.parse({
      parentId: lv.id,
      start: [0, 0],
      end: [8, 0],
      height: 3.2,
      thickness: 0.2,
    }),
    win = WindowNode.parse({
      parentId: wall.id,
      wallId: wall.id,
      width: 1.6,
      height: 1.6,
      position: [4, 1.8, 0],
    })
  const nodes = { [lv.id]: lv, [wall.id]: wall, [win.id]: win }
  const light = layoutOnHost(nodes, win.id)
  const anchor = capturePointAttachment(win, light.anchors[2]!.localPosition, nodes)!
  const p = resolvePointAttachment(anchor, {
    ...nodes,
    [win.id]: { ...win, width: 2.4, height: 2 },
    [wall.id]: { ...wall, thickness: 0.4 },
  })!
  expect(p[0]).toBeGreaterThanOrEqual(1.2 - win.frameThickness)
  expect(p[0]).toBeLessThan(1.2)
  expect(p[1]).toBeGreaterThanOrEqual(1 - win.frameThickness)
  expect(p[1]).toBeLessThan(1)
  expect(Math.abs(p[2])).toBeCloseTo(win.frameDepth / 2 + light.cableRadius, 5)
  expect(resolvePointAttachment(anchor, { [wall.id]: wall })).toBeNull()
})
test('an intersection with another wall does not prevent installing or reshaping a span', () => {
  const level = LevelNode.parse({ level: 0 }),
    wall = WallNode.parse({ parentId: level.id, start: [0, 0], end: [8, 0] })
  const before = useScene.getState(),
    mesh = new Mesh(new BoxGeometry(5, 5, 0.2), new MeshBasicMaterial())
  const group = new Group()
  group.add(mesh)
  sceneRegistry.nodes.set(level.id, group)
  sceneRegistry.nodes.set(wall.id, mesh)
  const history = useScene.temporal.getState()
  try {
    useScene.setState({ nodes: { [level.id]: level, [wall.id]: wall } as Record<string, AnyNode> })
    const n = StringLightNode.parse({
      parentId: level.id,
      points: [
        [0, 1, 1],
        [0, 1, -1],
      ],
      surfaceTargets: ['other'],
    })
    const installed = commitLight(n, level.id)
    expect(installed.points).toEqual(n.points)
    expect(makeLayout(installed).bulbs.length).toBeGreaterThan(0)
    const crossing: BezierPoint[] = [
      [0, 1, 1],
      [1, 1, -1],
    ]
    const moved = checkLightChange(installed.id, { points: crossing })
    expect(moved.node.points).toEqual(crossing)
    expect(moved.current.points).toEqual(n.points)
  } finally {
    useScene.setState(before)
    useScene.temporal.setState(history)
    sceneRegistry.nodes.delete(level.id)
    sceneRegistry.nodes.delete(wall.id)
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})
test('clip angles, stakes and vertical drops have distinct physical layouts', () => {
  const n = LightSettings.parse({
    points: [
      [0, 3, 0],
      [4, 3, 0],
    ],
    curve: 'straight',
    fixture: 'clip',
  })
  expect(makeLayout({ ...n, clipAngle: 0 }).bulbs[0]!.axis![1]).toBeCloseTo(1)
  expect(makeLayout({ ...n, clipAngle: 90 }).bulbs[0]!.axis![2]).toBeCloseTo(1)
  expect(makeLayout({ ...n, clipAngle: 180 }).bulbs[0]!.axis![1]).toBeCloseTo(-1)
  const stake = makeLayout({ ...n, fixture: 'stake', stakeDepth: 0.1, depthJitter: 0 }).bulbs[0]!
  expect(stake.pin![1]).toBeCloseTo(2.9)
  const curtain = makeLayout({
    ...n,
    fixture: 'curtain',
    dropSpacing: 0.5,
    dropLength: 1,
    spacing: 0.25,
  })
  expect(curtain.bulbs.length).toBe(36)
  expect(curtain.bulbs.every((l) => l.position[1] < l.mount[1])).toBe(true)
})

test('batch knots use the drawn curve length and preserve the complete shape', () => {
  const n = LightSettings.parse({
    points: [
      [0, 0, 0],
      [3, 0, 0],
    ],
    curve: 'bezier',
    tangents: [drawnKnot([0, 0, 4]), drawnKnot([0, 0, -4])],
  })
  const { patch, inserted } = subdivideSupports(n, { mode: 'count', count: 3 })
  expect(inserted).toEqual([1, 2, 3])
  expect(patch.points[2]![0]).toBeCloseTo(1.5, 9)
  expect(patch.points[2]![2]).toBeCloseTo(3, 9)
  const cable = buildCable({ ...n, ...patch })
  const arc = pathLengths(cable, (a, b) => new Vector3(...a).distanceTo(new Vector3(...b)))
  for (const i of inserted)
    expect(locatePathDistance(arc, (arc.at(-1)! * i) / 4).u).toBeCloseTo(i / 4, 3)
  expect(makeLayout({ ...n, ...patch }).length).toBeCloseTo(makeLayout(n).length, 2)
})
test('a split in a varied suspended path keeps the shape of all its spans', () => {
  const n = LightSettings.parse({ points, curve: 'sag', sag: 0.45, naturalness: 0.7 })
  const split = { ...n, ...divideSpan(n, 1, 0.4) }
  for (const i of [0, 1, 2])
    for (let j = 0; j <= 20; j++) {
      const u = j / 20,
        k = i === 0 ? 0 : i === 2 ? 3 : u < 0.4 ? 1 : 2,
        t = i !== 1 ? u : k === 1 ? u / 0.4 : (u - 0.4) / 0.6
      const a = bezierPoint(points[i]!, points[i + 1]!, pathHandles(n, i), u)
      const b = bezierPoint(split.points[k]!, split.points[k + 1]!, pathHandles(split, k), t)
      expect(new Vector3(...a).distanceTo(new Vector3(...b))).toBeLessThan(1e-8)
    }
})

test('canopy rows retain both control curves even with reversed supports and unequal spans', () => {
  const a = LightSettings.parse({
    curve: 'bezier',
    points: [
      [0, 2, 0],
      [4, 2, 0],
    ],
    tangents: [drawnKnot([1, 2, 0]), drawnKnot([1, -1, 0])],
  })
  const b = LightSettings.parse({
    curve: 'bezier',
    points: [
      [4, 2, 4],
      [2, 4, 4],
      [0, 2, 4],
    ],
  })
  const n = { ...a, ...blendPaths(a, b, 0.5, true) }
  for (const j of [0, 1])
    for (let k = 0; k <= 10; k++) {
      const u = k / 10
      const p = new Vector3(
        ...bezierPoint(a.points[0]!, a.points[1]!, pathHandles(a, 0), (j + u) / 2),
      )
      const q = new Vector3(
        ...bezierPoint(b.points[1 - j]!, b.points[2 - j]!, pathHandles(b, 1 - j), 1 - u),
      )
      const r = new Vector3(...bezierPoint(n.points[j]!, n.points[j + 1]!, pathHandles(n, j), u))
      expect(p.lerp(q, 0.5).distanceTo(r)).toBeLessThan(1e-9)
    }
})

test('a curved fence retains its horizontal guide when every drape changes', () => {
  const level = LevelNode.parse({ level: 0 })
  const fence = FenceNode.parse({
    parentId: level.id,
    start: [0, 0],
    end: [6, 0],
    path: [
      [0, 0],
      [3, 1],
      [6, 0],
    ],
    postSpacing: 1.5,
  })
  const n = layoutOnHost({ [level.id]: level, [fence.id]: fence }, fence.id)
  expect(n.curve).toBe('sag')
  expect(n.points.length).toBeGreaterThan(2)
  expect(n.tangents?.length).toBe(n.points.length)
  const next = { ...n, ...linkedSag(n, n.sag + 0.2) }
  for (let i = 0; i < n.points.length - 1; i++) {
    const mid = (p: typeof n) => bezierPoint(p.points[i]!, p.points[i + 1]!, pathHandles(p, i), 0.5)
    const a = mid(n),
      b = mid(next)
    expect(a[0]).toBeCloseTo(b[0], 10)
    expect(a[2]).toBeCloseTo(b[2], 10)
    expect(a[1] - b[1]).toBeCloseTo(0.2, 9)
  }
})

test('wall and table templates are editable Bézier knots in the chosen plane', () => {
  for (const normal of [
    [0, 0, 1],
    [0, 1, 0],
    [Math.SQRT1_2, 0, Math.SQRT1_2],
  ] as BezierPoint[]) {
    const origin: BezierPoint = [1, 2, 3]
    const n = LightSettings.parse({
      ...heartKnots(origin, normal, 2, 25),
      closed: true,
      curve: 'bezier',
    })
    expect(n.points.length).toEqual(4)
    expect(n.tangents?.length).toEqual(4)
    for (const p of buildCable(n)) {
      expect(new Vector3(...p).sub(new Vector3(...origin)).dot(new Vector3(...normal))).toBeCloseTo(
        0,
        8,
      )
    }
  }
})
test('lifting a loop preserves relative heights and changing a range wraps around the corner', () => {
  const n = LightSettings.parse({
    points,
    closed: true,
    anchors: points.map((p, index) => ({
      index,
      nodeId: 'wall',
      localPosition: p,
      referencePosition: p,
    })),
  })
  const raised = changeElevation(n, heightIndices(4, 'all', 0, 3, true), 3.5)
  expect(raised.points.map((p) => p[1])).toEqual([3.5, 2.5, 4.5, 3.5])
  const wrap = heightIndices(4, 'range', 3, 1, true)
  expect(wrap).toEqual([3, 0, 1])
  const flat = changeElevation(n, wrap, 2.4, true)
  expect(flat.points.map((p) => p[1])).toEqual([2.4, 2.4, 4, 2.4])
  expect(flat.anchors.map((a) => a.localPosition)).toEqual(flat.points)
  expect(flat.anchors.map((a) => a.referencePosition)).toEqual(flat.points)
  expect(heightIndices(4, 'edge', 3, 0, false)).toEqual([2, 3])
})

test('a Bézier stake path accepts hard paving between endpoints without moving the lamps', () => {
  const lv = LevelNode.parse({ level: 0 })
  const slab = SlabNode.parse({
    parentId: lv.id,
    polygon: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
  })
  const before = useScene.getState()
  const history = useScene.temporal.getState()
  try {
    useScene.setState({ nodes: { [lv.id]: lv, [slab.id]: slab } })
    grid.handleNodeCreated(slab, lv.id)
    const ground = StringLightNode.parse({
      parentId: lv.id,
      fixture: 'stake',
      points: [
        [-2, 0.014, 2],
        [2, 0.014, 2],
      ],
      curve: 'bezier',
      spacing: 0.15,
    })
    expect(lightLayoutIssue(ground)).toBe('')
    const curved = {
      ...ground,
      tangents: [drawnKnot([1, 0, -2.75]), drawnKnot([1, 0, 2.75])],
    }
    const placed = commitLight(curved, lv.id)
    const onPaving = makeLayout(placed).bulbs.filter(
      ({ mount: [x, , z] }) => Math.abs(x) < 1 && Math.abs(z) < 1,
    )
    expect(onPaving.length).toBeGreaterThan(0)
    expect(onPaving.every(({ pin }) => !!pin)).toBe(true)
    expect(placed.tangents).toEqual(curved.tangents)
  } finally {
    grid.handleNodeDeleted(slab.id, slab.type, lv.id)
    useScene.setState(before)
    useScene.temporal.setState(history)
  }
})

test('one set of drawn handles gives identical fence, light, preview and playback positions', () => {
  const path: [number, number][] = [
    [0, 0],
    [3, 1],
    [5, -1],
    [8, 2],
  ]
  const authored: [number, number] | null = [0.3, 1.2]
  const controls = [null, authored, null, null]
  const points = path.map(([x, z], time) => ({
    time,
    id: 'key_' + time,
    position: [x, 2, z] as BezierPoint,
    rotation: [0, 0, 0] as BezierPoint,
  }))
  const tangents = points.map((_, i) => {
    const h = getFenceControlHandle(path, controls, i)
    return drawnKnot([h.x, 0, h.y])
  })
  const light = LightSettings.parse({
    points: points.map((p) => p.position),
    curve: 'bezier',
    tangents,
  })
  const cable = buildCable(light)
  const steps = (cable.length - 1) / (points.length - 1)
  const fence = sampleFenceSpline(path, controls, steps)
  const segments = points.slice(1).map((p, i) =>
    MotionSegment.parse({
      fromId: points[i]!.id,
      toId: p.id,
      path: 'bezier',
      handles: [tangents[i]!.outgoing, tangents[i + 1]!.incoming],
      rhythm: 'ease',
    }),
  )
  const evaluator = createTransformMotionEvaluator({ points, segments })
  for (let i = 0; i < cable.length; i++) {
    const span = Math.min(points.length - 2, Math.floor(i / steps)),
      t = i / steps - span
    const world = new Vector3(...cable[i]!)
    const post = fence[i]!
    expect(world.distanceTo(new Vector3(post.x, 2, post.y))).toBeLessThan(1e-9)
    expect(world.distanceTo(evaluator.positionAt(span, t))).toBeLessThan(1e-9)
    const at = evaluator.timeFractionAt(span, t)
    expect(
      world.distanceTo(new Vector3(...evaluator.sampleSegment(span, at).pose.position)),
    ).toBeLessThan(1e-8)
  }
})

test('a C9 on a multi-cubic turns with each supporting face, keeping one angle', () => {
  const n = LightSettings.parse({
    curve: 'bezier',
    fixture: 'clip',
    clipAngle: 90,
    spacing: 0.25,
    points: [
      [0, 2, 0],
      [2, 2, 0],
      [2, 2, 2],
    ],
    anchors: [
      [0, 0, 1],
      [1, 0, 0],
    ].map((normal, index) => ({
      nodeId: 'wall',
      normal,
      index,
      localPosition: [0, 0, 0],
      referencePosition: [0, 0, 0],
    })),
  })
  const layout = makeLayout(n)
  expect(layout.bulbs[3]!.axis![2]).toBeCloseTo(1)
  expect(layout.bulbs[12]!.axis![0]).toBeCloseTo(1)
  const down = makeLayout({ ...n, clipAngle: 180 })
  expect(down.bulbs.every((b) => Math.abs(b.axis![1] + 1) < 1e-9)).toBe(true)
  expect(down.bulbs.map((b) => b.mount)).toEqual(layout.bulbs.map((b) => b.mount))
})

test('a repeated first click cannot submit an empty WebGPU preview', () => {
  const a: BezierPoint = [0, 1, 0]
  expect(canAppendLightPoint([], a)).toBe(true)
  expect(canAppendLightPoint([a], [0.004, 1, 0])).toBe(false)
  expect(canAppendLightPoint([a], [0.005, 1, 0])).toBe(true)
  const empty = buildLightGeometry(LightSettings.parse({ points: [a, a], curve: 'bezier' }))
  expect(empty.layout.bulbs).toHaveLength(0)
  expect(empty.group.children).toHaveLength(0)
  empty.dispose()
  const low = buildLightGeometry(
    LightSettings.parse({
      points: [
        [0, 0, 0],
        [1, 0, 0],
      ],
      curve: 'straight',
      fixture: 'curtain',
    }),
  )
  expect(low.layout.bulbs).toHaveLength(0)
  expect(low.group.children).toHaveLength(1)
  low.dispose()
})

test('both automatic stake rows keep their coverage across soil and a paved crossing', () => {
  const prev = useScene.getState()
  const level = LevelNode.parse({ level: 0 })
  const rectangle = (x: number, start: number, end: number, lawn = false) =>
    SlabNode.parse({
      parentId: level.id,
      polygon: [
        [-x, start],
        [x, start],
        [x, end],
        [-x, end],
      ],
      elevation: lawn ? 0.002 : 0.055,
      thickness: 0.09,
      metadata: { assemblyPart: { role: lawn ? 'lawn' : 'floor' } },
    })
  const turf = rectangle(6, -2, 12, true),
    walk = rectangle(1, 0, 9),
    end = rectangle(4, 8.99, 11),
    crossing = rectangle(5, 3.2, 4.2)
  const nodes = Object.fromEntries([level, turf, walk, end, crossing].map((n) => [n.id, n]))
  const history = useScene.temporal.getState()
  try {
    useScene.setState({ nodes })
    for (const n of [turf, walk, end]) grid.handleNodeCreated(n, level.id)
    const paths = stakePaths(nodes, walk.id, defaultBoundary, 0.32)
    expect(paths).toHaveLength(2)
    const lights = paths.map((path) =>
      StringLightNode.parse({
        ...path,
        fixture: 'stake',
        quickMount: 'path',
        parentId: level.id,
        curve: 'straight',
        spacing: 0.32,
      }),
    )
    for (const light of lights) {
      expect(light.points[1]![2]).toBeCloseTo(8.84)
      expect(lightLayoutIssue(light)).toBe('')
    }
    grid.handleNodeCreated(crossing, level.id)
    for (const light of lights) {
      const installed = commitLight(light, level.id)
      expect(installed.points).toEqual(light.points)
      expect(
        makeLayout(installed).bulbs.some(({ mount }) => mount[2] > 3.2 && mount[2] < 4.2),
      ).toBe(true)
    }
  } finally {
    for (const n of [turf, walk, end, crossing]) grid.handleNodeDeleted(n.id, n.type, level.id)
    useScene.setState(prev)
    useScene.temporal.setState(history)
  }
})
