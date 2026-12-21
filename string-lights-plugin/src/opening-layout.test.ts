import { expect, test } from 'bun:test'
import {
  type AnyNode,
  DoorNode,
  LevelNode,
  segmentIntersectsVolume,
  segmentVolumeIntervals,
  useInteractive,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { modelledWallVolumes } from '@pascal-app/viewer'
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three'
import { bulbEmitters } from './emitters'
import { buildLightGeometry, lampCollisionBounds } from './geometry'
import { previewBulbEmission } from './effect-playback'
import { makeLayout } from './layout'
import { drawnKnot } from './light-path'
import { lightObstacle } from './placement-check'
import { lightPlanDependencies } from './plan-light'
import { StringLightNode } from './schema'

const level = LevelNode.parse({ level: 0 })
const wall = WallNode.parse({
  parentId: level.id,
  start: [-3, 0],
  end: [3, 0],
  height: 3,
  thickness: 0.2,
})
const door = DoorNode.parse({
  parentId: wall.id,
  wallId: wall.id,
  position: [3, 1.1, 0],
  height: 2.2,
  width: 1.4,
  swingAngle: 0,
})
const light = StringLightNode.parse({
  parentId: level.id,
  points: [
    [0, 1.76, -2],
    [0, 1.76, 2],
  ],
  curve: 'bezier',
  tangents: [drawnKnot([0.3, -0.4, 1.1]), drawnKnot([0.3, 0.4, 1.1])],
  seed: 835,
  angleJitter: 0.16,
  distribution: 'count',
  count: 21,
})
function scene(...openings: (DoorNode | WindowNode)[]): Record<string, AnyNode> {
  return {
    [level.id]: { ...level, children: [wall.id] },
    [wall.id]: { ...wall, children: openings.map((n) => n.id) },
    ...Object.fromEntries(openings.map((n) => [n.id, n])),
    [light.id]: light as unknown as AnyNode,
  }
}

test('the supporting wall accepts plates only on the solid face, and its swinging leaf still blocks wire', () => {
  const mounts = (side: number) => {
    const points = [
      [-2, 1.5, side * 0.2],
      [2, 1.5, side * 0.2],
    ]
    return StringLightNode.parse({
      ...light,
      points,
      curve: 'straight',
      tangents: [],
      fixture: 'clip',
      clipAngle: 45,
      bulbHead: 'c9',
      anchors: points.map((p, index) => ({
        index,
        nodeId: wall.id,
        localPosition: [p[0]! + 3, p[1], p[2]],
        referencePosition: p,
        normal: [0, 0, side],
      })),
    })
  }
  const open = scene({ ...door, swingAngle: Math.PI / 2 })
  const sides = [1, -1].map(mounts)
  for (const run of sides) {
    const clear = makeLayout(run, scene({ ...door, openingKind: 'opening' }))
    expect(clear.bulbs).toHaveLength(14)
    expect(
      clear.bulbs.every((b) => b.clip?.support === 'plate' && Math.abs(b.mount[0]) > 0.73),
    ).toBe(true)
    expect(clear.runs).toHaveLength(1)
    expect(makeLayout(run, scene(door)).runs).toEqual(clear.runs)
    expect(makeLayout(run, scene()).bulbs).toHaveLength(21)
  }
  expect(sides.map((n) => makeLayout(n, open).runs.length).sort()).toEqual([1, 2])
})

test('a moved divider only masks obstructed stations, keeping full Bezier controls, tint and jitter', () => {
  const saved = JSON.stringify(light)
  const full = makeLayout(light, scene({ ...door, openingKind: 'opening' }))
  expect(full.runs).toHaveLength(1)
  expect(full.bulbs).toHaveLength(21)
  const solid = scene()
  const clipped = makeLayout(light, solid)
  expect(clipped.runs).toHaveLength(2)
  expect(clipped.bulbs).toHaveLength(20)
  expect(clipped.length).toBeLessThan(full.length)
  expect(clipped.bulbs).toEqual(full.bulbs.filter((_, i) => i !== 10))
  expect(makeLayout(light, solid, true)).toEqual(full)
  expect(
    makeLayout(light, scene({ ...door, openingKind: 'opening', position: [4.2, 1.1, 0] })),
  ).toEqual(clipped)
  expect(JSON.stringify(light)).toBe(saved)
})

test('chase, previews, gradients and recolour use the original indices through a masked doorway', () => {
  const state = useScene.getState()
  const sample = (open: boolean) => {
    const settings = StringLightNode.parse({
      ...light,
      colors: ['#ee0000', '#0066ff'],
      colorRule: 'sequence',
      effect: 'chase',
      brightness: 2,
    })
    useScene.setState({ nodes: scene(open ? { ...door, openingKind: 'opening' } : door) })
    const geometry = buildLightGeometry(settings)
    try {
      const initial = geometry.colors()
      geometry.updateLighting(
        { ...settings, colorRule: 'gradient', colors: ['#00ee00', '#aa55ff'] },
        0,
        0,
      )
      geometry.animate(2, 0.24, true)
      const emitters = bulbEmitters(geometry, 'mini', settings.bulbSize)!
      return geometry.layout.bulbs.map((lamp, i) => ({
        station: lamp.station,
        initial: initial[i],
        gradient: lamp.color,
        color: geometry.colors()[i],
        preview: previewBulbEmission(settings, lamp, i, 0.24),
        emission: [emitters.power.getX(i), emitters.power.getY(i), emitters.power.getZ(i)],
      }))
    } finally {
      geometry.dispose()
    }
  }
  try {
    const closed = sample(false)
    expect(closed).toHaveLength(20)
    expect(closed).toEqual(sample(true).filter((row) => row.station !== 10))
  } finally {
    useScene.setState(state)
  }
})

test('the first rendered layout clears the corrected imported head, even if all bulbs have to be masked', () => {
  const saved = useScene.getState()
  const node = StringLightNode.parse({
    ...light,
    curve: 'straight',
    tangents: [],
    orientation: 'up',
    points: [
      [-1, 1.6, 0.29],
      [1, 1.6, 0.29],
    ],
    modelScale: 0.5,
    asset: {
      id: 'custom-clearance',
      name: 'Tilted',
      src: '/custom-clearance.glb',
      dimensions: [0.001, 0.001, 0.001],
      scale: [1, 2, 1],
      rotation: [-Math.PI / 2, 0, 0],
    },
  })
  const model = new Mesh(new BoxGeometry(0.025, 0.3, 0.025), new MeshBasicMaterial())
  model.position.y = 0.15
  try {
    useScene.setState({ nodes: scene() })
    expect(makeLayout(node).bulbs.length).toBe(21)
    const g = buildLightGeometry(node, model)
    try {
      expect(g.layout.runs).toHaveLength(1)
      expect(g.layout.bulbs).toHaveLength(0)
      expect(lampCollisionBounds(node, g.group).min.z).toBeCloseTo(-0.3)
      expect(makeLayout(node).bulbs).toHaveLength(0)
      expect(
        makeLayout(node, scene({ ...door, openingKind: 'opening' })).bulbs.length,
      ).toBeGreaterThan(0)
      expect(makeLayout({ ...node, position: [0, 0, 0.5] }).bulbs).toHaveLength(21)
    } finally {
      g.dispose()
    }
  } finally {
    useScene.setState(saved)
    model.geometry.dispose()
    model.material.dispose()
  }
})

test('a hollow arched or rounded profile passes the centre but clips the upper corners and the cable radius', () => {
  for (const openingShape of ['arch', 'rounded'] as const) {
    const nodes = scene({ ...door, openingKind: 'opening', openingShape, cornerRadius: 0.45 })
    const box = modelledWallVolumes(nodes[wall.id] as WallNode, nodes)[0]!
    const blocked = (x: number, y: number, radius: number) =>
      segmentIntersectsVolume({ from: [x, y, -1], to: [x, y, 1], radius }, box)
    expect(blocked(0, 2.15, 0.008)).toBe(false)
    expect(blocked(0.68, 2.17, 0.008)).toBe(true)
    expect(blocked(0.68, 1.3, 0.008)).toBe(false)
    expect(blocked(0.68, 1.3, 0.03)).toBe(true)
  }
})

test('one oblique segment can enter and leave two separate openings, in either direction', () => {
  const nodes = scene(
    { ...door, openingKind: 'opening', position: [1.5, 1.1, 0] },
    DoorNode.parse({ ...door, id: undefined, openingKind: 'opening', position: [4.5, 1.1, 0] }),
  )
  const box = modelledWallVolumes(nodes[wall.id] as WallNode, nodes)[0]!
  for (const dir of [1, -1]) {
    const intervals = segmentVolumeIntervals(
      { from: [-3 * dir, 1, -0.05], to: [3 * dir, 1, 0.05], radius: 0.01 },
      box,
    )
    expect(intervals).toHaveLength(3)
    expect(intervals[0]![1]).toBeCloseTo(0.81 / 6)
    expect(intervals[1]![0]).toBeCloseTo(2.19 / 6)
    expect(intervals[1]![1]).toBeCloseTo(3.81 / 6)
    expect(intervals[2]![0]).toBeCloseTo(5.19 / 6)
  }
})

test('live swing clears the passage in the installed layout and the cached placement obstacle', () => {
  const nodes = scene(door)
  const obstacle = () => lightObstacle(light, nodes, new Set())
  expect(lightPlanDependencies(light, nodes)).toContain(door.id)
  expect(makeLayout(light, nodes).runs).toHaveLength(2)
  const shut = obstacle()
  try {
    useInteractive.getState().setDoorOpenState(door.id, { swingAngle: Math.PI / 2 })
    expect(makeLayout(light, nodes).runs).toHaveLength(1)
    expect(obstacle()).not.toEqual(shut)
    const boxes = modelledWallVolumes(nodes[wall.id] as WallNode, nodes)
    for (const part of obstacle())
      expect(boxes.some((b) => segmentIntersectsVolume(part, b))).toBe(false)
  } finally {
    useInteractive.getState().removeDoorOpenState(door.id)
  }
  expect(obstacle()).toEqual(shut)
  expect(makeLayout(light, nodes).runs).toHaveLength(2)
})

test('glass blocks a rotated, translated light, while the same unglazed cutout remains free', () => {
  const window = WindowNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [3, 1.35, 0],
    width: 1.5,
    height: 1.65,
  })
  const rotated = StringLightNode.parse({
    ...light,
    position: [0.1, 0, 1],
    rotation: [0, Math.PI / 2, 0],
    points: [
      [-1, 1.5, 0],
      [3, 1.5, 0],
    ],
    curve: 'straight',
    tangents: [],
  })
  const nodes = scene(window)
  expect(lightPlanDependencies(rotated, nodes)).toContain(window.id)
  expect(makeLayout(rotated, nodes).runs).toHaveLength(2)
  expect(makeLayout(rotated, scene({ ...window, openingKind: 'opening' })).runs).toHaveLength(1)
  expect(
    makeLayout(rotated, scene({ ...window, openingKind: 'opening', position: [4.3, 1.35, 0] }))
      .runs,
  ).toHaveLength(2)
})

test('when only the branch hits the wall, the continuous wire stays and the blocked drop is removed', () => {
  const run = StringLightNode.parse({
    ...light,
    fixture: 'curtain',
    skipDoorways: false,
    points: [
      [0, 2.6, -2],
      [0, 2.6, 2],
    ],
    curve: 'straight',
    tangents: [],
    dropLength: 1.3,
  })
  const sceneNodes = scene()
  const low = { ...sceneNodes, [wall.id]: { ...wall, height: 2.1 } }
  const clipped = makeLayout(run, low)
  expect(clipped.runs).toHaveLength(1)
  expect(clipped.skippedColumns).toBeGreaterThan(0)
  expect(clipped.bulbs.length).toBeGreaterThan(0)
  expect(clipped.bulbs.every((b) => Math.abs(b.position[2]) > 0.1)).toBe(true)
})
