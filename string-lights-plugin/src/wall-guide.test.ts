import { expect, test } from 'bun:test'
import {
  type AnyNode,
  getWallArcData,
  LevelNode,
  pathPointDistance,
  WallNode,
} from '@pascal-app/core'
import { carryWallEdits, defaultBoundary, wallTop } from './boundary-layout'
import { editableWallBoundary, refitBoundary } from './boundary-refit'
import { buildCable, makeLayout } from './layout'
import { wallAdjustments } from './quick-install'
import { StringLightNode } from './schema'
import { releaseWallGuide } from './wall-guide'

const level = LevelNode.parse({ level: 0 })
const ring: [number, number][] = [
  [-3, -2],
  [3, -2],
  [3, 2],
  [-3, 2],
]
const walls = ring.map((start, i) =>
  WallNode.parse({ parentId: level.id, start, end: ring[(i + 1) % 4], height: 3, thickness: 0.2 }),
)
const original = walls[0]!
const scene: Record<string, AnyNode> = {
  [level.id]: level,
  ...Object.fromEntries(walls.map((w) => [w.id, w])),
}
const config = { ...defaultBoundary, distance: 0.076 }
const settings = {
  parentId: level.id,
  quickMount: 'wall',
  curve: 'straight',
  fixture: 'clip',
  bulbHead: 'c9',
  bulbSize: 0.045,
  clipAngle: 90,
  spacing: 0.28,
}
const loop = StringLightNode.parse({ ...settings, ...wallTop(scene, original, config) })

for (const curveOffset of [-2, -0.75, 0.35, 1, 2]) {
  test(
    'one curved wall retains four controls, stable spacing, full-face C9 and the same manual guide at ' +
      curveOffset,
    () => {
      const wall = { ...original, curveOffset }
      const nodes = { ...scene, [wall.id]: wall }
      const patch = refitBoundary(loop, scene, nodes, new Set([wall.id]))!
      const fitted = { ...loop, ...patch }
      expect(fitted.points).toHaveLength(4)
      expect(fitted.anchors.map((a) => a.nodeId)).toEqual(loop.anchors.map((a) => a.nodeId))
      const one = StringLightNode.parse({
        ...settings,
        ...wallTop(nodes, wall, { ...config, range: 'edge' }),
      })
      const spans: number[] = []
      const full = buildCable(fitted, spans, nodes)
      const edge = buildCable(one, undefined, nodes)
      expect(edge.length).toBeGreaterThan(40)
      expect(spans.filter((s) => s === 0)).toHaveLength(edge.length - 1)
      expect(full.slice(0, edge.length)).toEqual(edge)
      const arc = getWallArcData(wall)!
      const radius = arc.radius - Math.sign(curveOffset) * (wall.thickness! / 2 + config.distance)
      const errors = edge.map(([x, , z]) =>
        Math.abs(Math.hypot(x - arc.center.x, z - arc.center.y) - radius),
      )
      expect(Math.max(...errors)).toBeLessThan(0.0003)
      const layout = makeLayout(fitted, nodes)
      expect(layout.bulbs.length).toBeGreaterThan(60)
      for (const bulb of layout.bulbs) {
        expect(bulb.clip?.support).toBe('plate')
        expect(bulb.clip?.issue).toBeUndefined()
        expect(bulb.clip!.parts.every((p) => p.a.distanceTo(p.b) < 0.08)).toBe(true)
      }
      const manual = releaseWallGuide(one, nodes)
      const samples = buildCable(
        { ...manual, curve: 'bezier', quickMount: undefined, boundary: undefined },
        undefined,
        nodes,
      )
      expect(samples).toEqual(edge)
      expect(manual.anchors).toHaveLength(manual.points.length)
      expect(manual.anchors.every((a, i) => a.index === i && a.nodeId === original.id)).toBe(true)
      expect(manual.points.length).toBeLessThanOrEqual(9)
      const closedAgain = { ...fitted, ...refitBoundary(fitted, nodes, scene, new Set([wall.id])) }
      expect(closedAgain.points).toEqual(loop.points)
      expect(buildCable(closedAgain, undefined, scene)).toHaveLength(5)
    },
  )
}

test('single curved walls follow both sides and preserve height changes', () => {
  const wall = { ...original, curveOffset: 1 }
  const nodes = { [level.id]: level, [wall.id]: wall }
  for (const reverse of [false, true]) {
    const n = StringLightNode.parse({
      ...settings,
      ...wallTop(nodes, wall, { ...config, reverse }),
    })
    n.points[1]![1] -= 0.6
    const edge = buildCable(n, undefined, nodes)
    const mid = edge[Math.floor(edge.length / 2)]!
    expect(mid[2]).toBeCloseTo(-3 + (reverse ? -0.176 : 0.176), 5)
    expect(mid[1]).toBeCloseTo(n.points[0]![1] - 0.3, 6)
    const lengths = edge.slice(1).map((p, i) => pathPointDistance(p, edge[i]!))
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThan(1.002)
  }
})

test('physical wall pick, list default and legacy room have distinct rules', () => {
  const wall = { ...original, backSide: 'exterior' as const, frontSide: 'interior' as const }
  const nodes = { ...scene, [wall.id]: wall }
  const inside = wallTop(nodes, wall, config, [0, 0, 1], true)
  const outside = wallTop(nodes, wall, config, [0, 0, -1], true)
  expect(inside.closed).toBe(true)
  expect(inside.boundary.exterior).toBe(false)
  expect(inside.points[0]![2]).toBeCloseTo(-1.824)
  expect(outside.closed).toBe(false)
  expect(outside.boundary.exterior).toBe(true)
  expect(outside.anchors[0]!.normal![2]).toBe(-1)
  expect(outside.points[0]![2]).toBeCloseTo(-2.176)
  expect(wallTop(nodes, wall, config, undefined, true)).toEqual(outside)
  expect(wallTop(nodes, wall, { ...config, reverse: true }).points).toEqual(inside.points)
  const node = StringLightNode.parse({ ...settings, ...outside })
  expect(editableWallBoundary(node, nodes)?.exterior).toBe(true)
  node.points[0]![2] -= 0.1
  expect(editableWallBoundary(node, nodes)).toBeUndefined()
})

test('a partition resolves the room on each side without appearing in an exterior loop', () => {
  const partition = WallNode.parse({ start: [0, -2], end: [0, 2], parentId: level.id })
  const nodes = { ...scene, [partition.id]: partition }
  const a = wallTop(nodes, partition, config, [1, 0, 0], true)
  const b = wallTop(nodes, partition, config, [-1, 0, 0], true)
  expect(a.points.every((p) => p[0] > 0)).toBe(true)
  expect(b.points.every((p) => p[0] < 0)).toBe(true)
  expect(a.boundary.exterior).toBeUndefined()
  expect(a.boundary.reverse).not.toBe(b.boundary.reverse)
  const outer = wallTop(nodes, original, { ...config, exterior: true })
  expect(outer.points).toHaveLength(4)
  expect(outer.surfaceTargets).not.toContain(partition.id)
})

test('changing offsets, side or span tracks physical endpoints, their heights and omitted walls', () => {
  const path = wallTop(scene, original, { ...config, exterior: true })
  const node = StringLightNode.parse({ ...settings, ...path, skippedSpans: [1] })
  node.points.forEach((p, i) => {
    p[1] = 1.8 + i * 0.14
  })
  const shifted = wallTop(scene, original, { ...config, exterior: true, distance: 0.24 })
  expect(carryWallEdits(scene, node, shifted)).toEqual([1])
  expect(shifted.points.map((p) => p[1])).toEqual(node.points.map((p) => p[1]))
  const inner = wallTop(scene, original, config)
  expect(carryWallEdits(scene, node, inner)).toEqual([3])
  const edge = wallTop(scene, original, { ...config, range: 'edge' })
  carryWallEdits(scene, node, edge)
  expect(edge.points[0]![1]).toEqual(node.points[1]![1])
  expect(edge.points[1]![1]).toEqual(node.points[0]![1])
  expect(edge.anchors.map((a) => a.referencePosition)).toEqual(edge.points)
})

test('converted exterior arc uses the same Bézier samples after a host edit', () => {
  const n = StringLightNode.parse({
    ...settings,
    ...wallTop(scene, original, { ...config, range: 'edge', exterior: true }),
  })
  const wall = { ...original, curveOffset: 0.85 }
  const nodes = { ...scene, [wall.id]: wall }
  const after = { ...n, ...refitBoundary(n, scene, nodes, new Set([wall.id])) }
  expect(after.boundary?.exterior).toBe(true)
  expect(editableWallBoundary(after, nodes)?.exterior).toBe(true)
  const cable = buildCable(after, undefined, nodes)
  expect(cable.length).toBeGreaterThan(40)
  expect(cable[Math.floor(cable.length / 2)]![2]).toBeCloseTo(-3.026, 3)
  const manual = releaseWallGuide(after, nodes)
  expect(
    buildCable(
      { ...manual, curve: 'bezier', boundary: undefined, quickMount: undefined },
      undefined,
      nodes,
    ),
  ).toEqual(cable)
})

test('wall clearance trials preserve the mounted side, intentional gaps and height differences without mutating the draft', () => {
  const base = StringLightNode.parse({
    ...settings,
    ...wallTop(scene, original, { ...config, exterior: true }),
    skippedSpans: [1],
  })
  base.points[2]![1] -= 0.3
  const originalValue = structuredClone(base)
  const choices = [...wallAdjustments(scene, original.id, base)]
  expect(choices.length).toBeGreaterThan(2)
  for (const { settings: n, down } of choices) {
    expect(n.boundary?.exterior).toBe(true)
    expect(n.closed).toBe(true)
    expect(n.surfaceTargets).toEqual(base.surfaceTargets)
    expect(n.skippedSpans).toEqual([1])
    expect(n.boundary!.distance).toBeCloseTo(config.distance)
    for (const [i, p] of n.points.entries())
      expect(p[1]).toBeCloseTo(base.points[i]![1] - down / 100)
  }
  expect(base).toEqual(originalValue)
})
test('the wire stays on the wall and only fittings at corners move aside', () => {
  const contact = StringLightNode.parse({
    ...settings,
    ...wallTop(scene, original, { ...config, distance: 0, taut: true }),
  })
  const path = buildCable(contact, undefined, scene)
  const layout = makeLayout(contact, scene)
  expect(layout.cable).toEqual(path)
  expect(layout.bulbs.length).toBeGreaterThan(35)
  const atStart = layout.bulbs[0]!.mount
  const delta = Math.hypot(...atStart.map((v, i) => v - path[0]![i]!))
  expect(delta).toBeGreaterThan(0)
  expect(delta).toBeLessThan(contact.spacing * 0.4)
  for (const choice of wallAdjustments(scene, original.id, contact)) {
    expect(choice.settings.boundary?.distance).toBe(0)
    expect(choice.settings.points.map(([x, , z]) => [x, z])).toEqual(
      contact.points.map(([x, , z]) => [x, z]),
    )
  }
})
