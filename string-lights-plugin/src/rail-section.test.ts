import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  type AnyNodeId,
  FenceNode,
  getFenceProfile,
  getFenceRun,
  LevelNode,
  nodeRegistry,
  openSectionPoint,
  registerNode,
  useScene,
} from '@pascal-app/core'
import { fenceDefinition } from '@pascal-app/nodes'
import { createBoundedSurfaceProximityQuery, generateFenceSlotGeometries } from '@pascal-app/viewer'
import { BoxGeometry, Group, Line3, Matrix4, Mesh, Vector3 } from 'three'
import { captureLightAttachments } from './attachment'
import { surfaceOffset } from './bulb-shape'
import { changeLightNode } from './commands'
import { stringLightDefinition } from './definition'
import { lampCollisionBounds } from './geometry'
import { makeLayout } from './layout'
import { bulbLook, layoutOnHost } from './quick-layout'
import { LightSettings, StringLightNode } from './schema'
import { checkLightSurfaceClearance } from '../test/clearance-probe'

const level = LevelNode.parse({ level: 0 })
const fence = FenceNode.parse({
  parentId: level.id,
  start: [0, 0],
  end: [4, 0],
  style: 'rail',
  height: 1.4,
  thickness: 0.14,
  topRailHeight: 0.04,
  baseStyle: 'floating',
  postSpacing: 0.55,
})
const fixture = LightSettings.parse({
  ...bulbLook('c9'),
  cableRadius: 0.004,
  fixture: 'clip',
  clipAngle: 90,
  spacing: 0.28,
})
const original = useScene.getState()
let restore: () => void
beforeEach(() => {
  restore = nodeRegistry._snapshot()
  for (const d of [stringLightDefinition, fenceDefinition])
    if (!nodeRegistry.get(d.kind)) registerNode(d as unknown as AnyNodeDefinition)
})
afterEach(() => {
  useScene.setState(original)
  useScene.temporal.getState().clear()
  restore()
})
function model(host: FenceNode = fence) {
  const group = new Group()
  for (const [name, geometry] of Object.entries(generateFenceSlotGeometries(host))) {
    const mesh = new Mesh(geometry)
    mesh.name = name
    group.add(mesh)
  }
  return { id: host.id, object: group }
}
function place(host: FenceNode, cross: number, inset = 0, other?: FenceNode) {
  const nodes: Record<string, AnyNode> = { [level.id]: level, [host.id]: host }
  if (other) nodes[other.id] = other
  const path = layoutOnHost(
    nodes,
    host.id,
    true,
    0,
    undefined,
    {
      bulbSize: 2 * surfaceOffset(fixture, new Vector3(0, 0, 1)),
      cableRadius: fixture.cableRadius,
    },
    undefined,
    { side: cross < 0 ? -1 : 1, range: 'outline', clip: true, railSeat: { cross, inset } },
  )
  const node = captureLightAttachments(
    StringLightNode.parse({
      ...path,
      ...bulbLook('c9'),
      fixture: 'clip',
      spacing: 0.28,
      clipAngle: 90,
      cableRadius: 0.004,
      parentId: level.id,
    }),
    nodes,
  )
  const state = {
    ...nodes,
    [level.id]: { ...level, children: [host.id, node.id] as typeof level.children },
    [node.id]: node as unknown as AnyNode,
  }
  useScene.setState({
    nodes: state,
    rootNodeIds: [level.id],
    readOnly: false,
    dirtyNodes: new Set(),
  })
  useScene.temporal.getState().resume()
  useScene.temporal.getState().clear()
  return node
}
const read = (id: string) => StringLightNode.parse(useScene.getState().nodes[id as AnyNodeId])

test('continuous three-face motion stays exactly one wire radius from the open profile', () => {
  const p = getFenceProfile(fence)
  expect(p.railDepth).toBeCloseTo(0.077)
  expect(p.topRailHeight).toBeCloseTo(0.034)
  let prior: ReturnType<typeof openSectionPoint> | undefined
  for (let i = -300; i <= 300; i++) {
    const q = openSectionPoint(p.railDepth, p.topRailHeight, i / 100, 0.004)
    expect(Math.hypot(q.x - q.u, q.y - q.v)).toBeCloseTo(0.004, 8)
    expect(q.v).toBeGreaterThanOrEqual(-p.topRailHeight)
    if (prior) expect(Math.hypot(q.x - prior.x, q.y - prior.y)).toBeLessThan(0.0004)
    prior = q
  }
})
test('wire seats against the rendered rail slots for all styles, including a raised rail', () => {
  for (const style of ['slat', 'rail', 'privacy', 'horizontal'] as const) {
    const host = { ...fence, style, groundClearance: 0.17 }
    const target = model(host)
    const query = createBoundedSurfaceProximityQuery([target])
    const cap = createBoundedSurfaceProximityQuery([
      { id: host.id, object: target.object.children.find((o) => o.name === 'rail')! },
    ])
    for (const cross of [-3, -2.15, -1.6, -1, 0, 0.5, 1.6, 2.5, 3]) {
      const n = place(host, cross, 0.001)
      const p = new Vector3(...n.points[Math.floor(n.points.length / 2)]!)
      const hit = cap(new Line3(p, p), 0.02)
      // A post or board can meet the wire before the edge of the cap.
      expect(query(new Line3(p, p), 0.02)?.distance).toBeLessThanOrEqual(
        n.cableRadius - 0.001 + 0.00001,
      )
      expect(hit?.distance).toBeCloseTo(n.cableRadius - 0.001, 5)
    }
  }
})
test('contacts on the host never hide a second obstacle or excuse a buried bulb', () => {
  const host = model(),
    n = place(fence, 2.5)
  const check = (n: StringLightNode, extra: { id: string; object: Mesh }[] = []) =>
    checkLightSurfaceClearance(
      n,
      new Matrix4(),
      lampCollisionBounds(n),
      createBoundedSurfaceProximityQuery([host, ...extra]),
    )
  expect(check(n).collisions).toBe(0)
  const box = new Mesh(new BoxGeometry(0.02, 0.02, 0.02))
  box.position.fromArray(n.points[0]!).x = 0.13
  expect(check(n, [{ id: 'another', object: box }]).conflictIds.has('another')).toBe(true)
  expect(check({ ...n, clipAngle: -90 }).conflictIds.has(fence.id)).toBe(true)
})
test('corner trimming is independent from rail seating and retains the selected fence', () => {
  const neighbour = FenceNode.parse({ ...fence, id: undefined, start: [0, 0], end: [0, 3] })
  const n = place(fence, 2.2, 0, neighbour)
  expect(n.points[0]![0]).toBeGreaterThan(0.07)
  expect(n.points.at(-1)![0]).toBeCloseTo(4)
  expect(n.anchors.every((a) => a.nodeId === fence.id)).toBe(true)
  const result = checkLightSurfaceClearance(
    n,
    new Matrix4(),
    lampCollisionBounds(n),
    createBoundedSurfaceProximityQuery([model(fence), model(neighbour)]),
  )
  expect(result.collisions).toBe(0)
})

test('curved cable follows the rendered rail chords, including intermediate samples', () => {
  for (const host of [
    FenceNode.parse({ ...fence, curveOffset: 0.65 }),
    FenceNode.parse({
      ...fence,
      path: [
        [0, 0],
        [2, 1],
        [4, 0],
      ],
    }),
  ]) {
    const rail = model(host).object.children.find((o) => o.name === 'rail')!
    const query = createBoundedSurfaceProximityQuery([{ id: host.id, object: rail }])
    for (const cross of [2.3, -2.3, 1.5]) {
      const n = place(host, cross)
      expect(n.curve).toBe('bezier')
      let gap = -1
      const { cable } = makeLayout(n)
      for (const p of cable) {
        const v = new Vector3(...p)
        gap = Math.max(gap, (query(new Line3(v, v), 0.015)?.distance ?? 1) - n.cableRadius)
      }
      expect(gap).toBeLessThan(0.00001)
    }
  }
})
test('profile changes and undo preserve the chosen face, wire contact and insertion', () => {
  const n = place(fence, -2.5, 0.002)
  const resized = {
    height: 1.85,
    topRailHeight: 0.08,
    thickness: 0.2,
    end: [5, 0] as [number, number],
  }
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  let flush: FrameRequestCallback | undefined
  try {
    globalThis.requestAnimationFrame = (fn) => {
      flush = fn
      return 1
    }
    globalThis.cancelAnimationFrame = () => {
      flush = undefined
    }
    useScene.getState().updateNode(fence.id, resized)
    flush?.(0)
  } finally {
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
  }
  const after = read(n.id)
  expect(after.points[0]![2]).toBeCloseTo(-0.057, 6)
  expect(after.points[0]![1]).toBeCloseTo(1.85 - 0.034, 6)
  expect(after.points.at(-1)![0]).toBeCloseTo(5)
  expect(after.railSeat).toEqual(n.railSeat)
  expect(after.anchors.every((a) => a.attachment?.nodeId === fence.id)).toBe(true)
  useScene.temporal.getState().undo()
  expect(read(n.id).points).toEqual(n.points)
  useScene.temporal.getState().redo()
  expect(read(n.id).points).toEqual(after.points)
})
test('a new cable radius refits the cap, while manual anchor edits stay manual', () => {
  const n = place(fence, 0)
  const changed = changeLightNode(n, { cableRadius: 0.0018 })
  expect(changed.points[0]![1]).toBeCloseTo(1.4018, 6)
  expect(changed.points[0]![2]).toBeCloseTo(0)
  expect(
    changeLightNode(n, { points: n.points.map((p) => [p[0], p[1] + 0.1, p[2]]) }).points[0]![1],
  ).toBeCloseTo(1.504)
  expect(makeLayout(n).bulbs.length).toBeGreaterThan(5)
})

test('projecting horizontal post caps leave gaps in lamp stations, never in the conductor', () => {
  const horizontal = { ...fence, style: 'horizontal' as const, postCap: 'pyramid' as const }
  const n = place(horizontal, 0)
  const layout = makeLayout(n)
  expect(layout.bulbs.length).toBeGreaterThan(3)
  expect(layout.bulbs.length).toBeLessThan(layout.requested)
  expect(layout.runs[0]).toEqual(layout.cable)
  const result = checkLightSurfaceClearance(
    n,
    new Matrix4(),
    lampCollisionBounds(n),
    createBoundedSurfaceProximityQuery([model(horizontal)]),
  )
  expect(result.collisions).toBe(0)
})

const connected = (start: [number, number], end: [number, number]) =>
  FenceNode.parse({ ...fence, id: undefined, start, end })
const rightRail = connected([4, 3], [4, 0])
const backRail = connected([0, 3], [4, 3])
const leftRail = connected([0, 0], [0, 3])
const court = [fence, rightRail, backRail, leftRail]
function slide(
  host: FenceNode,
  rails: FenceNode[],
  shift: number,
  portion = 1,
  all = false,
  cross = 2.4,
  product = fixture,
) {
  const nodes: Record<string, AnyNode> = { [level.id]: level }
  for (const rail of rails) nodes[rail.id] = rail
  const path = layoutOnHost(
    nodes,
    host.id,
    true,
    0,
    undefined,
    {
      bulbSize: 2 * surfaceOffset(product, new Vector3(0, 0, 1)),
      cableRadius: product.cableRadius,
    },
    undefined,
    {
      side: cross < 0 ? -1 : 1,
      range: 'outline',
      clip: product.fixture === 'clip',
      railSeat: { cross, inset: 0.001, run: { all, shift, portion } },
    },
  )
  const node = captureLightAttachments(
    StringLightNode.parse({
      ...product,
      curve: path.curve,
      closed: path.closed,
      tangents: path.tangents,
      anchors: path.anchors,
      points: path.points,
      quickMount: 'fence',
      surfaceTargets: path.surfaceTargets,
      railSeat: path.railSeat,
      fenceSide: path.fenceSide,
      parentId: level.id,
    }),
    nodes,
  )
  useScene.setState({
    nodes: {
      ...nodes,
      [level.id]: {
        ...level,
        children: [...rails.map((f) => f.id), node.id] as typeof level.children,
      },
      [node.id]: node as unknown as AnyNode,
    },
    rootNodeIds: [level.id],
    readOnly: false,
    dirtyNodes: new Set(),
  })
  useScene.temporal.getState().resume()
  useScene.temporal.getState().clear()
  return node
}
test('native rail walking keeps the selected direction and stops at forks, hidden ends and steps', () => {
  const run = getFenceRun(fence, court, 1e-5)
  expect(run.closed).toBe(true)
  expect(run.parts.map((p) => p.reverse)).toEqual([false, true, true, true])
  const fork = connected([4, 0], [6, 0])
  expect(getFenceRun(fence, [rightRail, fork], 1e-5, (f) => f.id !== fork.id).parts).toHaveLength(1)
  for (const second of [
    { ...rightRail, visible: false },
    { ...rightRail, height: 2 },
    { ...rightRail, thickness: 0.25 },
    connected([4, 0.002], [4, 3]),
    { ...rightRail, style: 'horizontal' as const },
  ]) {
    const n = slide(fence, [fence, second], 0, 1, true)
    expect(n.surfaceTargets).toEqual([fence.id])
    expect(n.closed).toBe(false)
  }
})
test('a partial selection walks onto reversed rails and across either side of the seam at constant length', () => {
  for (const cross of [0, -2.2, 2.2]) {
    const baseline = slide(fence, court, 0, 0.65, false, cross)
    const length = makeLayout(baseline).length
    for (const shift of [-3, -1.8, -0.05, 0.4, 1.6, 2.7, 5]) {
      const light = slide(fence, court, shift, 0.65, false, cross)
      const layout = makeLayout(light)
      expect(layout.length).toBeCloseTo(length, 6)
      expect(light.anchors.every((a) => a.nodeId === a.attachment?.nodeId)).toBe(true)
      if (Math.abs(shift) > 1.5) expect(light.surfaceTargets.length).toBeGreaterThan(1)
      const cast = createBoundedSurfaceProximityQuery(court.map((f) => model(f)))
      const result = checkLightSurfaceClearance(
        light,
        new Matrix4(),
        lampCollisionBounds(light),
        cast,
      )
      expect(result.collisions).toBe(0)
      expect(result.lampContact).toBeUndefined()
      expect(layout.bulbs.length).toBeGreaterThan(2)
    }
  }
})
test('an occupied corner does not excuse a second obstacle on a different rail', () => {
  const n = slide(fence, court, 0.04, 1, true, 0)
  const targets = court.map((f) => model(f))
  const block = new Mesh(new BoxGeometry(0.12, 0.12, 0.12))
  const pt = n.anchors.find((a) => a.nodeId === backRail.id)!
  block.position.fromArray(pt.localPosition)
  const query = createBoundedSurfaceProximityQuery([...targets, { id: 'obstacle', object: block }])
  expect(
    checkLightSurfaceClearance(n, new Matrix4(), lampCollisionBounds(n), query).conflictIds.has(
      'obstacle',
    ),
  ).toBe(true)
})
test('a complete loop rotates the lights without moving supports or duplicating a corner', () => {
  const n = slide(fence, court, 0, 1, true, 0)
  const shifted = slide(fence, court, 0.04, 1, true, 0)
  expect(shifted.closed).toBe(true)
  expect(shifted.points).toEqual(n.points)
  expect(shifted.anchors).toEqual(n.anchors)
  expect(makeLayout(shifted).cable).toEqual(makeLayout(n).cable)
  expect(makeLayout(shifted).bulbs[0]!.mount).not.toEqual(makeLayout(n).bulbs[0]!.mount)
  expect(n.points[0]).not.toEqual(n.points.at(-1))
})
test('bounded runs stop at either end and full runs keep the wire fixed', () => {
  const rails = [fence, rightRail]
  const left = slide(fence, rails, -100, 0.5, false, 0),
    right = slide(fence, rails, 100, 0.5, false, 0)
  expect(left.points[0]![0]).toBeCloseTo(0)
  expect(right.points.at(-1)![2]).toBeCloseTo(3)
  expect(makeLayout(left).length).toBeCloseTo(makeLayout(right).length, 6)
  const single = slide(fence, [fence], 0),
    shifted = slide(fence, [fence], 0.015)
  expect(shifted.points).toEqual(single.points)
  expect(makeLayout(shifted).bulbs[0]!.mount[0]).toBeCloseTo(0.015)
})
test('a shifted curved section follows the physical chords and survives a product change', () => {
  for (const f of [
    FenceNode.parse({ ...fence, curveOffset: 1 }),
    FenceNode.parse({
      ...fence,
      path: [
        [0, 0],
        [2, 1],
        [4, 0],
      ],
    }),
  ]) {
    const n = slide(f, [f], 0.45, 0.55)
    expect(n.curve).toBe('bezier')
    const m = changeLightNode(n, { cableRadius: 0.0006 })
    expect(m.railSeat?.run).toEqual(n.railSeat?.run)
    expect(m.points).not.toEqual(n.points)
    const target = model(f)
    const cast = createBoundedSurfaceProximityQuery([
      { id: f.id, object: target.object.children.find((o) => o.name === 'rail')! },
    ])
    const line = new Line3()
    for (const p of makeLayout(m).cable) {
      line.start.fromArray(p)
      line.end.copy(line.start)
      expect(cast(line, 0.01)?.distance).toBeLessThanOrEqual(m.cableRadius + 1e-6)
    }
  }
})
test('removing the picked rail opens the loop on the remaining sides and undo restores the original', () => {
  const n = slide(fence, court, 0.17, 1, true)
  useScene.getState().deleteNode(fence.id)
  const remaining = read(n.id)
  expect(remaining.surfaceTargets).toHaveLength(3)
  expect(remaining.surfaceTargets).not.toContain(fence.id)
  expect(remaining.railSeat?.cross).toBeCloseTo(-2.4)
  expect(remaining.closed).toBe(false)
  expect(remaining.missingSupports?.length ?? 0).toBe(0)
  expect(
    remaining.points.every(([x, , z]) => z > 2.9 || Math.min(Math.abs(x), Math.abs(x - 4)) < 0.1),
  ).toBe(true)
  expect(makeLayout(remaining).length).toBeLessThan(10.1)
  useScene.temporal.getState().undo()
  expect(read(n.id)).toEqual(n)
  useScene.temporal.getState().redo()
  expect(read(n.id)).toEqual(remaining)
  useScene.getState().deleteNodes([rightRail.id, backRail.id, leftRail.id])
  expect(useScene.getState().nodes[n.id as AnyNodeId]).toBeUndefined()
})

test('widening the yard refits the other three sides together, leaving the picked rail in place', () => {
  const n = slide(fence, court, 0.17, 1, true)
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  let flush: FrameRequestCallback | undefined
  try {
    globalThis.requestAnimationFrame = (fn) => {
      flush = fn
      return 1
    }
    globalThis.cancelAnimationFrame = () => {
      flush = undefined
    }
    useScene.getState().updateNodes([
      { id: rightRail.id, data: { start: [4, 5] } },
      { id: backRail.id, data: { start: [0, 5], end: [4, 5] } },
      { id: leftRail.id, data: { end: [0, 5] } },
    ])
    flush?.(0)
  } finally {
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
  }
  const changed = read(n.id)
  expect(changed.closed).toBe(true)
  expect(changed.railSeat).toEqual(n.railSeat)
  expect(makeLayout(changed).length - makeLayout(n).length).toBeCloseTo(4, 6)
  expect(changed.anchors.every((a) => a.attachment?.nodeId === a.nodeId)).toBe(true)
  useScene.temporal.getState().undo()
  expect(read(n.id)).toEqual(n)
  useScene.temporal.getState().redo()
  expect(read(n.id)).toEqual(changed)
})
