import { expect, test } from 'bun:test'
import {
  type AnyNode,
  ColumnNode,
  DoorNode,
  FenceNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  SlabNode,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { getSegments } from '@pascal-app/nodes/column-profile'
import { Group, InstancedBufferAttribute, Scene, Vector3 } from 'three'
import {
  changeLightNode,
  createLightNode,
  commitLight,
  updateLight,
} from '../../../string-lights-plugin/src/commands'
import { stringLightDefinition } from '../../../string-lights-plugin/src/definition'
import {
  createEmitterSync,
  registerEmitters,
} from '../../packages/viewer/src/systems/item-light/emitters'
import { buildProductGrid } from '../../packages/viewer/src/systems/item-light/product-grid'
import { itemIntensity } from '../../packages/viewer/src/systems/item-light/item-light'
import { buildLightGeometry, geometryKey } from '../../../string-lights-plugin/src/geometry'
import { bulbEmitters } from '../../../string-lights-plugin/src/emitters'
import { bulbReach, candela, profiles } from '../../../string-lights-plugin/src/photometry'
import { prepareHost } from '../../../string-lights-plugin/src/quick-install'
import { bulbLook, layoutOnHost, mountKind } from '../../../string-lights-plugin/src/quick-layout'
import { spanDepth } from '../../../string-lights-plugin/src/light-path'
import { washSettings } from '../../../string-lights-plugin/src/wash-settings'
import { washEmitters } from '../../../string-lights-plugin/src/wash'
import { washRows } from '../../apps/editor/lib/backlot/wash'

const level = LevelNode.parse({ level: 0 })
const nodes = (...list: AnyNode[]) => Object.fromEntries([level, ...list].map((n) => [n.id, n]))

const pendant = () =>
  createLightNode(
    {
      ...bulbLook('s14'),
      points: [
        [0, 2, 0],
        [5, 2, 0],
      ],
      curve: 'sag',
      sag: 0.475,
      naturalness: 0,
    },
    level.id,
  )
test('a hanging Edison strand supports a taut span and retains anchors on a head change', () => {
  const first = pendant()
  expect(first).toMatchObject({ bulbHead: 's14', wire: 'outdoor', orientation: 'down' })
  expect(spanDepth(first, 0)).toBeCloseTo(0.475)
  expect(spanDepth({ ...first, curve: 'straight' }, 0)).toBe(0)
  const c9 = changeLightNode(first, bulbLook('c9', true))
  expect(c9.points).toEqual(first.points)
  expect(c9.bulbHead).toBe('c9')
  expect(c9.orientation).toBe('up')
  expect(c9.colors).toEqual(first.colors)
})

test('a rotated wall has an open doorway and a closed window perimeter on its exterior', () => {
  const wall = WallNode.parse({
    parentId: level.id,
    start: [3, 2],
    end: [3, 8],
    frontSide: 'exterior',
    thickness: 0.18,
  })
  const door = DoorNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    width: 1,
    height: 2,
    position: [2, 1, 0],
  })
  const win = WindowNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    width: 1,
    height: 1,
    position: [4, 1.5, 0],
  })
  const graph = nodes(wall, door, win)
  const fitted = layoutOnHost(graph, door.id)
  expect(fitted.closed).toBe(false)
  expect(fitted.points).toHaveLength(4)
  expect(fitted.points.every(([x]) => x < 3)).toBe(true)
  expect(fitted.points[0]![1]).toBeCloseTo(0.09)
  expect(fitted.points[1]![1]).toBeCloseTo(
    door.position[1] + door.height / 2 - door.frameThickness / 2,
  )
  expect(fitted.anchors.every((a) => a.nodeId === door.id)).toBe(true)
  expect(layoutOnHost(graph, win.id).closed).toBe(true)
})
test('default posts use the rendered shaft, not the dimensions of the base', () => {
  const post = ColumnNode.parse({ crossSection: 'round', radius: 0.125 })
  const { anchors } = layoutOnHost({ [post.id]: post }, post.id)
  for (const {
    localPosition: [x, , z],
  } of anchors) {
    const gap = Math.hypot(x, z) - post.radius * 0.72
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(0.014)
  }
})

test('round and rectangular columns keep the cord outside the shaft, with trims clear', () => {
  for (const crossSection of ['round', 'square', 'rectangular'] as const) {
    const post = ColumnNode.parse({
      parentId: level.id,
      crossSection,
      radius: 0.26,
      shaftCornerRadius: 0,
      shaftStartScale: 1,
      shaftEndScale: 1,
      width: 0.2,
      depth: 0.44,
      position: [3, 0, 2],
      rotation: 0.7,
    })
    const { points, anchors } = layoutOnHost(nodes(post), post.id)
    expect(points.length).toBe(anchors.length)
    expect(points.length).toBeLessThanOrEqual(512)
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1]!.localPosition,
        b = anchors[i]!.localPosition
      const x = Math.abs((a[0] + b[0]) / 2),
        z = Math.abs((a[2] + b[2]) / 2)
      expect(a[1]).toBeLessThan(b[1])
      if (crossSection === 'round') expect(Math.hypot(x, z)).toBeGreaterThan(post.radius * Math.cos(Math.PI / getSegments(post)))
      else expect(x > 0.1 || z > (crossSection === 'square' ? 0.1 : 0.22)).toBe(true)
    }
  }
})
test('fence follows the deck, preserves each post, and supports a straight or sagging curved run', () => {
  const slab = SlabNode.parse({
    parentId: level.id,
    polygon: [
      [0, 0],
      [7, 0],
      [7, 4],
      [0, 4],
    ],
    elevation: 1.2,
  })
  const rail = FenceNode.parse({
    parentId: level.id,
    start: [0, 0],
    end: [6, 0],
    postSpacing: 2,
    height: 1.3,
    supportSlabId: slab.id,
    supportOffset: 0.1,
  })
  const graph = nodes(slab, rail)
  const drape = layoutOnHost(graph, rail.id)
  expect(drape.points).toHaveLength(4)
  expect(drape.points[0]![1]).toBeCloseTo(slab.elevation + rail.height + 0.095)
  expect(drape.curve).toBe('sag')
  expect(layoutOnHost(graph, rail.id, true).curve).toBe('straight')
  const curve = nodes(slab, { ...rail, curveOffset: 0.7 })
  const dipped = layoutOnHost(curve, rail.id),
    taut = layoutOnHost(curve, rail.id, true)
  expect(spanDepth(dipped, 0)).toBeGreaterThan(spanDepth(taut, 0))
  expect(dipped.points.at(-1)).toEqual(taut.points.at(-1))
})
test('shrub rules are explicit and do not infer separate plants inside merged imports', () => {
  const shrub = {
    type: 'trees:tree',
    id: 'tree_1',
    preset: 'bush',
    position: [2, 0, 3],
    height: 0.8,
  } as unknown as AnyNode
  expect(mountKind({ type: 'item', name: 'bush' })).toBe('bush')
  expect(() => layoutOnHost(nodes(shrub), shrub.id)).toThrow('请在三维场景中选取枝叶')
})
test('updating an automatic installation reuses its strand and respects read-only state', () => {
  const saved = useScene.getState(),
    restore = nodeRegistry._snapshot()
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  globalThis.requestAnimationFrame = () => 0
  globalThis.cancelAnimationFrame = () => {}
  try {
    if (!nodeRegistry.has(stringLightDefinition.kind)) registerNode(stringLightDefinition as never)
    const rail = FenceNode.parse({ parentId: level.id, start: [0, 0], end: [6, 0] })
    useScene.setState({ nodes: nodes(rail), readOnly: false, rootNodeIds: [level.id] })
    const first = commitLight(prepareHost(rail.id).settings, level.id)
    useScene.getState().updateNode(first.id as never, { colors: ['#ca1122'] } as never)
    const second = updateLight(first.id, { curve: 'straight' })
    expect(second.id).toBe(first.id)
    expect(second.curve).toBe('straight')
    expect(second.colors).toEqual(['#ca1122'])
    useScene.setState({ readOnly: true })
    expect(() => updateLight(first.id, { curve: 'sag' })).toThrow()
  } finally {
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
    useScene.temporal.getState().clear()
    useScene.setState(saved)
    restore()
  }
})

test('reach changes the range of each bulb without changing emission, color or attachments', () => {
  const original = pendant()
  expect(original.reachScale).toBe(2)
  for (const head of Object.keys(profiles) as (keyof typeof profiles)[]) {
    expect(bulbReach(head)).toBeCloseTo(2 * bulbReach(head, 1))
  }
  const short = changeLightNode(original, { reachScale: 1 })
  expect(geometryKey(short)).toBe(geometryKey(original))
  expect(short.anchors).toEqual(original.anchors)
  expect(changeLightNode(short, { brightness: 3 }).reachScale).toBe(1)
  expect(changeLightNode(JSON.parse(JSON.stringify(short)), {}).reachScale).toBe(1)
  expect(() => changeLightNode(original, { reachScale: 0 })).toThrow()
  expect(() => changeLightNode(original, { reachScale: 2.6 })).toThrow()
  const built = buildLightGeometry(original)
  try {
    const a = bulbEmitters(built, 's14', original.bulbSize, short.reachScale)!
    const b = bulbEmitters(built, 's14', original.bulbSize)!
    expect(a.reach).toBeCloseTo(1.75)
    expect(b.reach).toBeCloseTo(3.5)
    expect(a.power).toBe(b.power)
    expect(a.intensity).toBe(b.intensity)
    expect(a.centers.array).toEqual(b.centers.array)
    built.animate(0, 0, true, 0)
    expect(b.power.array.every((x) => x === 0)).toBe(true)
  } finally {
    built.dispose()
  }
})

test('world-space light grid includes all nearby bulbs and offscreen sources without quotas', () => {
  expect(candela(4 * Math.PI)).toBeCloseTo(1)
  const count = 1500,
    positions = new Float32Array(count * 4),
    flux = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    positions.set([i % 2 ? -0.2 : 0.2, 0, 0, 0.0001], 4 * i)
    flux.set([1, 0, 0, 0], 4 * i)
  }
  const grid = buildProductGrid({
    positions,
    ranges: new Float32Array(count).fill(0.82),
    down: new Uint8Array(count),
  })
  expect(grid.links).toBeGreaterThan(count)
  const result = grid.shade(flux, Float32Array.of(1), true)
  expect(result.some((x) => x > 15)).toBe(true)
  flux.fill(0, 0, 4 * (count - 1))
  expect(grid.shade(flux, Float32Array.of(1), true).every((x) => x < 2)).toBe(true)
})
test('world emitters follow transforms and color, respect visibility, and unregister completely', () => {
  const pool = createEmitterSync(),
    scene = new Scene(),
    mesh = new Group()
  const centers = new InstancedBufferAttribute(new Float32Array([2, 1, 3]), 3)
  const power = new InstancedBufferAttribute(new Float32Array([1, 0, 0]), 3)
  const release = registerEmitters(scene, {
    mesh,
    centers,
    power,
    reach: 1,
    intensity: 2,
    radius: 0.01,
  })
  scene.add(mesh)
  const light = pool.sync(scene)!
  expect(light.stats.count).toBe(1)
  expect(pool.sync(scene)).toBeNull()
  const indexVersion = light.index.node.value.version
  power.setY(0, 0.6)
  power.needsUpdate = true
  expect((pool.sync(scene)!.flux.node.value.image as { data: Float32Array }).data[1]).toBeCloseTo(
    0.6,
  )
  expect(light.index.node.value.version).toBe(indexVersion)
  mesh.position.x = 4
  expect(
    (pool.sync(scene)!.positions.node.value.image as { data: Float32Array }).data[0],
  ).toBeCloseTo(6)
  mesh.visible = false
  pool.sync(scene)
  expect(light.parent).toBeNull()
  mesh.visible = true
  expect(pool.sync(scene)!.stats.count).toBe(1)
  release()
  pool.sync(scene)
  expect(pool.stats.count).toBe(0)
  pool.dispose()
  expect(scene.children).toEqual([mesh])
})
test('wall washers use full physical rows with beam positions outside the surface', () => {
  const rows = washRows('oak', 0, true)
  expect(rows.some((r) => r.a[0] === 3.06)).toBe(true)
  expect(washRows('oak', 0, false).some((r) => r.a[0] === 3.06)).toBe(false)
  const original = washSettings.parse({ rows })
  expect(original.distance).toBe(3.6)
  const adjusted = washSettings.parse({ ...original, angle: 38, distance: 5.4 })
  expect(adjusted.angle).toBe(38)
  const run = washEmitters(new Group(), rows, adjusted.distance)
  expect(run.reach).toBe(5.4)
  expect(run.centers.count).toBe(rows.reduce((n, r) => n + r.count, 0))
  expect(run.centers.getZ(0)).toBeCloseTo(rows[0]!.a[2]! + rows[0]!.offset * rows[0]!.normal[2]!)
  expect(run.beam!.cosine).toBeGreaterThan(0)
})
test('a wall override replaces its own template lamps without blanking other floors or walls', () => {
  const row = { a: [0, 2.71, 0.09], b: [4, 2.71, 0.09], normal: [0, 0, 1], offset: 0.17, count: 5 }
  const wall = { ...row, a: [0, 2.98, 0.09], b: [2, 2.98, 0.09] }
  const group = new Group()
  const partial = washEmitters(group, [row], 3.6, [{ row: wall, baseY: 0 }])
  expect(partial.centers.count).toBe(2)
  expect(partial.centers.getX(0)).toBe(3)
  expect(partial.power.count).toBe(2)
  expect(washEmitters(group, [row], 3.6, [{ row: wall, baseY: 3.1 }]).centers.count).toBe(5)
  expect(
    washEmitters(group, [row], 3.6, [{ row: { ...wall, normal: [0, 0, -1] }, baseY: 0 }]).centers
      .count,
  ).toBe(5)
})
test('native item toggles and sliders use the full range and zero when off', () => {
  const reg = {
    nodeId: level.id,
    toggleIndex: 0,
    sliderIndex: 1,
    sliderMin: 0,
    sliderMax: 100,
    hasSlider: true,
    effect: { kind: 'light', color: '#ffeeaa', offset: [0, 1, 0], intensityRange: [1, 9] },
  } satisfies Parameters<typeof itemIntensity>[0]
  expect(itemIntensity(reg, [false, 100])).toBe(0)
  expect(itemIntensity(reg, [true, 50])).toBe(5)
  expect(itemIntensity(reg, [true, 100])).toBe(9)
})
test('the cable mesh follows every post support, including short rounded corners', () => {
  const post = ColumnNode.parse({
    crossSection: 'rectangular',
    width: 0.24,
    depth: 0.52,
    shaftCornerRadius: 0.02,
  })
  const settings = layoutOnHost(nodes(post), post.id)
  const built = buildLightGeometry(settings)
  try {
    const tube = built.group.getObjectByName('cable') as import('three').Mesh
    const vertex = tube.geometry.getAttribute('position')
    const sample = new Vector3()
    const tolerance = settings.cableRadius + Math.max(settings.cableRadius * 4, 0.012) / 2
    for (const point of settings.points) {
      const support = new Vector3(...point)
      let near = false
      for (let j = 0; j < vertex.count; j++) {
        if (sample.fromBufferAttribute(vertex, j).distanceToSquared(support) < tolerance ** 2) {
          near = true
          break
        }
      }
      expect(near).toBe(true)
    }
    const run = bulbEmitters(built, 'mini', settings.bulbSize)!
    expect(run.centers.count).toBe(built.layout.bulbs.length)
    built.animate(0, 0, true, 0)
    expect(run.power.getX(0)).toBe(0)
    built.animate(0, 0, true, 2)
    expect(run.power.getX(0)).toBeGreaterThan(0)
  } finally {
    built.dispose()
  }
})
