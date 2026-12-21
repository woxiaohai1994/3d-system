import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  type AnyNodeId,
  BuildingNode,
  LevelNode,
  nodeRegistry,
  planWallInsertion,
  planWallSplitAtPoint,
  registerNode,
  resolvePointAttachment,
  SlabNode,
  segmentIntersectsVolume,
  subscribeSceneCommits,
  useScene,
  WallNode,
  wallAttachmentHeights,
  wallPlacementVolumes,
} from '@pascal-app/core'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { roofSegmentDefinition, wallDefinition } from '@pascal-app/nodes'
import { Sphere } from 'three'
import { captureLightAttachments } from './attachment'
import { defaultBoundary, previewEave, roofEdge, roofOutline, wallTop } from './boundary-layout'
import { editableEaveBoundary, splitEavePreview } from './boundary-refit'
import { stringLightDefinition } from './definition'
import { releaseGuide } from './drafting'
import { layoutDependencies } from './drop-path'
import { missingEaves } from './eaves'
import { changeElevation } from './elevation'
import { lampCollisionBounds } from './geometry'
import { makeLayout } from './layout'
import { lightObstacle } from './placement-check'
import { lightPlanDependencies, planLightContext } from './plan-light'
import { resolveLightNode } from './resolved-light'
import { previousRoofProjection } from './roof-perimeter'
import { StringLightNode } from './schema'

const state = useScene.getState
const history = useScene.temporal.getState
const saved = state()
let restore: () => void
const level = LevelNode.parse({ level: 0 })
const roof = RoofNode.parse({ parentId: level.id, position: [2, 2.5, -3], rotation: 0.27 })
const seg = RoofSegmentNode.parse({
  parentId: roof.id,
  roofType: 'gable',
  width: 6,
  depth: 4,
  wallHeight: 0.5,
  pitch: 40,
  wallThickness: 0.1,
  deckThickness: 0.1,
  overhang: 0.3,
  shingleThickness: 0.05,
})
const hosts = { [level.id]: level, [roof.id]: { ...roof, children: [seg.id] }, [seg.id]: seg }
const read = (id: string): unknown => state().nodes[id as AnyNodeId]
const light = (id: string) => StringLightNode.parse(read(id))

beforeEach(() => {
  restore = nodeRegistry._snapshot()
  for (const d of [stringLightDefinition, roofSegmentDefinition, wallDefinition])
    if (!nodeRegistry.get(d.kind)) registerNode(d as unknown as AnyNodeDefinition)
})
afterEach(() => {
  useScene.setState(saved)
  history().clear()
  restore()
})

function mount(scene: Record<string, AnyNode>, ...lights: StringLightNode[]) {
  const nodes = { ...scene }
  for (const n of lights) nodes[n.id] = n as unknown as AnyNode
  nodes[level.id] = {
    ...level,
    ...(scene[level.id] as typeof level),
    children: Object.values(nodes)
      .filter((n) => n.parentId === level.id)
      .map((n) => n.id) as typeof level.children,
  }
  useScene.setState({ nodes, rootNodeIds: [level.id], readOnly: false, dirtyNodes: new Set() })
  history().resume()
  history().clear()
}

function loop() {
  return captureLightAttachments(
    StringLightNode.parse({
      parentId: level.id,
      curve: 'straight',
      quickMount: 'eave',
      fixture: 'clip',
      bulbHead: 'c9',
      bulbSize: 0.045,
      clipAngle: 119,
      clipMount: 'edge',
      ...roofEdge(hosts, seg.id, defaultBoundary),
    }),
    hosts,
  )
}

function resolved(n: StringLightNode) {
  const nodes = state().nodes
  for (const a of n.anchors) {
    const p = resolvePointAttachment(a.attachment!, nodes)
    expect(p).not.toBeNull()
    for (const k of [0, 1, 2]) expect(p![k]!).toBeCloseTo(a.localPosition[k]!, 6)
  }
  return resolveLightNode(n, planLightContext(n, read, nodes)).node
}

for (const atomic of [false, true])
  test(
    'roof shape and the full fixture update as one reversible transaction, atomic=' + atomic,
    () => {
      const n = loop()
      const manual = StringLightNode.parse({
        ...n,
        id: undefined,
        quickMount: undefined,
        curve: 'bezier',
      })
      mount(hosts, n, manual)
      const commits: string[][] = []
      const unsubscribe = subscribeSceneCommits((c) => commits.push([...(c.changedNodeIds ?? [])]))
      const raf = globalThis.requestAnimationFrame,
        caf = globalThis.cancelAnimationFrame
      let flush: FrameRequestCallback | undefined
      try {
        globalThis.requestAnimationFrame = (fn) => {
          flush = fn
          return 1
        }
        globalThis.cancelAnimationFrame = () => {
          flush = undefined
        }
        const data = { width: 7.6, pitch: 60, roofType: 'hip' as const }
        if (atomic) state().applyNodeChanges({ update: [{ id: seg.id, data }] })
        else state().updateNode(seg.id, data)
        flush?.(0)
        expect(state().dirtyNodes.has(n.id as AnyNodeId)).toBe(true)
      } finally {
        globalThis.requestAnimationFrame = raf
        globalThis.cancelAnimationFrame = caf
        unsubscribe()
      }
      expect(commits).toHaveLength(1)
      expect(commits[0]).toContain(n.id)
      expect(commits[0]).toContain(seg.id)
      expect(commits[0]).not.toContain(manual.id)
      expect(read(manual.id)).toEqual(manual)
      const fitted = resolved(light(n.id))
      expect(fitted.clipAngle).toBe(119)
      expect(fitted.points).toHaveLength(4)
      expect(fitted.points).toEqual(roofEdge(state().nodes, seg.id, defaultBoundary).points)
      expect(history().pastStates).toHaveLength(1)
      history().undo()
      expect(read(n.id)).toEqual(n)
      history().redo()
      expect(light(n.id).anchors).toEqual(fitted.anchors)
      state().applyNodeChanges({ delete: [seg.id] })
      expect(read(n.id)).toBeUndefined()
      expect(read(manual.id)).toBeDefined()
      history().undo()
      expect(light(n.id).anchors).toEqual(fitted.anchors)
    },
  )

test('a saved single side and an independent loop retain their scopes after splitting and meeting again', () => {
  const { a, b, main, wing, apart } = twinEaves()
  const saved = light(b.id)
  const single = previewEave(
    state().nodes,
    wing.id,
    { ...saved.boundary!, range: 'edge', edge: 3 },
    saved,
  )
  const one = captureLightAttachments(
    StringLightNode.parse({ ...saved, ...single.path }),
    state().nodes,
  )
  mount(state().nodes, light(a.id), one)
  const before = makeLayout(one, state().nodes)
  for (const position of [apart.position, wing.position])
    state().applyNodeChanges({ update: [{ id: wing.id, data: { position } }] })
  expect(light(a.id).surfaceTargets).toEqual([main.id])
  expect(light(b.id).boundary?.sections).toEqual([wing.id])
  expect(light(b.id).closed).toBeFalse()
  const restored = makeLayout(light(b.id), state().nodes)
  expect(restored.length).toBeCloseTo(before.length, 6)
  expect(restored.bulbs.map((l) => l.station)).toEqual(before.bulbs.map((l) => l.station))
})

test('physical edges survive parent rotation, slope, trim, resize and a saved per-edge lift', () => {
  const n = loop()
  const raised = captureLightAttachments(
    { ...n, ...changeElevation(n, [0, 1], n.points[0]![1] + 0.03), skippedSpans: [3] },
    hosts,
  )
  mount(hosts, raised)
  state().applyNodeChanges({ update: [{ id: roof.id, data: { rotation: Math.PI / 2 } }] })
  state().applyNodeChanges({
    update: [{ id: seg.id, data: { width: 8, pitch: 60, trim: { ...seg.trim, left: 0.8 } } }],
  })
  const check = (offsets: number[], skips: number[]) => {
    const current = resolved(light(n.id))
    const expected = roofEdge(state().nodes, seg.id, { ...defaultBoundary, edge: 1 })
    expect(current.boundary?.edge).toBe(1)
    expect(current.skippedSpans).toEqual(skips)
    expect(current.points).toHaveLength(expected.points.length)
    for (const [i, p] of current.points.entries())
      for (const [k, v] of p.entries())
        expect(v).toBeCloseTo(expected.points[i]![k]! + (k === 1 ? offsets[i]! : 0), 6)
  }
  check([0.03, 0.03, 0, 0, 0, 0], [3])
  state().applyNodeChanges({ update: [{ id: seg.id, data: { roofType: 'flat' } }] })
  check([0.03, 0.03, 0, 0], [2])
  state().applyNodeChanges({ update: [{ id: seg.id, data: { roofType: 'gable' } }] })
  check([0.03, 0.03, 0.015, 0, 0, 0.015], [3])
})

test('an edited knot and a manual tangent are never silently replaced by a new automatic profile', () => {
  const n = loop()
  const custom = structuredClone(n)
  custom.anchors[0]!.localPosition[2] += 0.2
  const tangent = StringLightNode.parse({
    ...n,
    id: undefined,
    tangents: [{ incoming: [0, 0, 0], outgoing: [1, 0, 0] }],
  })
  mount(hosts, custom, tangent)
  state().applyNodeChanges({ update: [{ id: seg.id, data: { roofType: 'flat' } }] })
  expect(read(custom.id)).toEqual(custom)
  expect(read(tangent.id)).toEqual(tangent)
})

test('fill missing eaves shares C9 geometry and detects a hidden loop including its closing edge', () => {
  const n = loop()
  mount(hosts, { ...n, visible: false })
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
  const runs = missingEaves(hosts, level.id, [], 4)
  expect(runs).toHaveLength(4)
  mount(hosts, ...runs)
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
  state().applyNodeChanges({ update: [{ id: seg.id, data: { roofType: 'flat', width: 8 } }] })
  for (const run of runs) {
    const fitted = resolved(light(run.id))
    expect(fitted.points).toHaveLength(2)
    const bulbs = makeLayout(fitted, state().nodes).bulbs
    expect(bulbs.length).toBeGreaterThan(10)
    expect(bulbs.every((b) => b.clip?.support === 'edge' && !b.clip.issue)).toBe(true)
  }
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
})

test('one room resize fits all four mitres exactly, retaining an edited height and parent ids', () => {
  const corners: [number, number][] = [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ]
  const walls = corners.map((start, i) =>
    WallNode.parse({
      parentId: level.id,
      start,
      end: corners[(i + 1) % 4],
      height: 3,
      thickness: 0.2,
    }),
  )
  const scene = { [level.id]: level, ...Object.fromEntries(walls.map((w) => [w.id, w])) }
  const path = wallTop(scene, walls[0]!, defaultBoundary)
  expect(path.closed).toBe(true)
  const n = StringLightNode.parse({
    parentId: level.id,
    curve: 'straight',
    quickMount: 'wall',
    ...path,
  })
  const adjusted = captureLightAttachments({ ...n, ...changeElevation(n, [1, 2], 2.7) }, scene)
  mount(scene, adjusted)
  const wide: [number, number][] = [
    [0, 0],
    [8, 0],
    [8, 5],
    [0, 5],
  ]
  state().applyNodeChanges({
    update: walls.map((w, i) => ({
      id: w.id,
      data: { start: wide[i], end: wide[(i + 1) % 4], height: 3.25, thickness: 0.3 },
    })),
  })
  const changed = resolved(light(n.id))
  expect(changed.surfaceTargets).toEqual(n.surfaceTargets)
  const expected = wallTop(state().nodes, read(walls[0]!.id) as WallNode, defaultBoundary)
  expect(changed.points).toHaveLength(4)
  changed.points.forEach((p, i) => {
    expect(p[0]).toBeCloseTo(expected.points[i]![0], 5)
    expect(p[2]).toBeCloseTo(expected.points[i]![2], 5)
    expect(p[1]).toBeCloseTo(i === 1 || i === 2 ? 2.95 : 3.11, 5)
  })
  history().undo()
  expect(read(n.id)).toEqual(adjusted)
})

test('a raised floor uses the same snapshot before grid sync, at commit and after reload', () => {
  const base = LevelNode.parse({ ...level, height: 3.05 })
  const slab = SlabNode.parse({
    parentId: base.id,
    polygon: [
      [-3, -2],
      [3, -2],
      [3, 2],
      [-3, 2],
    ],
    elevation: 0.05,
    thickness: 0.05,
  })
  const wall = WallNode.parse({
    parentId: base.id,
    start: [-3, -2],
    end: [3, -2],
    curveOffset: 1,
    thickness: 0.2,
  })
  const scene = { [base.id]: base, [wall.id]: wall, [slab.id]: slab }
  const n = captureLightAttachments(
    StringLightNode.parse({
      parentId: base.id,
      quickMount: 'wall',
      curve: 'straight',
      ...wallTop(scene, wall, defaultBoundary),
    }),
    scene,
  )
  mount(scene, n)
  const snapshot = wallAttachmentHeights(wall, state().nodes)
  expect(snapshot.base).toBeCloseTo(0.05)
  expect(snapshot.height).toBeCloseTo(3)
  expect(snapshot.top).toBeCloseTo(3.05)
  expect(n.anchors[0]!.localPosition[1]).toBeCloseTo(2.86)
  expect(n.points[0]![1]).toBeCloseTo(2.91)
  expect(resolved(light(n.id)).points[0]![1]).toBeCloseTo(2.91)
  state().applyNodeChanges({ update: [{ id: base.id, data: { height: 3.45 } }] })
  const reopened = StringLightNode.parse(JSON.parse(JSON.stringify(read(n.id))))
  expect(resolved(reopened).points[0]![1]).toBeCloseTo(3.31)
  expect(reopened.anchors[1]!.localPosition[1]).toBeCloseTo(3.26)
})

function roomLoop(reverse = false) {
  const corners: [number, number][] = [
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ]
  const walls = corners.map((p, i) => {
    const q = corners[(i + 1) % 4]!
    return WallNode.parse({
      parentId: level.id,
      start: reverse ? q : p,
      end: reverse ? p : q,
      thickness: 0.2,
      height: 3,
    })
  })
  const scene = { [level.id]: level, ...Object.fromEntries(walls.map((w) => [w.id, w])) }
  const n = StringLightNode.parse({
    parentId: level.id,
    quickMount: 'wall',
    curve: 'straight',
    fixture: 'clip',
    bulbHead: 'c9',
    bulbSize: 0.045,
    clipMount: 'plate',
    clipAngle: 90,
    ...wallTop(scene, walls[0]!, defaultBoundary),
  })
  const loop = captureLightAttachments({ ...n, ...changeElevation(n, [0, 1], 2.55) }, scene)
  mount(scene, loop)
  return { walls, scene, loop }
}

function sameCoordinates(actual: number[][], expected: number[][]) {
  expect(actual).toHaveLength(expected.length)
  for (const [i, p] of actual.entries())
    for (const [k, v] of p.entries()) expect(v).toBeCloseTo(expected[i]![k]!, 8)
}

function partition(x: number, endX = x) {
  const result = planWallInsertion(state().nodes, {
    levelId: level.id,
    start: [x, 0],
    end: [endX, 4],
    joinRadius: 0.03,
    wallDefaults: { height: 3, thickness: 0.2 },
  })
  if (!result.ok) throw new Error(result.reason)
  state().applyNodeChanges(result.plan.changes)
  return result.plan.insertedWalls[0]!
}

for (const reverse of [false, true])
  test(
    'native partition preserves both sides, original mount spacing and history, reverse=' + reverse,
    () => {
      const { loop, walls } = roomLoop(reverse)
      const before = makeLayout(loop)
      const divider = partition(2.7)
      const split = resolved(light(loop.id))
      const reopened = resolved(StringLightNode.parse(JSON.parse(JSON.stringify(read(loop.id)))))
      sameCoordinates(reopened.points, split.points)
      expect(split.anchors).toHaveLength(6)
      expect(new Set(split.surfaceTargets).size).toBe(6)
      expect(split.surfaceTargets).not.toContain(divider.id)
      expect(split.surfaceTargets).not.toContain(walls[0]!.id)
      expect(split.surfaceTargets).not.toContain(walls[2]!.id)
      expect(split.missingSupports).toBeUndefined()
      const layout = makeLayout(reopened)
      const envelope = lampCollisionBounds(loop).getBoundingSphere(new Sphere())
      expect(layout.length).toBeCloseTo(before.length - 4 * (0.1 + envelope.radius + 0.003), 5)
      expect(layout.runs.length).toBeGreaterThan(1)
      for (const run of layout.runs) {
        const left = run[0]![0] < 2.7
        expect(run.every((p) => (left ? p[0] < 2.6 : p[0] > 2.8))).toBe(true)
      }
      for (const b of layout.bulbs) {
        expect(Math.abs(b.mount[0] - 2.7)).toBeGreaterThan(0.1 + envelope.radius)
        expect(b.clip?.issue).toBeUndefined()
        expect(b.clip?.support).toBe('plate')
        expect(
          before.bulbs.some((other) =>
            other.mount.every((v, k) => Math.abs(v - b.mount[k]!) < 1e-6),
          ),
        ).toBe(true)
      }
      history().undo()
      expect(read(loop.id)).toEqual(loop)
      history().redo()
      expect(resolved(light(loop.id))).toEqual(split)
      state().deleteNode(divider.id)
      const joined = resolved(light(loop.id))
      expect(joined.anchors).toHaveLength(4)
      sameCoordinates(joined.points, loop.points)
      expect(makeLayout(joined).length).toBeCloseTo(before.length, 6)
      sameCoordinates(
        makeLayout(joined).bulbs.map((b) => b.mount),
        before.bulbs.map((b) => b.mount),
      )
      history().undo()
      expect(resolved(light(loop.id))).toEqual(split)
    },
  )

test('an angled divider respects its actual height, a second cut and an intentional skip', () => {
  const { loop, scene } = roomLoop()
  const n = { ...loop, fixture: 'curtain' as const, skippedSpans: [0] }
  mount(scene, n)
  const a = partition(1, 2)
  const split = resolved(light(n.id))
  expect(split.skippedSpans).toEqual([0, 1])
  const full = makeLayout(n, scene).length
  expect(makeLayout(split).length).toBeLessThan(full - 0.4)
  state().applyNodeChanges({ update: [{ id: a.id, data: { height: 1 } }] })
  expect(makeLayout(split).length).toBeCloseTo(full, 6)
  const b = partition(4)
  expect(resolved(light(n.id)).points).toHaveLength(8)
  expect(light(n.id).skippedSpans).toEqual([0, 1, 2])
  state().deleteNode(a.id)
  state().deleteNode(b.id)
  expect(resolved(light(n.id)).skippedSpans).toEqual([0])
  expect(light(n.id).points).toEqual(n.points)
})

test('a curved divider checks cables, C9 heads and brackets without changing the saved wall path', () => {
  const { loop } = roomLoop()
  const divider = partition(3)
  const saved = light(loop.id)
  const original = makeLayout(saved)
  for (const curveOffset of [-1.8, -1.5, -0.75, 1, 1.5, 1.8]) {
    state().applyNodeChanges({ update: [{ id: divider.id, data: { curveOffset } }] })
    const current = resolved(light(loop.id))
    expect(light(loop.id)).toEqual(saved)
    const layout = makeLayout(current)
    expect(layout.runs.length).toBeGreaterThan(1)
    expect(layout.length).toBeLessThan(original.length)
    expect(layout.bulbs.length).toBeGreaterThan(original.bulbs.length * 0.7)
    const scene = state().nodes
    const volumes = wallPlacementVolumes(scene[divider.id] as WallNode, scene)
    const parts = lightObstacle(current, scene, new Set())
    expect(parts.length).toBeGreaterThan(layout.bulbs.length * 3)
    expect(parts.some((part) => volumes.some((box) => segmentIntersectsVolume(part, box)))).toBe(
      false,
    )
  }
})

test('a genuine deletion opens the loop without losing its neighbouring run or adopting a replacement', () => {
  const { loop, walls } = roomLoop()
  const wall = walls[0]!
  const dedicated = captureLightAttachments(
    StringLightNode.parse({
      ...loop,
      id: undefined,
      ...wallTop(state().nodes, wall, { ...defaultBoundary, range: 'edge' }),
    }),
    state().nodes,
  )
  state().applyNodeChanges({
    create: [{ node: dedicated as unknown as AnyNode, parentId: level.id }],
  })
  state().deleteNode(wall.id)
  expect(read(dedicated.id)).toBeUndefined()
  const open = resolved(light(loop.id))
  expect(open.closed).toBe(false)
  sameCoordinates(open.points, [...loop.points.slice(1), loop.points[0]!])
  expect(open.surfaceTargets).toHaveLength(3)
  expect(makeLayout(open).runs[0]).toHaveLength(4)
  expect(makeLayout(open).bulbs.every((b) => b.clip?.support === 'plate')).toBe(true)
  const replacement = WallNode.parse({ ...wall, id: undefined })
  state().applyNodeChanges({ create: [{ node: replacement, parentId: level.id }] })
  expect(resolved(light(loop.id))).toEqual(open)
  expect(read(dedicated.id)).toBeUndefined()
})

test('deleting opposite walls leaves two independent runs without a diagonal cable', () => {
  const { loop, walls } = roomLoop()
  state().applyNodeChanges({ delete: [walls[0]!.id, walls[2]!.id] })
  const live = resolved(light(loop.id))
  const layout = makeLayout(live)
  expect(layout.runs).toHaveLength(2)
  expect(live.surfaceTargets).toHaveLength(2)
  expect(layout.runs.every((r) => r.every((p) => p[0] === r[0]![0]))).toBe(true)
})

test('a point split on an arc keeps automatic clips, manual tangents, and an unbound extension', () => {
  const wall = WallNode.parse({
    parentId: level.id,
    start: [0, 0],
    end: [6, 0],
    curveOffset: 1,
    thickness: 0.2,
    height: 3,
  })
  const scene = { [level.id]: level, [wall.id]: wall }
  const run = captureLightAttachments(
    StringLightNode.parse({
      parentId: level.id,
      curve: 'straight',
      quickMount: 'wall',
      fixture: 'clip',
      ...wallTop(scene, wall, defaultBoundary),
    }),
    scene,
  )
  const manual = StringLightNode.parse({
    ...run,
    id: undefined,
    quickMount: undefined,
    boundary: undefined,
    curve: 'bezier',
    points: [...run.points, [7, 2, 2]],
    tangents: [{ incoming: [0, 0, 0], outgoing: [0.3, 0.6, 0.7] }, null, null],
  })
  mount(scene, run, manual)
  const before = makeLayout(run)
  const result = planWallSplitAtPoint(state().nodes, {
    levelId: level.id,
    point: [3, 1],
    radius: 2.1,
  })
  if (!result.ok) throw new Error(result.reason)
  state().applyNodeChanges(result.plan.changes)
  const auto = resolved(light(run.id))
  expect(auto.points).toHaveLength(3)
  expect(auto.surfaceTargets).toHaveLength(2)
  expect(makeLayout(auto).length).toBeCloseTo(before.length, 3)
  expect(makeLayout(auto).bulbs.every((b) => b.clip?.support === 'plate')).toBe(true)
  const after = resolved(light(manual.id))
  expect(after.tangents).toEqual(manual.tangents)
  expect(after.anchors).toHaveLength(2)
  expect(after.anchors[0]!.nodeId).not.toBe(after.anchors[1]!.nodeId)
  sameCoordinates(after.points, manual.points)
})

function compoundRoof() {
  const main = RoofSegmentNode.parse({ ...seg, roofType: 'flat' })
  const wing = RoofSegmentNode.parse({ ...main, id: undefined, width: 3, position: [1.5, 0, 2.5] })
  const scene = {
    ...hosts,
    [main.id]: main,
    [wing.id]: wing,
    [roof.id]: { ...roof, children: [main.id, wing.id] },
  }
  const path = roofEdge(scene, roof.id, defaultBoundary)
  const n = captureLightAttachments(StringLightNode.parse({ ...loop(), ...path }), scene)
  return { scene, n, wing, main }
}

test('an entire eave follows both wings and remembers a return after resize, move and rotation', () => {
  const { scene, n, wing } = compoundRoof()
  const manual = StringLightNode.parse({
    ...n,
    id: undefined,
    curve: 'bezier',
    quickMount: undefined,
    boundary: undefined,
    tangents: [{ incoming: [-0.3, 0, 0], outgoing: [0.3, 0, 0] }],
  })
  mount(scene, n, manual)
  expect(n.surfaceTargets).toHaveLength(2)
  expect(n.points).toHaveLength(8)
  for (const data of [
    { width: 3.8 },
    { position: [1.2, 0.55, 2.4] as [number, number, number] },
    { rotation: 0.46 },
  ]) {
    const prev = light(n.id)
    state().applyNodeChanges({ update: [{ id: wing.id, data }] })
    const fitted = resolved(light(n.id))
    expect(fitted.points).toEqual(roofEdge(state().nodes, roof.id, fitted.boundary!).points)
    expect(fitted.points).not.toEqual(prev.points)
    expect(read(manual.id)).toEqual(manual)
    history().undo()
    expect(light(n.id)).toEqual(prev)
    history().redo()
    expect(light(n.id).points).toEqual(fitted.points)
  }
})

test('the remaining wing closes the loop, removing the last owner also removes the fixture', () => {
  const { scene, n, wing, main } = compoundRoof()
  mount(scene, n)
  state().applyNodeChanges({ delete: [wing.id] })
  expect(light(n.id).surfaceTargets).toEqual([main.id])
  expect(resolved(light(n.id)).points).toEqual(
    roofEdge(state().nodes, main.id, defaultBoundary).points,
  )
  state().applyNodeChanges({ delete: [main.id] })
  expect(read(n.id)).toBeUndefined()
  history().undo()
  history().undo()
  expect(light(n.id)).toEqual(n)
  for (const ids of [[main.id, wing.id], [wing.id, main.id], [roof.id]]) {
    state().applyNodeChanges({ delete: ids })
    expect(read(n.id)).toBeUndefined()
    history().undo()
    expect(light(n.id)).toEqual(n)
  }
})

test('fill counts external runs once, ignoring interior seams and preserving installed sections', () => {
  const { scene, n, wing } = compoundRoof()
  const all = missingEaves(scene, level.id, [], 4)
  expect(all).toHaveLength(8)
  const onlyWing = missingEaves(scene, level.id, [wing.id], 4)
  expect(onlyWing.length).toBeGreaterThan(0)
  expect(onlyWing.every((l) => l.surfaceTargets[0] === wing.id)).toBe(true)
  mount(scene, ...onlyWing)
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(all.length - onlyWing.length)
  mount(scene, { ...n, visible: false })
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
  mount(scene, ...all)
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
})

test('editing a saved eave retains lifts and skipped sections when temporarily narrowed to a side', () => {
  const { scene, n } = compoundRoof()
  const original = {
    ...n,
    ...changeElevation(
      n,
      n.points.map((_, i) => i),
      3.04,
    ),
    skippedSpans: [0, 2, 5],
  }
  expect(editableEaveBoundary(original, scene)).toEqual(defaultBoundary)
  expect(editableEaveBoundary({ ...original, curve: 'bezier' }, scene)).toBeUndefined()
  const first = previewEave(
    scene,
    roof.id,
    { ...defaultBoundary, range: 'edge', edge: 2 },
    original,
  )
  expect(first.path.points.every((p) => Math.abs(p[1] - 3.04) < 1e-8)).toBe(true)
  expect(first.skippedSpans).toEqual([0])
  const one = { ...original, ...first.path, skippedSpans: [] }
  const back = previewEave(
    scene,
    roof.id,
    { ...defaultBoundary, distance: 0.19 },
    { ...one, ...changeElevation(one, [0, 1], 3.09) },
    first.memory,
  )
  expect(back.skippedSpans).toEqual([0, 5])
  for (const [i, p] of back.path.points.entries()) {
    expect(p[1]).toBeCloseTo(i === 2 || i === 3 ? 3.09 : 3.04, 6)
    expect(back.path.anchors[i]!.referencePosition).toEqual(p)
  }
  expect(previewEave(scene, roof.id, defaultBoundary, undefined, first.memory).path.points).toEqual(
    n.points,
  )
})

for (const offset of [
  [1.5, 0, 8],
  [1.5, 3, 2.5],
] as [number, number, number][]) {
  test(
    'detaching and rejoining a wing restores its corners, lift, omissions and start after save ' +
      offset,
    () => {
      const { scene, n, wing, main } = compoundRoof()
      const first = n.anchors.findIndex((a) => a.nodeId === wing.id)
      const path = roofEdge(scene, main.id, { ...defaultBoundary, edge: first })
      const initial = { ...n, ...path }
      expect(initial.anchors[0]!.nodeId).toBe(wing.id)
      expect(initial.surfaceTargets[0]).toBe(main.id)
      const raised = captureLightAttachments(
        {
          ...initial,
          ...changeElevation(initial, [0, 1], initial.points[0]![1] + 0.03),
          skippedSpans: [0, 1, 5],
        },
        scene,
      )
      mount(scene, raised)
      state().applyNodeChanges({ update: [{ id: wing.id, data: { position: offset } }] })
      const apart = light(n.id)
      expect(apart.surfaceTargets).toEqual([main.id])
      expect(apart.points).toHaveLength(4)
      expect(apart.boundary?.detached?.some((e) => e.first && e.skip && e.nodeId === wing.id)).toBe(
        true,
      )
      expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(4)
      const saved = JSON.parse(JSON.stringify(state().nodes))
      mount(saved, StringLightNode.parse(saved[n.id]))
      state().applyNodeChanges({ update: [{ id: wing.id, data: { position: wing.position } }] })
      const back = resolved(light(n.id))
      sameCoordinates(back.points, raised.points)
      expect(back.skippedSpans).toEqual(raised.skippedSpans)
      expect(back.boundary).toEqual(raised.boundary)
      history().undo()
      expect(light(n.id)).toEqual(apart)
      history().redo()
      sameCoordinates(resolved(light(n.id)).points, raised.points)
      history().undo()
      state().applyNodeChanges({ delete: [wing.id] })
      expect(light(n.id).boundary?.detached).toBeUndefined()
    },
  )
}

test('a loop follows its chosen wing on split and carries a whole-loop lift through rejoin', () => {
  const { scene, n, wing, main } = compoundRoof()
  const initial = captureLightAttachments(
    { ...n, ...roofEdge(scene, wing.id, defaultBoundary) },
    scene,
  )
  mount(scene, initial)
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: [1.5, 3, 2.5] } }] })
  const apart = light(n.id)
  expect(apart.surfaceTargets).toEqual([wing.id])
  expect(apart.points.every((p) => p[1] > 5)).toBe(true)
  expect(apart.boundary?.detached?.every((e) => e.nodeId === main.id)).toBe(true)
  const changed = changeElevation(apart, [0, 1, 2, 3], apart.points[0]![1] + 0.02)
  mount(state().nodes, captureLightAttachments({ ...apart, ...changed }, state().nodes))
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: wing.position } }] })
  const back = resolved(light(n.id))
  sameCoordinates(
    back.points,
    initial.points.map(([x, y, z]) => [x, y + 0.02, z]),
  )
})

test('switching roof tiers previews their own heights and restores the edited side on return', () => {
  const { scene, n, main, wing } = compoundRoof()
  const nodes = {
    ...scene,
    [wing.id]: { ...wing, position: [0, 3, 0] as [number, number, number], depth: 2 },
  }
  const base = { ...n, ...roofEdge(nodes, main.id, { ...defaultBoundary, range: 'edge', edge: 2 }) }
  const low = { ...base, ...changeElevation(base, [0, 1], 3.02), skippedSpans: [0] }
  const high = previewEave(nodes, wing.id, low.boundary, low)
  expect(high.path.closed).toBe(true)
  expect(high.path.points.every((p) => p[1] > 5)).toBe(true)
  expect(high.skippedSpans).toEqual([])
  const back = previewEave(
    nodes,
    main.id,
    high.path.boundary,
    { ...low, ...high.path, skippedSpans: [] },
    high.memory,
  )
  expect(back.path.boundary).toEqual(low.boundary)
  sameCoordinates(back.path.points, low.points)
  expect(back.skippedSpans).toEqual([0])
})

test('legacy projected loops offer a non-mutating repair only for matched automatic supports', () => {
  const { scene, n, main, wing } = compoundRoof()
  const nodes = {
    ...scene,
    [wing.id]: { ...wing, position: [1.5, 3, 2.5] as [number, number, number] },
  }
  const projection = previousRoofProjection(nodes, [main.id, wing.id])!
  const path = roofOutline(nodes, main.id, defaultBoundary, projection).path
  const legacy = captureLightAttachments({ ...n, ...path }, nodes)
  const old = structuredClone(legacy)
  const preview = splitEavePreview(legacy, nodes)!
  expect(legacy).toEqual(old)
  expect(preview.surfaceTargets).toEqual([main.id])
  expect(preview.id).toBe(legacy.id)
  expect(preview.clipAngle).toBe(legacy.clipAngle)
  expect(preview.points).toHaveLength(4)
  expect(preview.points.every((p) => p[1] < 4)).toBe(true)
  expect(splitEavePreview(preview, nodes)).toBeUndefined()
  expect(splitEavePreview({ ...legacy, curve: 'bezier' }, nodes)).toBeUndefined()
  legacy.anchors[0]!.localPosition[0] += 0.08
  expect(splitEavePreview(legacy, nodes)).toBeUndefined()
})

function twinEaves() {
  const { main, wing, scene } = compoundRoof()
  const apart = RoofSegmentNode.parse({ ...wing, position: [1.5, 0, 7] })
  const before = { ...scene, [wing.id]: apart }
  const ring = (id: string, color: string) =>
    captureLightAttachments(
      StringLightNode.parse({
        ...loop(),
        id: undefined,
        ...roofEdge(before, id, defaultBoundary),
        colors: [color],
        clipAngle: 90,
      }),
      before,
    )
  const a = ring(main.id, '#ffc154'),
    b = ring(wing.id, '#53cafa')
  mount(before, a, b)
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: wing.position } }] })
  return { a, b, apart, main, wing }
}

test('two installed eaves meet without reassigning either ring, moving unaffected lamps or filling seams', () => {
  const { a, b, main, wing, apart } = twinEaves()
  const nodes = state().nodes
  const whole = makeLayout({ ...a, ...roofEdge(nodes, main.id, defaultBoundary) }, nodes)
  const lengths = [a, b].map((original) => {
    const fitted = resolved(light(original.id))
    expect(fitted.surfaceTargets).toEqual(original.surfaceTargets)
    expect(fitted.boundary?.sections).toEqual(original.surfaceTargets)
    expect(fitted.colors).toEqual(original.colors)
    const layout = makeLayout(fitted, nodes)
    expect(layout.coveredEave).toBeTrue()
    expect(layout.bulbs.length).toBeGreaterThan(0)
    if (original === a) {
      const before = makeLayout(a, nodes)
      const earlier = new Map(before.bulbs.map((l) => [l.station, l.mount]))
      for (const l of layout.bulbs) expect(l.mount).toEqual(earlier.get(l.station)!)
    }
    return layout.length
  })
  expect(lengths[0]! + lengths[1]!).toBeLessThan(whole.length)
  expect(lengths[0]! + lengths[1]!).toBeGreaterThan(whole.length - 0.15)
  expect(missingEaves(nodes, level.id, [], 4)).toHaveLength(0)
  history().undo()
  expect(light(b.id)).toEqual(b)
  history().redo()
  expect(light(b.id).boundary?.sections).toEqual([wing.id])
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: apart.position } }] })
  for (const original of [a, b]) {
    const after = light(original.id)
    expect(after.boundary?.sections).toBeUndefined()
    expect(after.surfaceTargets).toEqual(original.surfaceTargets)
    sameCoordinates(after.points, original.points)
  }
})

test('a covered ring is dormant, deleting its support removes only that ring and undo restores both', () => {
  const { a, b, main, wing } = twinEaves()
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: [0, 0, 0], depth: 2 } }] })
  const covered = light(b.id)
  expect(covered.surfaceTargets).toEqual([wing.id])
  const layout = makeLayout(covered, state().nodes)
  expect(layout.length).toBe(0)
  expect(layout.bulbs).toHaveLength(0)
  expect(layout.runs).toHaveLength(0)
  state().applyNodeChanges({ delete: [wing.id] })
  expect(read(b.id)).toBeUndefined()
  expect(light(a.id).surfaceTargets).toEqual([main.id])
  expect(light(a.id).boundary?.sections).toBeUndefined()
  history().undo()
  expect(light(b.id)).toEqual(covered)
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: [0, 0, 7] } }] })
  expect(makeLayout(light(b.id), state().nodes).length).toBeGreaterThan(10)
})

test('single edge skips a concealed side and returns to its own exposed perimeter', () => {
  const { b, wing } = twinEaves()
  state().applyNodeChanges({ update: [{ id: wing.id, data: { position: [0, 0, 2.5] } }] })
  const node = light(b.id)
  const next = previewEave(
    state().nodes,
    wing.id,
    { ...node.boundary!, range: 'edge', edge: 2 },
    node,
  )
  expect(next.path.boundary?.edge).not.toBe(2)
  expect(makeLayout({ ...node, ...next.path }, state().nodes).bulbs.length).toBeGreaterThan(0)
  const restored = previewEave(
    state().nodes,
    wing.id,
    { ...next.path.boundary!, range: 'loop' },
    { ...node, ...next.path },
    next.memory,
  )
  sameCoordinates(restored.path.points, node.points)
  expect(restored.path.boundary?.sections).toEqual([wing.id])
})

for (const fixture of ['icicle', 'curtain'] as const)
  test(
    fixture + ' columns stop above the actual lower roof, resuming their full length on removal',
    () => {
      const { main, wing, scene } = compoundRoof()
      const stacked = {
        ...scene,
        [wing.id]: RoofSegmentNode.parse({ ...wing, position: [0, 3, 0], depth: 2 }),
      }
      const n = captureLightAttachments(
        StringLightNode.parse({
          ...loop(),
          ...roofEdge(stacked, wing.id, defaultBoundary),
          fixture,
          hemStyle: fixture === 'icicle' ? 'icicle' : 'even',
          dropLength: 3.6,
        }),
        stacked,
      )
      mount(stacked, n)
      const layout = makeLayout(n, state().nodes)
      expect(layoutDependencies(n, state().nodes)).toContain(main)
      expect(layout.roofColumns ?? 0).toBeGreaterThan(0)
      expect(layout.bulbs.length).toBeGreaterThan(0)
      expect(Math.min(...layout.bulbs.map((l) => l.position[1]))).toBeGreaterThan(3.15)
      if (fixture === 'curtain') expect(layout.effectiveDropLength!).toBeLessThan(3.6)
      else expect(layout.effectiveDropLength!).toBeCloseTo(3.6, 5)
      state().applyNodeChanges({ delete: [main.id] })
      const free = makeLayout(light(n.id), state().nodes)
      expect(free.roofColumns).toBeUndefined()
      expect(Math.min(...free.bulbs.map((l) => l.position[1]))).toBeLessThan(3)
      expect(light(n.id).dropLength).toEqual(3.6)
      history().undo()
      expect(makeLayout(light(n.id), state().nodes).roofColumns).toEqual(layout.roofColumns)
    },
  )

function adjacentRoofs(x: number, z: number) {
  const { main, wing } = compoundRoof()
  const other = RoofNode.parse({ ...roof, id: undefined, children: [wing.id] })
  const second = RoofSegmentNode.parse({ ...wing, parentId: other.id, position: [x, 0, z] })
  const scene: Record<string, AnyNode> = {
    ...hosts,
    [level.id]: { ...level, children: [roof.id, other.id] },
    [main.id]: main,
    [other.id]: other,
    [second.id]: second,
  }
  const ring = (id: string) =>
    captureLightAttachments(
      StringLightNode.parse({
        ...loop(),
        id: undefined,
        ...roofEdge(scene, id, defaultBoundary),
        clipAngle: 90,
      }),
      scene,
    )
  return { scene, other, main, second, a: ring(main.id), b: ring(second.id) }
}

test('separate roof objects expose their own runs and restore unchanged anchors after a neighbour moves', () => {
  const { scene, other, main, second, a, b } = adjacentRoofs(1.5, 2.5)
  mount(scene, a, b)
  const before = makeLayout(a, state().nodes)
  expect(before.coveredEave).toBeTrue()
  expect(before.bulbs.length).toBeGreaterThan(0)
  expect(makeLayout(b, state().nodes).coveredEave).toBeTrue()
  expect(missingEaves(state().nodes, level.id, [], 4)).toHaveLength(0)
  expect(layoutDependencies(a, state().nodes)).toContain(second)
  expect(lightPlanDependencies(a, state().nodes)).toContain(other.id)
  state().applyNodeChanges({ update: [{ id: other.id, data: { position: [18, 2.5, -3] } }] })
  expect(makeLayout(light(a.id), state().nodes).length).toBeGreaterThan(before.length)
  expect(light(a.id).anchors).toEqual(a.anchors)
  expect(light(a.id).surfaceTargets).toEqual([main.id])
  expect(light(b.id).surfaceTargets).toEqual([second.id])
  history().undo()
  expect(makeLayout(light(a.id), state().nodes).length).toBeCloseTo(before.length, 6)
  state().applyNodeChanges({ delete: [other.id] })
  expect(read(b.id)).toBeUndefined()
  expect(light(a.id).anchors).toEqual(a.anchors)
})

test('facing clips reserve their arm length across a narrow air gap without recursive layout', () => {
  const { scene, a, b } = adjacentRoofs(5.4, 0)
  mount(scene, a, b)
  const both = state().nodes
  const facing = makeLayout(a, both)
  expect(lightPlanDependencies(a, both).map(String)).toContain(b.id)
  expect(lightPlanDependencies(b, both).map(String)).toContain(a.id)
  expect(facing.coveredEave).toBeTrue()
  expect(makeLayout(b, both).coveredEave).toBeTrue()
  const hidden = { ...both, [b.id]: { ...both[b.id as AnyNodeId]!, visible: false } }
  expect(lightPlanDependencies(a, hidden).map(String)).not.toContain(b.id)
  expect(makeLayout(a, hidden).length).toBeGreaterThan(facing.length)
  expect(makeLayout(a, both).length).toBe(facing.length)
})

test('a curtain follows the physical storey height, excludes other buildings and keeps the requested drop', () => {
  const { scene, other, main, second } = adjacentRoofs(0, 0)
  const building = BuildingNode.parse({})
  const upper = LevelNode.parse({
    parentId: building.id,
    level: 1,
    baseElevation: 0.5,
    children: [other.id],
  })
  const ground = LevelNode.parse({
    ...level,
    parentId: building.id,
    height: 2.5,
    children: [roof.id],
  })
  const stack: Record<string, AnyNode> = {
    ...scene,
    [building.id]: { ...building, children: [ground.id, upper.id] },
    [ground.id]: ground,
    [upper.id]: upper,
    [other.id]: { ...other, parentId: upper.id },
    [second.id]: { ...second, depth: 2 },
  }
  const curtain = captureLightAttachments(
    StringLightNode.parse({
      ...loop(),
      parentId: upper.id,
      ...roofEdge(stack, second.id, defaultBoundary),
      fixture: 'curtain',
      dropLength: 3.6,
    }),
    stack,
  )
  const limited = makeLayout(curtain, stack)
  expect(limited.roofColumns ?? 0).toBeGreaterThan(0)
  expect(limited.effectiveDropLength!).toBeLessThan(3)
  expect(lightPlanDependencies(curtain, stack)).toContain(main.id)
  mount(stack, curtain)
  for (const fixture of ['curtain', 'icicle'] as const) {
    const manual = StringLightNode.parse({
      ...releaseGuide(curtain),
      fixture,
      curve: 'bezier',
      hemStyle: fixture === 'icicle' ? 'icicle' : 'even',
    })
    expect(manual.quickMount).toBeUndefined()
    expect(makeLayout(manual, stack).roofColumns ?? 0).toBeGreaterThan(0)
    expect(lightPlanDependencies(manual, stack)).toContain(main.id)
    expect(
      makeLayout(manual, { ...stack, [ground.id]: { ...ground, visible: false } }).roofColumns,
    ).toBeUndefined()
  }
  const neighbour = BuildingNode.parse({ children: [ground.id] })
  for (const change of [{ height: 5 }, { visible: false }, { parentId: neighbour.id }]) {
    const moved = { ...stack, [neighbour.id]: neighbour, [ground.id]: { ...ground, ...change } }
    expect(makeLayout(curtain, moved).roofColumns).toBeUndefined()
  }
  expect(curtain.dropLength).toBe(3.6)
})

test('continuing a cropped side through Bézier starts on its first exposed lamp and recaptures the new support', () => {
  const { scene, a, b, second } = adjacentRoofs(1.5, 2.5)
  const edge = roofEdge(scene, second.id, { ...defaultBoundary, range: 'edge', edge: 3 })
  const side = captureLightAttachments(
    StringLightNode.parse({ ...b, ...edge, spacing: 0.28 }),
    scene,
  )
  mount(scene, a, side)
  const nodes = state().nodes
  const before = makeLayout(side, nodes)
  expect(before.coveredEave).toBeTrue()
  const next = captureLightAttachments(
    StringLightNode.parse({ ...releaseGuide(side), curve: 'bezier' }),
    nodes,
  )
  expect(next.quickMount).toBeUndefined()
  expect(next.boundary).toBeUndefined()
  expect(next.spanKinds).toEqual(['bezier'])
  expect(next.clipMount).toBe('edge')
  expect(next.points[0]).not.toEqual(side.points[0])
  expect(next.anchors[0]!.attachment).not.toEqual(side.anchors[0]!.attachment)
  expect(next.anchors[0]!.nodeId).toEqual(second.id)
  const after = makeLayout(resolved(next), nodes)
  expect(after.bulbs.length).toBeGreaterThan(0)
  expect(after.bulbs.every((l) => l.clip?.support === 'edge')).toBeTrue()
  sameCoordinates(
    after.bulbs.map((l) => l.mount),
    before.bulbs.map((l) => l.mount),
  )
  expect(light(side.id)).toEqual(side)
  const occupied = missingEaves(nodes, level.id, [second.id], 4)
  mount(scene, a, next)
  expect(missingEaves(state().nodes, level.id, [second.id], 4)).toHaveLength(occupied.length)
  const free = StringLightNode.parse({
    ...next,
    points: [next.points[0], [0, 5, 0], next.points[1]],
    anchors: [next.anchors[0], { ...next.anchors[1], index: 2 }],
  })
  mount(scene, a, free)
  expect(missingEaves(state().nodes, level.id, [second.id], 4)).toHaveLength(occupied.length + 1)
})

test('a masked loop opens at the gap and keeps the corner across its saved start', () => {
  const { scene, a, b } = adjacentRoofs(5.4, 0)
  mount(scene, a, b)
  const next = releaseGuide(a)
  expect(next.closed).toBeFalse()
  expect(next.points).toHaveLength(4)
  expect(next.points.filter((p) => p === a.points[0])).toHaveLength(1)
  expect(next.anchors.map((a) => a.index)).toEqual([0, 1, 2, 3])
  expect(makeLayout(next, state().nodes).length).toBeLessThan(makeLayout(a, state().nodes).length)
})
