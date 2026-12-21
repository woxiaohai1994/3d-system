import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  type AnyNodeId,
  DoorNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { captureLightAttachments } from './attachment'
import { refitBoundary } from './boundary-refit'
import { changeLightNode } from './commands'
import { stringLightDefinition } from './definition'
import { automaticFrame, type FrameRange, frameGuide, refitFrame } from './frame-guide'
import { draftPath } from './drafting'
import { buildCable, cableRuns, pathGaps, makeLayout } from './layout'
import { linkedSag, pathHandles } from './light-path'
import { bendAroundOpenings } from './opening-detour'
import { planLightContext } from './plan-light'
import { bulbLook, layoutOnHost } from './quick-layout'
import { resolveLightNode } from './resolved-light'
import { StringLightNode } from './schema'

const level = LevelNode.parse({ level: 0 })
const wall = WallNode.parse({
  parentId: level.id,
  start: [-3, 0],
  end: [3, 0],
  height: 3.25,
  thickness: 0.18,
})
const arch = WindowNode.parse({
  parentId: wall.id,
  wallId: wall.id,
  position: [3, 1.57, 0],
  width: 2.05,
  height: 2.05,
  windowType: 'fixed',
  openingShape: 'arch',
  archHeight: 0.93,
  sill: false,
})
const rounded = WindowNode.parse({
  ...arch,
  openingShape: 'rounded',
  openingRadiusMode: 'individual',
  openingCornerRadii: [0.85, 0.32, 0.15, 0.48],
})
function scene(host: WindowNode | DoorNode) {
  return { [level.id]: level, [wall.id]: wall, [host.id]: host }
}
function install(host: WindowNode | DoorNode, range: FrameRange = 'outline') {
  const nodes = scene(host)
  const settings = layoutOnHost(nodes, host.id, false, 0, undefined, undefined, undefined, {
    range,
    clip: false,
  })
  return captureLightAttachments(StringLightNode.parse({ ...settings, parentId: level.id }), nodes)
}
test('arched supports lie on the offset ellipse and use the editable Bezier path', () => {
  const n = install(arch, 'top')
  expect(n.frameRange).toBe('top')
  expect(n.closed).toBe(false)
  expect(n.curve).toBe('bezier')
  expect(n.points.length).toBeGreaterThan(4)
  expect(n.tangents).toHaveLength(n.points.length)
  const inset = arch.frameThickness / 2
  const w = arch.width / 2 - inset,
    rise = arch.archHeight! - inset
  const samples = makeLayout(n, scene(arch)).cable
  expect(samples.length).toBeGreaterThan(n.points.length)
  for (const [x, y] of samples) {
    let distance = Infinity
    for (let i = 0; i <= 256; i++) {
      const a = (i * Math.PI) / 256
      distance = Math.min(
        distance,
        Math.hypot(
          x - w * Math.cos(a),
          y - arch.position[1] - arch.height / 2 + inset + rise * (1 - Math.sin(a)),
        ),
      )
    }
    expect(distance).toBeLessThan(0.007)
  }
})

for (const windowType of ['bow', 'bay'] as const)
  test(
    windowType +
      ' lights follow real exterior panes including clip plates and stay flat on the inside',
    () => {
      const host = WindowNode.parse({ ...arch, windowType, openingShape: 'arch', sill: true })
      const nodes = scene(host)
      const geometry = {
        ...nodes,
        [level.id]: { ...level, children: [wall.id] },
        [wall.id]: { ...wall, children: [host.id] },
      }
      const outline = install(host)
      expect(automaticFrame(outline, geometry)).toBeDefined()
      expect(outline.closed).toBe(true)
      expect(outline.curve).toBe(windowType === 'bow' ? 'bezier' : 'straight')
      for (const range of ['outline', 'top'] as const) {
        const inside = frameGuide(geometry, host, range, 0.03, false, -1).path
        expect(inside.points.every((p) => p[2] === inside.points[0]![2])).toBe(true)
        expect(inside.points[0]![2]).toBeLessThan(0)
      }
      const clips = changeLightNode(outline, { ...bulbLook('c9'), fixture: 'clip' }, geometry)
      expect(clips.points.length).toBeGreaterThan(4)
      expect(Math.max(...clips.points.map((p) => p[2]))).toBeGreaterThan(host.frameDepth / 2 + 0.1)
      expect(clips.frameSeat).toEqual(outline.frameSeat)
      const curtain = changeLightNode(outline, { fixture: 'curtain', dropLength: 1.5 }, geometry)
      expect(automaticFrame(curtain, geometry)).toBeDefined()
      const layout = makeLayout(curtain, geometry)
      expect(layout.skippedColumns).toBe(0)
      const ends = layout.bulbs.filter((b) => b.weight === 1)
      expect(ends.length).toBeGreaterThanOrEqual(15)
      expect(ends[Math.floor(ends.length / 2)]!.position[2]).toBeGreaterThan(
        Math.max(...curtain.points.map((p) => p[2])),
      )
      expect(ends[0]!.position[2]).toBeLessThan(0.2)
      const resized = { ...host, width: 2.55 }
      const next = refitFrame(
        curtain,
        geometry,
        { ...geometry, [host.id]: resized },
        new Set([host.id]),
      )
      expect(Math.max(...next!.points.map((p) => p[2]))).toBeGreaterThan(
        Math.max(...curtain.points.map((p) => p[2])),
      )
    },
  )
test('full circles and asymmetric outlines close once, preserving each corner when changing the range', () => {
  const circle = WindowNode.parse({
    ...arch,
    openingShape: 'rounded',
    cornerRadius: arch.width / 2,
  })
  const loop = install(circle)
  expect(loop.closed).toBe(true)
  expect(loop.spanKinds).toHaveLength(loop.points.length)
  expect(new Set(loop.points.map((p) => p.map((v) => v.toFixed(4)).join())).size).toBe(
    loop.points.length,
  )
  for (const p of makeLayout(loop, scene(circle)).cable)
    expect(Math.hypot(p[0], p[1] - circle.position[1])).toBeCloseTo(
      (circle.width - circle.frameThickness) / 2,
      2,
    )
  const top = install(rounded, 'top')
  expect(top.points[0]![1]).toBeCloseTo(1.57 + 1.025 - 0.85)
  expect(top.points.at(-1)![1]).toBeCloseTo(1.57 + 1.025 - 0.32)
  expect(install(rounded, 'three').closed).toBe(false)
})
test('automatic replacement adapts the active face, span masks and fixture offset without overwriting manual knots', () => {
  const n = install(arch),
    nodes = scene(arch)
  const next = WindowNode.parse({ ...rounded, width: 2.56, rotation: [0, Math.PI, 0] })
  const change = (node: StringLightNode) => refitFrame(node, nodes, scene(next), new Set([arch.id]))
  const right = frameGuide(nodes, arch, 'outline', 0.04).parts.indexOf('right')
  const patch = change({ ...n, skippedSpans: [right] })!
  expect(patch.anchors[0]!.localPosition[2]).toBeLessThan(0)
  expect(Math.max(...patch.points.map((p) => p[0]))).toBeCloseTo(
    (next.width - next.frameThickness) / 2,
  )
  const parts = frameGuide(scene(next), next, 'outline', 0.04).parts
  expect(patch.skippedSpans?.map((i) => parts[i])).toEqual(parts.filter((part) => part === 'right'))
  const custom = structuredClone(n)
  custom.tangents![2]!.outgoing[1] += 0.01
  expect(change(custom)).toBeUndefined()
  const deeper = structuredClone(n)
  deeper.anchors[2]!.localPosition[2] += 0.01
  expect(change(deeper)).toBeUndefined()
  expect(change({ ...n, frameRange: undefined })?.points).toEqual(patch.points)
  const clipped = changeLightNode(
    install(rounded),
    { fixture: 'clip', ...bulbLook('c9') },
    scene(rounded),
  )
  expect(clipped.points[0]![1]).toBeCloseTo(install(rounded).points[0]![1])
  expect(automaticFrame(clipped, scene(rounded))).toBeDefined()
  expect(() => changeLightNode(n, { fixture: 'stake' }, nodes)).toThrow('地插灯')
})
test('swapping to a curtain keeps one strand and spaces plumb columns across the width with an even hem', () => {
  const n = install(arch)
  const curtain = changeLightNode(
    n,
    { fixture: 'curtain', hemStyle: 'even', dropLength: 1.5, dropSpacing: 0.15 },
    scene(arch),
  )
  expect(curtain.id).toBe(n.id)
  expect(curtain.frameRange).toBe('top')
  expect(curtain.closed).toBe(false)
  const layout = makeLayout(curtain, scene(arch))
  const ends = layout.bulbs.filter((b) => b.weight === 1)
  const width = arch.width - arch.frameThickness
  expect(layout.length).toBeGreaterThan(width)
  expect(ends).toHaveLength(1 + Math.floor(width / 0.15))
  for (const [i, b] of ends.entries()) {
    expect(b.position[0]).toBeCloseTo(-width / 2 + (width * i) / (ends.length - 1), 4)
    expect(b.position[1]).toBeCloseTo(
      arch.position[1] + (arch.height - arch.frameThickness) / 2 - 1.5,
      4,
    )
  }
  const ice = makeLayout({ ...curtain, fixture: 'icicle', hemStyle: 'icicle' }, scene(arch))
  expect(
    new Set(ice.bulbs.filter((b) => b.weight === 1).map((b) => b.position[1].toFixed(2))).size,
  ).toBeGreaterThan(3)
})
test('doors never get a bottom span and the automatic entrance gap is explicit and reversible', () => {
  const door = DoorNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [3, 1.24, 0],
    width: 1.75,
    height: 2.48,
    openingShape: 'arch',
    archHeight: 0.81,
  })
  const n = install(door)
  expect(n.closed).toBe(false)
  expect(n.frameRange).toBe('three')
  expect(n.points[0]![1]).toBeCloseTo(0.09)
  expect(n.points.at(-1)![1]).toBeCloseTo(0.09)
  const ice = changeLightNode(n, { fixture: 'icicle', dropLength: 0.58 }, scene(door))
  const empty = makeLayout(ice, scene(door))
  expect(empty.bulbs.length).toBe(0)
  expect(empty.doorwayColumns).toBeGreaterThan(0)
  expect(makeLayout({ ...ice, skipDoorways: false }, scene(door)).bulbs.length).toBeGreaterThan(0)
})
test('one native edit refits two differently shaped windows and undo restores both original paths', () => {
  const first = WindowNode.parse({ ...arch, position: [1.5, 1.57, 0] })
  const second = WindowNode.parse({ ...rounded, id: undefined, position: [4.5, 1.57, 0] })
  const a = install(first),
    b = install(second, 'top')
  const prev = useScene.getState(),
    restore = nodeRegistry._snapshot()
  if (!nodeRegistry.get(stringLightDefinition.kind))
    registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
  const graph = {
    [level.id]: { ...level, children: [wall.id, a.id, b.id] },
    [wall.id]: { ...wall, children: [first.id, second.id] },
    [first.id]: first,
    [second.id]: second,
    [a.id]: a,
    [b.id]: b,
  }
  const read = (id: string) =>
    StringLightNode.parse((useScene.getState().nodes as Record<string, unknown>)[id])
  try {
    useScene.setState({
      nodes: graph as unknown as Record<AnyNodeId, AnyNode>,
      rootNodeIds: [level.id],
      readOnly: false,
    })
    useScene.temporal.getState().resume()
    useScene.getState().applyNodeChanges({
      update: [
        { id: first.id, data: { width: 2.45, openingShape: 'rectangle' } },
        { id: second.id, data: { openingShape: 'arch', archHeight: 0.7 } },
      ],
    })
    expect(read(a.id).points).toHaveLength(4)
    expect(read(b.id).points).toEqual(
      install({ ...second, openingShape: 'arch', archHeight: 0.7 }, 'top').points,
    )
    useScene.temporal.getState().undo()
    expect(read(a.id).points).toEqual(a.points)
    expect(read(b.id).points).toEqual(b.points)
  } finally {
    useScene.setState(prev)
    useScene.temporal.getState().clear()
    restore()
  }
})

for (const windowType of ['bay', 'bow'] as const) {
  test(`legacy manual supports on two windows follow ${windowType} frames, then bend together`, () => {
    const first = WindowNode.parse({
      ...rounded,
      position: [1.35, 1.57, 0],
      openingCornerRadii: [0.72, 0.22, 0.36, 0.16],
      frameDepth: 0.07,
      frameThickness: 0.05,
    })
    const second = WindowNode.parse({
      ...first,
      id: undefined,
      position: [4.65, 1.57, 0],
      openingCornerRadii: [0.22, 0.72, 0.16, 0.36],
    })
    const prior: Record<string, AnyNode> = {
      [level.id]: { ...level, children: [wall.id] },
      [wall.id]: { ...wall, thickness: 0.09, children: [first.id, second.id] },
      [first.id]: first,
      [second.id]: second,
    }
    const next = { ...prior }
    for (const host of [first, second])
      next[host.id] = { ...host, windowType, width: 2.45, openingShape: 'rectangle' }
    const anchors = [first, first, wall, second, second].map((host, index) => {
      if (host.type === 'wall')
        return {
          index,
          nodeId: host.id,
          normal: [0, 0, 1],
          localPosition: [3, 2.79, 0.1],
          referencePosition: [0, 2.79, 0.1],
        }
      const x = [-0.796, -0.0066, 0, 0.0066, 0.796][index]!
      const y = index === 0 || index === 4 ? 0.8223 : 0.996
      const z = 0.06742
      return {
        index,
        nodeId: host.id,
        normal: [0, 0, 1],
        localPosition: [x, y, z],
        referencePosition: [host.position[0] - 3 + x, host.position[1] + y, z],
        attachment: {
          nodeId: host.id,
          kind: 'window',
          parameters: {
            u: x / host.width,
            v: y / host.height,
            z: z - 0.045,
            side: 1,
            dx: 0,
            dy: 0,
          },
        },
      }
    })
    const legacy = StringLightNode.parse({
      ...bulbLook('c6'),
      parentId: level.id,
      anchors,
      points: anchors.map((a) => a.referencePosition),
      curve: 'bezier',
      spanKinds: ['bezier', 'sag', 'sag', 'bezier'],
      spacing: 0.115,
      sag: 0.24,
      naturalness: 0,
      tangents: anchors.map((_, i) => ({
        incoming: i ? [-0.18, -0.14, 0] : [0, 0, 0],
        outgoing: i === 4 ? [0, 0, 0] : [0.18, -0.14, 0],
      })),
    })
    const changed = new Set([first.id, second.id])
    const fitted = { ...legacy, ...refitBoundary(legacy, prior, next, changed) }
    expect(
      fitted.anchors.filter((a) => typeof a.attachment?.parameters.frameT === 'number'),
    ).toHaveLength(4)
    expect(fitted.anchors[2]).toBe(legacy.anchors[2]!)
    expect(refitBoundary(fitted, next, next, changed)).toBeUndefined()
    const live = resolveLightNode(
      fitted,
      planLightContext(fitted, (id) => next[id], next),
    ).node
    const layout = makeLayout(live, next)
    expect(layout.runs.length).toBeGreaterThan(1)
    expect(layout.blockedSpans).toEqual([0, 1, 2, 3])
    const patch = bendAroundOpenings(live, next, layout.blockedSpans!)
    expect(patch).toBeDefined()
    const repaired = { ...fitted, ...patch }
    const actual = resolveLightNode(
      repaired,
      planLightContext(repaired, (id) => next[id], next),
    ).node
    const result = makeLayout(actual, next)
    expect(result.runs.length).toBe(1)
    expect(result.blockedSpans).toBeUndefined()
    expect(result.bulbs.length).toBeGreaterThan(layout.bulbs.length)
    expect(repaired.anchors.map((a) => a.nodeId)).toEqual(anchors.map((a) => a.nodeId))
    expect(repaired.spanKinds).toEqual(legacy.spanKinds)
    const raised = { ...actual, ...linkedSag(actual, 0.16) }
    for (const i of [1, 2])
      expect(pathHandles(raised, i)[0][1] - pathHandles(actual, i)[0][1]).toBeCloseTo(
        (0.08 * 4) / 3,
        6,
      )
    expect(
      bendAroundOpenings({ ...live, missingSupports: [2] }, next, layout.blockedSpans!),
    ).toBeUndefined()
  })
}
test('a hand traced window corner keeps the supporting frame out of the wall mask', () => {
  const host = WindowNode.parse({ ...arch, openingShape: 'rectangle' })
  const nodes = {
    ...scene(host),
    [level.id]: { ...level, children: [wall.id] },
    [wall.id]: { ...wall, children: [host.id] },
  }
  const frame = frameGuide(nodes, host, 'outline', 0, false, 1).path
  const settings = StringLightNode.parse({ ...frame, closed: false, parentId: level.id })
  const traced = draftPath({
    settings,
    points: frame.points.slice(0, 3),
    anchors: frame.anchors.slice(0, 3),
  })
  expect(traced.surfaceTargets).toEqual([host.id])
  expect(settings.surfaceTargets).toEqual([])
  const cable = buildCable(traced, [], nodes)
  expect(cable).toHaveLength(3)
  expect(cableRuns(traced, cable, [], pathGaps(traced, cable, nodes))).toEqual([cable])
})

test('individual window seats meet at the same corners, cut through the loop seam, and refit', () => {
  const host = WindowNode.parse({
    ...arch,
    openingShape: 'rectangle',
    width: 2,
    height: 1.4,
    frameThickness: 0.08,
  })
  const nodes = scene(host)
  const seat = { across: 0.5, inset: 0, sides: { top: 0, bottom: 1, left: 0.25, right: 0.75 } }
  const options = { frameSeat: seat, clip: false, side: 1 }
  const full = layoutOnHost(nodes, host.id, false, 0, undefined, undefined, undefined, {
    ...options,
    range: 'outline',
  })
  const [bl, tl, tr, br] = full.anchors.map((a) => a.localPosition)
  expect(bl![0]).toBeCloseTo(tl![0], 6)
  expect(br![0]).toBeCloseTo(tr![0], 6)
  expect(bl![1]).toBeCloseTo(br![1], 6)
  expect(tl![1]).toBeCloseTo(tr![1], 6)
  expect(Math.abs(bl![0]!)).toBeGreaterThan(Math.abs(br![0]!))
  expect(tl![1]).toBeGreaterThan(-br![1]!)
  const range = { start: 0.9, end: 0.1 }
  const data = layoutOnHost(nodes, host.id, false, 0, undefined, undefined, undefined, {
    ...options,
    range,
  })
  expect(data.closed).toBe(false)
  expect(data.points).toHaveLength(3)
  expect(data.anchors[1]!.localPosition).toEqual(bl!)
  const saved = captureLightAttachments(
    StringLightNode.parse({ ...data, parentId: level.id }),
    nodes,
  )
  expect(automaticFrame(saved, nodes)?.range).toEqual(range)
  const resized = refitFrame(saved, nodes, scene({ ...host, width: 3 }), new Set([host.id]))!
  expect(resized.frameSeat).toEqual(seat)
  expect(resized.frameRange).toEqual(range)
  expect(resized.anchors[1]!.localPosition[0]).toBeCloseTo(bl![0]! - 0.5)
  const next = changeLightNode(saved, bulbLook('c6'), nodes)
  expect(next.frameSeat).toEqual(seat)
  expect(next.frameRange).toEqual(range)
})

test('custom cuts preserve the arched curve and its endpoint handles', () => {
  const full = install(arch)
  const partial = install(arch, { start: 0.23, end: 0.46 })
  expect(partial.closed).toBe(false)
  expect(partial.curve).toBe('bezier')
  expect(automaticFrame(partial, scene(arch))).toBeDefined()
  const ratio = makeLayout(partial, scene(arch)).length / makeLayout(full, scene(arch)).length
  expect(ratio).toBeCloseTo(0.23, 2)
})
