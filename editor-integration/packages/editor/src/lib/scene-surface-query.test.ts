import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ItemNode, LevelNode, sceneRegistry, useScene } from '@pascal-app/core'
import { registerInstanceSweep } from '@pascal-app/viewer'
import {
  BoxGeometry,
  ExtrudeGeometry,
  Shape,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Ray,
  Vector2,
  Vector3,
} from 'three'
import {
  connectedPathCuts,
  createPlacementClearance,
  createSceneSurfaceProximityQuery,
  createSceneSurfaceQuery,
  nearestSurfaceEdges,
  projectSceneSurfacePoint,
  querySceneSurface,
  sceneSurfaceRim,
  sceneSurfaceTargets,
  visiblePointerSurfaces,
} from './scene-surface-query'

const saved = useScene.getState(),
  registered = new Map(sceneRegistry.nodes)
const level = LevelNode.parse({ level: 0 }),
  other = LevelNode.parse({ level: 1 })
const item = (name: string, parentId: string) =>
  ItemNode.parse({
    name,
    parentId,
    asset: { id: name, name, category: 'furniture', thumbnail: '', src: '/test.glb' },
  })
const a = item('a', level.id),
  b = item('b', level.id),
  c = item('c', other.id)
const ray = new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, -1))
beforeEach(() => {
  sceneRegistry.nodes.clear()
  useScene.setState({
    nodes: { [level.id]: level, [other.id]: other, [a.id]: a, [b.id]: b, [c.id]: c },
  })
  for (const [i, node] of [a, b, c].entries()) {
    const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())
    mesh.position.z = i * 3
    sceneRegistry.nodes.set(node.id, mesh)
  }
})
afterEach(() => {
  useScene.setState(saved)
  sceneRegistry.nodes.clear()
  for (const [id, object] of registered) sceneRegistry.nodes.set(id, object)
})

test('repeat queries follow the current drawn surface, mode and transform without reusing mutable results', () => {
  const group = new Group()
  sceneRegistry.nodes.set(a.id, group)
  const left = new Mesh(new BoxGeometry(2, 0.1, 1))
  const right = new Mesh(new BoxGeometry(2, 0.1, 1))
  right.position.z = 1.06
  group.add(left, right)
  const read = (taut = true) => sceneSurfaceRim({ targetIds: [a.id] }, new Matrix4(), taut)
  const rim = read()!
  expect(rim.cuts).toHaveLength(2)
  rim.cuts![0]![0] = 42
  rim.hull[0]![0] = 100
  expect(read()?.cuts?.[0]?.[0]).not.toBe(42)
  expect(read()?.hull[0]?.[0]).toBeCloseTo(-1)
  expect(read(false)).toBeUndefined()
  expect(read()?.cuts).toHaveLength(2)
  group.position.x = 5
  expect(read()?.hull[0]?.[0]).toBeCloseTo(4)
  right.visible = false
  expect(read()?.cuts).toBeUndefined()
  right.visible = true
  expect(read()?.cuts).toHaveLength(2)
  right.geometry.translate(0, 0, -0.06)
  expect(read()?.cuts).toBeUndefined()
  right.geometry.translate(0, 0, 0.06)
  expect(read()?.cuts).toHaveLength(2)
  group.visible = false
  expect(read()).toBeUndefined()
})

test('level scope, explicit target scope, exclusion and stale IDs never fall back to unrelated models', () => {
  expect(querySceneSurface(ray, { levelId: level.id })?.targetId).toBe(b.id)
  expect(querySceneSurface(ray, { levelId: level.id, targetIds: [a.id] })?.targetId).toBe(a.id)
  expect(querySceneSurface(ray, { targetIds: [] })).toBeNull()
  expect(querySceneSurface(ray, { targetIds: ['deleted'] })).toBeNull()
  expect(querySceneSurface(ray, { levelId: level.id, excludeIds: [b.id] })?.targetId).toBe(a.id)
  expect(querySceneSurface(ray, { levelId: level.id, targetIds: [c.id] })).toBeNull()
})

test('hidden semantic ancestors are excluded even before the renderer updates', () => {
  useScene.setState({
    nodes: { ...useScene.getState().nodes, [level.id]: { ...level, visible: false } },
  })
  expect(sceneSurfaceTargets({ levelId: level.id })).toHaveLength(0)
})

test('nested physical objects keep their own identity and excluded children cannot be hit through a parent target', () => {
  const root = new Group(),
    child = sceneRegistry.nodes.get(b.id)!
  root.add(child)
  sceneRegistry.nodes.set(a.id, root)
  useScene.setState({ nodes: { ...useScene.getState().nodes, [b.id]: { ...b, parentId: a.id } } })
  expect(querySceneSurface(ray, { targetIds: [a.id] })?.targetId).toBe(b.id)
  expect(querySceneSurface(ray, { targetIds: [a.id], excludeIds: [b.id] })).toBeNull()
})

test('bounded point projection retains a nearby original host, with no distant jump', () => {
  expect(
    projectSceneSurfacePoint([0.2, 0.4, 1.05], 0.15, { targetIds: [a.id] })?.point[2],
  ).toBeCloseTo(1)
  expect(projectSceneSurfacePoint([0, 0, 1.5], 0.15, { targetIds: [a.id] })).toBeNull()
  expect(projectSceneSurfacePoint([0, 0, 1], -1, { targetIds: [a.id] })).toBeNull()
})

test('placement can include motion from either side without changing visible picking or exclusions', () => {
  const mesh = new InstancedMesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial(), 1)
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(-2, 0, 0))
  registerInstanceSweep(mesh, {
    matrixAt: (_, phase, out) => out.makeTranslation(phase * 2, 0, 0),
    travel: () => 2,
  })
  sceneRegistry.nodes.set(a.id, mesh)
  const scope = { targetIds: [a.id], levelId: level.id }
  const p = new Vector3(0.8, 0, 0)
  const scan = createPlacementClearance(
    createSceneSurfaceProximityQuery({ ...scope, includeMotion: true }),
  )
  scan.check(p, p, 0.02)
  expect(scan.result.movingIds.has(a.id)).toBe(true)
  const exclude = createPlacementClearance(
    createSceneSurfaceProximityQuery({ ...scope, includeMotion: true, excludeIds: [a.id] }),
  )
  exclude.check(p, p, 0.02)
  expect(exclude.result.collisions).toBe(0)
  expect(querySceneSurface(ray, scope)).toBeNull()
  const move = createPlacementClearance(createSceneSurfaceProximityQuery(scope))
  move.check(p, p, 0.02)
  expect(move.result.collisions).toBe(0)
  move.check(p, p, 4.02, {
    travel: 4,
    radius: 0.02,
    at: (phase, line) => {
      line.start.set(0.8 + 4 * phase, 0, 0)
      line.end.copy(line.start)
    },
  })
  expect(move.result.movingIds.has(a.id)).toBe(true)
  expect(move.result.collisions).toBe(1)
})

test('pointer choices use only the nearest visible surface per ray, with the centre first', () => {
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.01, 30)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const front = sceneRegistry.nodes.get(c.id)!
  front.scale.x = 0.1
  const hits = visiblePointerSurfaces(
    new Vector2(),
    camera,
    { width: 100, height: 100 },
    createSceneSurfaceQuery(),
  )
  expect(hits.map((h) => h.targetId)).toEqual([c.id, b.id])
  front.scale.x = 1
  front.updateMatrixWorld()
  expect(
    visiblePointerSurfaces(
      new Vector2(),
      camera,
      { width: 100, height: 100 },
      createSceneSurfaceQuery(),
    ).map((h) => h.targetId),
  ).toEqual([c.id])
})

test('a wall partitions an outline at both crossings without joining through the opposite face', () => {
  const cuts = new Map<number, [number, number][]>([
    [
      1,
      [
        [0.65, 0.74],
        [0.66, 0.7],
      ],
    ],
    [3, [[0.24, 0.31]]],
  ])
  const masked = (at: number, closed = true) => connectedPathCuts(cuts, 4, at, closed)
  const hides = (c: typeof cuts, i: number, t: number) =>
    !!c.get(i)?.some(([a, b]) => a <= t && b >= t)
  for (const at of [0, 0.5, 1.3, 3.7]) {
    const front = masked(at)
    expect(hides(front, 0, 0.5)).toBe(false)
    expect(hides(front, 2, 0.5)).toBe(true)
    expect(hides(front, 1, 0.2)).toBe(false)
    expect(hides(front, 3, 0.12)).toBe(true)
  }
  expect(hides(masked(2.4), 0, 0.5)).toBe(true)
  expect(hides(masked(2.4), 2, 0.5)).toBe(false)
  expect(hides(masked(0.5, false), 3, 0.9)).toBe(true)
  expect(hides(masked(1.67), 1, 0.32)).toBe(true)
  expect(hides(masked(1.67), 1, 0.93)).toBe(true)
})
test('empty projected outlines cannot win over a nearby real edge', () => {
  const edges = [
    { points: [] },
    {
      points: [
        [0, 0, 0],
        [0, 2, 0],
      ],
    },
  ] as const
  expect(nearestSurfaceEdges(edges, new Vector3(1, 1, 0))[0]?.nearest.toArray()).toEqual([0, 1, 0])
  expect(nearestSurfaceEdges([], new Vector3())).toEqual([])
})

test('a triangulated concave rim follows the return, even with a transformed level', () => {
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
  const geometry = new ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false })
  geometry.rotateX(-Math.PI / 2)
  const mesh = new Mesh(geometry)
  const group = new Group()
  group.position.set(6, 1, -4)
  group.rotation.y = 1.2
  group.add(mesh)
  group.updateMatrixWorld()
  sceneRegistry.nodes.set(a.id, mesh)
  const rim = sceneSurfaceRim({ targetIds: [a.id] }, group.matrixWorld.clone().invert())!
  expect(rim.hull).toHaveLength(6)
  expect(rim.hull.some(([x, z]) => Math.abs(x - 2) < 1e-5 && Math.abs(z + 1) < 1e-5)).toBe(true)
  expect(rim.height).toBeCloseTo(1.4)
})

test('a small slat joint stays a real gap, wider voids do not invent a tabletop', () => {
  const group = new Group()
  sceneRegistry.nodes.set(a.id, group)
  const panel = (z: number) => {
    const mesh = new Mesh(new BoxGeometry(3, 0.04, 1))
    mesh.position.z = z
    group.add(mesh)
    return mesh
  }
  panel(0)
  const other = panel(1.009)
  const read = () => sceneSurfaceRim({ targetIds: [a.id] }, new Matrix4())
  expect(read()?.cuts).toHaveLength(2)
  other.position.z = 1.19
  expect(read()).toBeUndefined()
  other.visible = false
  expect(read()?.hull).toHaveLength(4)
  expect(read()?.cuts).toBeUndefined()
})

test('an exposed continuous cap wins over interrupted tabs and smaller lining', () => {
  const group = new Group()
  sceneRegistry.nodes.set(a.id, group)
  for (const [y, z, width, depth] of [
    [0, 0, 0.04, 0.04],
    [1.15, -0.53, 2, 0.9],
    [1.15, 0.53, 2, 0.9],
    [1.22, 0, 1.96, 1.96],
    [1.3, 0, 2, 2],
  ] as const) {
    const mesh = new Mesh(new BoxGeometry(width, 0.04, depth))
    mesh.position.set(0, y, z)
    group.add(mesh)
  }
  const rim = sceneSurfaceRim({ targetIds: [a.id] }, new Matrix4())!
  expect(rim.height).toBeCloseTo(1.28)
  expect(rim.hull).toHaveLength(4)
  expect(rim.cuts).toBeUndefined()
})
