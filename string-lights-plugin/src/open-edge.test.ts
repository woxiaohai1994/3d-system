import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ItemNode, LevelNode, sceneRegistry, useScene } from '@pascal-app/core'
import { createSceneSurfaceQuery, sceneSurfaceRim } from '@pascal-app/editor/surfaces'
import { BoxGeometry, Group, Matrix4, Mesh, Ray, Vector3 } from 'three'
import { draftPath, prepareExtension } from './drafting'
import { itemRim, refitRimRadius } from './item-rim'
import { makeLayout } from './layout'
import { initialBoundary, prepareHost } from './quick-install'
import { bulbLook } from './quick-layout'
import { LightSettings, StringLightNode, type Vec3 } from './schema'
import { useLightDraft } from './store'

const saved = useScene.getState()
const previous = useLightDraft.getState()
const registered = new Map(sceneRegistry.nodes)
const level = LevelNode.parse({ level: 0 })
const host = ItemNode.parse({
  parentId: level.id,
  asset: { id: 'test', name: 'Test', src: '/a.glb', category: 'furniture', thumbnail: '' },
})
const root = new Group()
const model = new Group()
const board = (width = 2) => new Mesh(new BoxGeometry(width, 1, 0.04, 8))
const config = { ...initialBoundary('rim', 0), range: 'loop' as const }
beforeEach(() => {
  root.position.set(0, 0, 0)
  root.rotation.set(0, 0, 0)
  root.clear().add(model)
  model.clear().add(board())
  model.position.set(0, 0, 0)
  model.rotation.set(0, 0, 0)
  model.scale.set(1, 1, 1)
  sceneRegistry.nodes.clear()
  sceneRegistry.nodes.set(level.id, root)
  sceneRegistry.nodes.set(host.id, model)
  useScene.setState({ nodes: { [level.id]: level, [host.id]: host } })
  const settings = LightSettings.parse({
    ...previous.settings,
    ...bulbLook('mini'),
    fixture: 'strand',
    orientation: 'down',
    spacing: 0.1,
    cableRadius: 0.0018,
  })
  useLightDraft.setState({ settings, points: [], anchors: [], automatic: null })
})
afterEach(() => {
  useScene.setState(saved)
  useLightDraft.setState(previous)
  sceneRegistry.nodes.clear()
  for (const [k, v] of registered) sceneRegistry.nodes.set(k, v)
})

function select(point: Vec3 = [0.2, 0.49, 0.02], normal: Vec3 = [0, 0, 1]) {
  root.updateMatrixWorld()
  const direction = new Vector3(...normal).transformDirection(model.matrixWorld)
  const origin = new Vector3(...point).applyMatrix4(model.matrixWorld).addScaledVector(direction, 3)
  const hit = createSceneSurfaceQuery({ targetIds: [host.id] })(
    new Ray(origin, direction.negate()),
  )!
  expect(hit?.targetId).toBe(host.id)
  return prepareHost(
    host.id,
    'outline',
    hit.normal,
    undefined,
    config,
    undefined,
    level.id,
    hit.point,
  )
}
test('a pointer can fit the whole supported side of a thin divided board, never its closing chord', () => {
  expect(sceneSurfaceRim({ targetIds: [host.id] }, new Matrix4(), true)).toBeUndefined()
  const preview = select()
  expect(useLightDraft.getState().automatic).toBeNull()
  preview.apply()
  const n = StringLightNode.parse({
    ...JSON.parse(JSON.stringify(useLightDraft.getState().settings)),
    parentId: level.id,
  })
  expect(n.closed).toBe(false)
  expect(n.boundary?.range).toBe('edge')
  expect(n.boundary?.rim?.open).toBeDefined()
  expect(n.points.length).toBe(2)
  expect(n.points[0]![0]).toBeCloseTo(1, 6)
  expect(n.points[1]![0]).toBeCloseTo(-1, 6)
  for (const p of n.points) expect(p[2]).toBeCloseTo(0.0218, 6)
  expect(n.anchors[0]!.normal?.[2]).toBeCloseTo(1, 6)
  const layout = makeLayout(n)
  expect(layout.bulbs.length).toBeGreaterThan(1)
  expect(layout.bulbs.every((x) => x.mount[2] > 0.02)).toBe(true)
  expect(refitRimRadius(n, 0.004)?.points[0]![2]).toBeCloseTo(0.024, 6)
  const extension = prepareExtension(n, 'bezier', host.id)
  expect(extension.points).toHaveLength(2)
  expect(draftPath(extension).boundary?.rim?.open).toEqual(n.boundary?.rim?.open)
  const extended = draftPath({ ...extension, points: [...n.points, [0, 1, 2]] })
  expect(extended.points).toHaveLength(3)
  expect(extended.anchors).toEqual(n.anchors)
  expect(extended.boundary).toBeUndefined()
  expect(extended.closed).toBe(false)
  expect(extended.quickMount).toBeUndefined()
})
test('moving a hit to the opposite face changes side, centre and off-plane hits cannot pick a hidden edge', () => {
  expect(select([0.1, 0.49, -0.02], [0, 0, -1]).settings.anchors[0]!.normal?.[2]).toBeCloseTo(-1)
  expect(select([0.1, 0.5, 0.019], [0, 1, 0]).settings.anchors[0]!.normal?.[2]).toBeCloseTo(1)
  expect(() => select([0.1, 0, 0.02])).toThrow()
  expect(() =>
    itemRim(host.id, level.id, config, 0.0018, [0.3, 0.49, 0.03], undefined, [0, 0, 1]),
  ).toThrow()
  expect(() => itemRim(host.id, level.id, config, 0.0018)).toThrow()
})
test('an unsupported gap between separated boards is never crossed, including in taut mode and after a previous closed query', () => {
  const left = board(0.5),
    right = board(0.5)
  left.position.x = -0.75
  right.position.x = 0.75
  model.clear().add(new Mesh(new BoxGeometry(2, 1, 0.4)))
  expect(select([0.1, 0.49, 0.2]).settings.closed).toBe(true)
  model.clear().add(left, right)
  expect(sceneSurfaceRim({ targetIds: [host.id] }, new Matrix4(), true)).toBeUndefined()
  const l = select([-0.8, 0.49, 0.02]).settings
  const r = select([0.8, 0.49, 0.02]).settings
  expect(l.points.every((p) => p[0] < 0)).toBe(true)
  expect(r.points.every((p) => p[0] > 0)).toBe(true)
  expect(() =>
    itemRim(host.id, level.id, config, 0.0018, [0, 0.49, 0.02], undefined, [0, 0, 1]),
  ).toThrow()
})
test('a panel crossing clips the selected component, then becomes available on the next real hit', () => {
  const cross = new Mesh(new BoxGeometry(0.2, 0.2, 0.04))
  cross.position.set(0, 0.5, 0.03)
  model.add(cross)
  const path = select([0.7, 0.49, 0.02]).settings
  expect(path.points.every((p) => p[0] >= 0.1)).toBe(true)
  cross.visible = false
  expect(select([0.7, 0.49, 0.02]).settings.points[1]![0]).toBeCloseTo(-1)
})
test('an incident bevel can be picked but a different plane through that same edge cannot', () => {
  const geo = new BoxGeometry(2, 0.06, 0.04)
  const points = geo.getAttribute('position')
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) < 0 && points.getZ(i) > 0) points.setZ(i, -0.01)
  }
  model.clear().add(new Mesh(geo))
  const n = select([0, 0.02, 0.015]).settings
  expect(n.points[0]![1]).toBeCloseTo(0.03, 6)
  expect(n.points[0]![2]).toBeCloseTo(0.0218, 6)
  expect(() =>
    itemRim(host.id, level.id, config, 0.0018, [0, 0.03, 0.02], undefined, [0, 0, 1]),
  ).toThrow()
})
test('reapplying inset after a level transform and mirrored host preserves exterior and open endpoints', () => {
  root.position.set(5, 2, 3)
  root.rotation.y = 0.37
  model.rotation.y = 0.8
  model.position.set(1, 1, 2)
  model.scale.set(2, 1, 1.5)
  const base = select().settings
  const boundary = {
    ...base.boundary!,
    range: 'loop' as const,
    rim: { ...base.boundary!.rim!, inset: 0.001, shift: 0.3 },
  }
  model.scale.x *= -1
  const moved = itemRim(host.id, level.id, boundary, 0.0018)
  expect(moved.closed).toBe(false)
  expect(moved.boundary.rim.shift).toBe(0)
  for (const anchor of moved.anchors) {
    expect(Math.abs(anchor.localPosition[0])).toBeCloseTo(1, 6)
    expect(anchor.localPosition[2]).toBeCloseTo(0.02 + 0.0008 / 1.5, 6)
  }
})
