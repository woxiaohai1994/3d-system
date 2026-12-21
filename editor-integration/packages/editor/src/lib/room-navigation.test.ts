import { afterEach, expect, test } from 'bun:test'
import {
  DoorNode,
  detectSpacesForLevel,
  ItemNode,
  LevelNode,
  sceneRegistry,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import type { ModelSurfaceHit } from '@pascal-app/viewer'
import type { CameraControlsImpl } from '@react-three/drei'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Ray, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { computeBoundsTree } from 'three-mesh-bvh'
import { wallPassage } from '../components/editor/first-person/wall-passage'
import {
  containingRoom,
  landing,
  navigationSpaces,
  passageAt,
  RoomNavigation,
} from './room-navigation'

const original = useScene.getState()
const registered = new Map(sceneRegistry.nodes)
afterEach(() => {
  useScene.setState(original)
  sceneRegistry.nodes.clear()
  for (const [id, object] of registered) sceneRegistry.nodes.set(id, object)
})
function fixture() {
  const level = LevelNode.parse({ height: 2.5 })
  const points = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ]
  const walls = points.map((start, i) =>
    WallNode.parse({ start, end: points[(i + 1) % 4], parentId: level.id }),
  )
  const wall = walls[0]!
  const door = DoorNode.parse({ parentId: wall.id, wallId: wall.id })
  const window = WindowNode.parse({ parentId: wall.id, wallId: wall.id })
  const rooms = detectSpacesForLevel(level.id, walls).spaces
  const item = ItemNode.parse({
    parentId: level.id,
    asset: {
      id: 'box',
      name: 'box',
      category: 'furniture',
      src: '/box.glb',
      thumbnail: '',
      dimensions: [1, 1, 1],
    },
  })
  const all = [level, ...walls, door, window, item]
  useScene.setState({ nodes: Object.fromEntries(all.map((n) => [n.id, n])) })
  sceneRegistry.nodes.clear()
  const group = new Group()
  sceneRegistry.nodes.set(level.id, group)
  for (const w of walls) sceneRegistry.nodes.set(w.id, new Group())
  const eye = new Vector3(2, 1.35, -0.52)
  const point = new Vector3(2, 1.35, -0.05)
  return { rooms, level, group, walls, wall, door, window, item, eye, point }
}
test('the live room boundaries distinguish walls, openings, objects and unsheltered facades', () => {
  const { rooms, level, walls, wall, door, window, item, eye, point } = fixture()
  expect(rooms.length).toBe(1)
  for (const node of [wall, window, door]) {
    const pass = passageAt(rooms, eye, { id: node.id, point })!
    expect(pass.kind).toBe(node.type)
    expect(pass.from).toBeUndefined()
    expect(pass.to).toBe(rooms[0]!)
    const end = landing(rooms, pass, eye)!
    expect(containingRoom(rooms, end)).toBe(pass.to!)
    const exit = passageAt(rooms, end, { id: node.id, point })!
    expect(exit.from).toBe(pass.to!)
    expect(exit.to).toBeUndefined()
    expect(landing(rooms, exit, end)!.z).toBeLessThan(0)
    expect(landing(rooms, exit, end, true)!.z).toBeLessThan(-2)
  }
  expect(passageAt(rooms, eye, { id: item.id, point })).toBeUndefined()
  const open = detectSpacesForLevel(level.id, walls.slice(0, 3)).spaces
  expect(passageAt(open, eye, { id: wall.id, point })).toBeUndefined()
})
test('world-space eye and aim use the transformed level and reject the storey above', () => {
  const { rooms, wall, eye, point, group } = fixture()
  group.position.set(4, 3, -8)
  group.rotation.y = 1.12
  group.localToWorld(eye)
  group.localToWorld(point)
  const pass = passageAt(rooms, eye, { id: wall.id, point })!
  const end = landing(rooms, pass, eye)!
  expect(containingRoom(rooms, end)).toBe(rooms[0]!)
  expect(containingRoom(rooms, end.clone().setY(6))).toBeUndefined()
  expect(group.worldToLocal(end.clone()).z).toBeCloseTo(0.85)
})
test('clearance shortens the move or declines a blocked crossing', () => {
  const { rooms, wall, item, eye, point } = fixture()
  const pass = passageAt(rooms, eye, { id: wall.id, point })!
  const obstacle = new Mesh(new BoxGeometry(1, 2, 0.35), new MeshBasicMaterial())
  obstacle.position.set(2, 1, 0.94)
  sceneRegistry.nodes.set(item.id, obstacle)
  try {
    expect(landing(rooms, pass, eye)!.z).toBeLessThan(0.7)
    obstacle.position.z = 0.35
    expect(landing(rooms, pass, eye)).toBeUndefined()
  } finally {
    obstacle.geometry.dispose()
    obstacle.material.dispose()
  }
})
test('pressure decays, Alt overrides, reversing mid-flight restores the eye and clipping plane', () => {
  const { rooms, wall, point, eye } = fixture()
  const camera = new PerspectiveCamera(50, 1, 0.04, 500)
  camera.position.copy(eye)
  camera.lookAt(point)
  const control = {
    camera,
    getTarget: () => point.clone(),
    setLookAt(x: number, y: number, z: number) {
      camera.position.set(x, y, z)
    },
  } as unknown as CameraControlsImpl
  const nav = new RoomNavigation(() => ({ main: rooms[0]! }), {} as HTMLCanvasElement)
  const ray = new Ray(eye, point.clone().sub(eye).normalize())
  nav.pick(
    ray,
    {
      point: point.toArray(),
      targetId: wall.id,
      distance: eye.distanceTo(point),
    } as ModelSurfaceHit,
    false,
  )
  nav.input(control, -1, 0.2, 10)
  nav.input(control, -1, 0.25, 900)
  expect(nav.active).toBe(false)
  nav.bypass = true
  expect(nav.input(control, -1, 1, 940)).toBe(Infinity)
  nav.bypass = false
  for (let i = 0; i < 3; i++) nav.input(control, -1, 0.18, 1000 + 80 * i)
  expect(nav.active).toBe(true)
  for (let i = 0; i < 11; i++) nav.step(control, 1 / 60)
  expect(camera.position.z).toBeGreaterThan(eye.z)
  nav.input(control, 1, 0.18, 1300)
  for (let i = 0; i < 16; i++) nav.step(control, 1 / 60)
  expect(nav.active).toBe(false)
  expect(nav.state).toBe('outside')
  expect(camera.position.distanceTo(eye)).toBeLessThan(0.001)
  expect(camera.near).toBe(0.04)
})

test('a reopened scene with unpublished spaces reuses native detection without touching nodes', () => {
  const { rooms, wall } = fixture()
  const nodes = useScene.getState().nodes
  let published: Record<string, (typeof rooms)[number]> = {}
  const read = navigationSpaces(() => published)
  const first = read()
  expect(Object.values(first)[0]?.wallIds).toEqual(rooms[0]!.wallIds)
  expect(read()).toBe(first)
  expect(useScene.getState().nodes).toBe(nodes)
  const next = { ...nodes }
  delete next[wall.id]
  useScene.setState({ nodes: next })
  expect(read()).toEqual({})
  published = first
  expect(read()).toBe(published)
})

test('the closer object gets detail control even with an enclosed room behind it', () => {
  const { rooms, item, eye, point } = fixture()
  const nav = new RoomNavigation(() => ({ main: rooms[0]! }), {} as HTMLCanvasElement)
  const ray = new Ray(eye, point.clone().sub(eye).normalize())
  nav.pick(
    ray,
    {
      targetId: item.id,
      point: point.toArray(),
      distance: eye.distanceTo(point),
    } as ModelSurfaceHit,
    false,
  )
  expect(nav.state).toBe('detail')
  expect(nav.input({} as CameraControlsImpl, -1, 1, 400)).toBe(Infinity)
  expect(nav.active).toBe(false)
})

test('an interior partition permits a door crossing but never a solid wall shortcut', () => {
  const { level, walls, door } = fixture()
  const partition = WallNode.parse({ start: [2, 0], end: [2, 4], parentId: level.id })
  const opening = { ...door, parentId: partition.id, wallId: partition.id }
  useScene.setState({
    nodes: { ...useScene.getState().nodes, [partition.id]: partition, [opening.id]: opening },
  })
  sceneRegistry.nodes.set(partition.id, new Group())
  const rooms = detectSpacesForLevel(level.id, [...walls, partition]).spaces
  expect(rooms).toHaveLength(2)
  const eye = new Vector3(1.4, 1.4, 2)
  const point = new Vector3(1.95, 1.4, 2)
  expect(passageAt(rooms, eye, { id: partition.id, point })).toBeUndefined()
  const pass = passageAt(rooms, eye, { id: opening.id, point })!
  expect(pass.from).toBe(containingRoom(rooms, eye)!)
  expect(pass.to).toBe(containingRoom(rooms, new Vector3(3, 1.4, 2))!)
  expect(landing(rooms, pass, eye, true)!.x).toBeCloseTo(2.85)
})

test('checking a wall never moves the walker and requires a clear grounded destination', () => {
  const { rooms, wall } = fixture()
  const facade = new Mesh(new BoxGeometry(4, 2.5, 0.1), new MeshBasicMaterial())
  facade.position.set(2, 1.25, 0)
  facade.updateMatrixWorld()
  sceneRegistry.nodes.set(wall.id, facade)
  const ground = new Mesh(
    mergeGeometries([
      new BoxGeometry(8, 0.1, 8).translate(2, -0.05, 2),
      facade.geometry.clone().translate(2, 1.25, 0),
    ]),
  )
  computeBoundsTree.call(ground.geometry)
  const outside = new Vector3(2, 1.142, -0.31)
  const check = () => wallPassage(rooms, ground, outside, Math.PI, 1.15, 1.8)
  const pass = check()
  expect(pass?.entering).toBe(true)
  expect(pass?.end.z).toBeGreaterThan(1.5)
  expect(outside.toArray()).toEqual([2, 1.142, -0.31])
  expect(wallPassage(rooms, ground, outside, 0, 1.15, 1.8)).toBeUndefined()
  expect(wallPassage([], ground, outside, Math.PI, 1.15, 1.8)).toBeUndefined()
  const inside = new Vector3(2, 1.142, 0.31)
  expect(wallPassage(rooms, ground, inside, 0, 1.15, 1.8)?.entering).toBe(false)
  expect(inside.toArray()).toEqual([2, 1.142, 0.31])
  ground.geometry.translate(0, -2, 0)
  computeBoundsTree.call(ground.geometry)
  expect(check()).toBeUndefined()
  expect(outside.toArray()).toEqual([2, 1.142, -0.31])
  facade.geometry.dispose()
  ground.geometry.dispose()
})
