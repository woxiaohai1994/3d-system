import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  ItemNode,
  LevelNode,
  pathLengths,
  pathPointDistance,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { createBoundedSurfaceProximityQuery } from '@pascal-app/viewer'
import { BoxGeometry, ExtrudeGeometry, Group, Line3, Matrix4, Mesh, Shape, Vector3 } from 'three'
import { defaultBoundary } from './boundary-layout'
import { changeLightNode } from './commands'
import { lampCollisionBounds } from './geometry'
import { itemRim, readItemRim, rimPath } from './item-rim'
import { cableRuns, makeLayout } from './layout'
import { emptyLayoutHint } from './layout-hint'
import { bulbLook } from './quick-layout'
import { StringLightNode, type Vec3 } from './schema'
import { checkLightSurfaceClearance } from '../test/clearance-probe'

const saved = useScene.getState(),
  registered = new Map(sceneRegistry.nodes)
const level = LevelNode.parse({ level: 0 })
const host = ItemNode.parse({
  parentId: level.id,
  asset: { id: 'arbitrary', src: '/local/1.glb', name: 'Shape', category: 'other', thumbnail: '' },
})
const root = new Group(),
  model = new Group()
root.add(model)
beforeEach(() => {
  sceneRegistry.nodes.clear()
  model.clear()
  model.add(new Mesh(new BoxGeometry(2, 0.1, 1)))
  sceneRegistry.nodes.set(level.id, root)
  sceneRegistry.nodes.set(host.id, model)
  useScene.setState({ nodes: { [level.id]: level, [host.id]: host } })
})
afterEach(() => {
  useScene.setState(saved)
  sceneRegistry.nodes.clear()
  for (const [k, v] of registered) sceneRegistry.nodes.set(k, v)
})
function install(shift = 0, closed = true, edge = 0, hit?: Vec3) {
  const path = itemRim(
    host.id,
    level.id,
    { ...defaultBoundary, range: closed ? 'loop' : 'edge', edge, rim: { shift, inset: 0 } },
    0.0018,
    hit,
  )
  return StringLightNode.parse({
    ...bulbLook('mini'),
    ...path,
    quickMount: 'rim',
    parentId: level.id,
    spacing: 0.1,
    curve: 'straight',
    fixture: 'strand',
    cableRadius: 0.0018,
    orientation: 'down',
  })
}
const length = (pts: Vec3[]) => pathLengths(pts, pathPointDistance).at(-1)!
const query = () => createBoundedSurfaceProximityQuery([{ id: host.id, object: model }])
test('closed slide rotates bulb stations without moving the cable or changing density', () => {
  const base = install(),
    before = makeLayout(base)
  for (const shift of [0.125, -0.225, 0.25, -0.5, 0.5]) {
    const n = install(shift)
    const layout = makeLayout(n)
    expect(n.points).toEqual(base.points)
    expect(layout.bulbs.length).toBe(before.bulbs.length)
    expect(layout.cable).toEqual(before.cable)
    expect(layout.bulbs[0]!.mount).not.toEqual(before.bulbs[0]!.mount)
    expect(layout.bulbs.every((bulb, i) => bulb.color === before.bulbs[i]!.color)).toBe(true)
  }
  expect(makeLayout(install(0.5)).bulbs).toEqual(makeLayout(install(-0.5)).bulbs)
})

test('a shifted single edge wraps over both corners with unchanged length and no floating chord', () => {
  const hit: Vec3 = [0, 0.05, 0.5]
  const n = install(0, false, 0, hit)
  const near = query()
  expect(n.points).toHaveLength(2)
  expect(n.points[0]![2]).toBeGreaterThan(0.5)
  for (const delta of [-0.45, -0.2, -0.03, 0, 0.1, 0.25, 0.49]) {
    const next = install(delta, false, 0, hit)
    expect(length(next.points)).toBeCloseTo(length(n.points), 6)
    if (delta) expect(next.points.length).toBeGreaterThanOrEqual(3)
    for (const run of cableRuns(next, next.points)) {
      for (let i = 1; i < run.length; i++)
        for (let j = 0; j <= 10; j++) {
          const p = new Vector3(...run[i - 1]!).lerp(new Vector3(...run[i]!), j / 10)
          expect(near(new Line3(p, p), 0.05)?.distance).toBeLessThanOrEqual(0.00181)
        }
    }
    expect(next.anchors.every((a) => a.nodeId === host.id)).toBe(true)
  }
})

test('a ledge leaves only connected drops above it without moving the wire or changing other stations', () => {
  model.children[0]!.position.y = 1.75
  const base = install(0, false, 0, [0, 1.8, 0.5])
  const bar = new Mesh(new BoxGeometry(0.81, 0.08, 0.25))
  for (const fixture of ['curtain', 'icicle'] as const) {
    const n = StringLightNode.parse({
      ...base,
      fixture,
      boundary: { ...base.boundary, taut: true },
      dropLength: 1.2,
      dropSpacing: 0.2,
      spacing: 0.1,
      naturalness: 0,
      sway: 0,
    })
    const clear = makeLayout(n)
    bar.position.set(0, 1.37, 0.53)
    model.add(bar)
    root.updateMatrixWorld(true)
    const result = makeLayout(n)
    const centre = result.bulbs.filter((b) => Math.abs(b.position[0]) < 0.32)
    expect(centre.length).toBeGreaterThan(0)
    expect(centre.length).toBeLessThan(
      clear.bulbs.filter((b) => Math.abs(b.position[0]) < 0.32).length,
    )
    expect(centre.every((b) => b.position[1] > 1.41)).toBe(true)
    expect(result.cable).toEqual(clear.cable)
    expect(result.bulbs.filter((b) => Math.abs(b.position[0]) > 0.5)).toEqual(
      clear.bulbs.filter((b) => Math.abs(b.position[0]) > 0.5),
    )
    expect(
      checkLightSurfaceClearance(n, new Matrix4(), lampCollisionBounds(n), query()).collisions,
    ).toBe(0)
    expect(result.shortenedColumns).toBeGreaterThan(0)
    bar.scale.x = 3
    root.updateMatrixWorld(true)
    const trimmed = makeLayout(n)
    expect(trimmed.hem![1]).toBeGreaterThan(1.41)
    expect(trimmed.bulbs.some((b) => b.position === trimmed.hem)).toBe(true)
    expect(trimmed.effectiveDropLength).toBeLessThan(n.dropLength)
    bar.position.y = 1.73
    root.updateMatrixWorld(true)
    expect(makeLayout(n).bulbs.filter((b) => Math.abs(b.position[0]) < 0.32)).toHaveLength(0)
    expect(emptyLayoutHint(n, makeLayout(n))?.label).toBe('下方被挡住')
    model.remove(bar)
    bar.scale.x = 1
    expect(makeLayout(n).bulbs).toEqual(clear.bulbs)
  }
})

test('one strip and touching subdivisions keep the same first vertex when rotated and reordered', () => {
  const reference = readItemRim(host.id, level.id, true)
  const split = new Group()
  model.clear()
  model.add(split)
  for (const pieces of [2, 5, 30]) {
    split.clear()
    for (let i = pieces - 1; i >= 0; i--) {
      const board = new Mesh(new BoxGeometry(2, 0.1, 1 / pieces))
      board.position.z = -0.5 + (i + 0.5) / pieces
      split.add(board)
    }
    model.rotation.y = 0.8127
    model.position.set(-2, 0.456, 4)
    try {
      const result = readItemRim(host.id, level.id, true)
      expect(result.vertices).toHaveLength(reference.vertices.length)
      for (const [i, p] of result.vertices.entries()) {
        const local = new Vector3(...p).applyMatrix4(result.local).toArray()
        expect(pathPointDistance(reference.vertices[i]!, local)).toBeLessThan(0.00001)
      }
    } finally {
      model.rotation.y = 0
      model.position.set(0, 0, 0)
    }
  }
})

test('a taut crossing carries a pendant but never supplies a fastener or an unsupported terminal', () => {
  const source = install()
  model.clear()
  for (const z of [-0.55, 0.55]) {
    const m = new Mesh(new BoxGeometry(2, 0.1, 1))
    m.position.z = z
    model.add(m)
  }
  const settings = { ...defaultBoundary, taut: true, range: 'edge' as const }
  const edge = itemRim(host.id, level.id, settings, 0.0018, [1, 0.05, 0])
  const n = StringLightNode.parse({ ...source, ...edge, distribution: 'count', count: 5 })
  const wire = makeLayout(n)
  expect(wire.runs[0]).toEqual(wire.cable)
  expect(wire.bulbs).toHaveLength(5)
  expect(Math.abs(wire.bulbs[2]!.mount[2])).toBeLessThan(0.00001)
  const clip = makeLayout({ ...n, fixture: 'clip', clipAngle: 90, bulbHead: 'c9' })
  expect(clip.bulbs).toHaveLength(4)
  expect(clip.bulbs.every((b) => Math.abs(b.mount[2]) >= 0.04999)).toBeTrue()
  expect(clip.bulbs.map((b) => b.station)).toEqual([0, 1, 3, 4])
  const path = rimPath(readItemRim(host.id, level.id, true), edge.boundary.edge, 0.0018)
  const shift = path.lengths[1]! / (2 * path.perimeter)
  const slide = itemRim(host.id, level.id, { ...edge.boundary, rim: { shift, inset: 0 } }, 0.0018)
  const end = makeLayout({ ...n, ...slide }).runs[0]![0]!
  expect(Math.abs(end[2])).toBeCloseTo(0.05, 4)
})
test('thin contact only exempts hardware against the selected host', () => {
  const n = install()
  const run = (cast: ReturnType<typeof query>) =>
    checkLightSurfaceClearance(n, new Matrix4(), lampCollisionBounds(n), cast)
  expect(run(query()).collisions).toBe(0)
  const slab = new Mesh(new BoxGeometry(0.07, 0.07, 0.07))
  slab.position.fromArray(n.points[0]!)
  const cast = createBoundedSurfaceProximityQuery([
    { id: host.id, object: model },
    { id: 'extra', object: slab },
  ])
  expect(run(cast).conflictIds.has('extra')).toBe(true)
})
test('change of wire radius refits the offset, manual edits are preserved', () => {
  const n = install(0.1)
  const expected = itemRim(host.id, level.id, n.boundary!, 0.0006)
  expect(changeLightNode(n, { cableRadius: 0.0006 }).points).toEqual(expected.points)
  n.points[0]![1] += 0.05
  expect(changeLightNode(n, { cableRadius: 0.0006 }).points).toEqual(n.points)
})
test('trying a thinner wire limits penetration without losing the previous inset', () => {
  for (const closed of [true, false]) {
    const seed = install(-0.12, closed)
    const path = itemRim(
      host.id,
      level.id,
      { ...seed.boundary!, rim: { shift: -0.12, inset: 0.002 } },
      0.004,
    )
    const original = StringLightNode.parse({ ...seed, ...path, cableRadius: 0.004 })
    const thin = changeLightNode(original, { cableRadius: 0.0006 })
    expect(thin.boundary?.distance).toBe(0)
    expect(thin.points).toEqual(itemRim(host.id, level.id, seed.boundary!, 0).points)
    const restored = changeLightNode(thin, { cableRadius: 0.004 })
    expect(restored.boundary).toEqual(original.boundary)
    expect(restored.points).toEqual(original.points)
  }
})
test('joints remove the cable and bulbs only where the tabletop is missing, also after a shift', () => {
  model.clear()
  for (const z of [-0.505, 0.505]) {
    const panel = new Mesh(new BoxGeometry(2, 0.1, 1))
    panel.position.z = z
    model.add(panel)
  }
  const n = install()
  expect(n.boundary!.rim!.cuts).toHaveLength(2)
  const span = n.boundary!.rim!.cuts![0]![0]
  const path = rimPath(readItemRim(host.id, level.id), n.boundary!.edge, 0.0018)
  const first = install(0.012, false, (span + n.boundary!.edge) % 4)
  expect(first.boundary!.rim!.cuts).toHaveLength(1)
  for (const light of [n, first]) {
    const layout = makeLayout(light)
    expect(layout.bulbs.every((b) => Math.abs(b.mount[2]) > 0.004)).toBe(true)
    const sections = cableRuns(light, layout.cable)
    expect(sections.length).toBe(light.closed ? 3 : 2)
    const full = light.closed ? path.perimeter : length(first.points)
    expect(full - sections.reduce((s, run) => s + length(run), 0)).toBeCloseTo(
      light.closed ? 0.02 : 0.01,
      4,
    )
  }
})
test('inner turn keeps the wire, avoids crowded lamps even when a short selection starts at the corner', () => {
  const shape = new Shape()
  shape.moveTo(0, 0)
  for (const [x, z] of [
    [4, 0],
    [4, 1],
    [2, 1],
    [2, 3],
    [0, 3],
  ] as const)
    shape.lineTo(x, z)
  shape.closePath()
  const g = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  model.clear()
  model.add(new Mesh(g))
  const start = install()
  const idx = start.points.findIndex(
    ([x, , z]) => Math.abs(x - 2) < 0.005 && Math.abs(z + 1) < 0.005,
  )
  expect(idx).toBeGreaterThanOrEqual(0)
  for (const closed of [true, false]) {
    const n = install(0, closed, idx)
    const layout = makeLayout(n)
    expect(layout.warnings.some((w) => w.includes('内角'))).toBe(true)
    expect(layout.bulbs.length).toBeGreaterThan(0)
    expect(
      checkLightSurfaceClearance(n, new Matrix4(), lampCollisionBounds(n), query()).collisions,
    ).toBe(0)
    expect(layout.runs[0]).toEqual(layout.cable)
  }
})
