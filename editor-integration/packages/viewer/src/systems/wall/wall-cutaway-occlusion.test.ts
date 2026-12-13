import { expect, test } from 'bun:test'
import { SlabNode, WallNode } from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { hideFromScene } from '../../lib/scene-visibility'
import { type CutawayWall, WallCutawayOcclusion } from './wall-cutaway-occlusion'

const focus = new Vector3(0, 1.2, 0)
function wall(
  id: string,
  start: [number, number],
  end: [number, number],
  parent = 'level_test',
): CutawayWall {
  const node = WallNode.parse({ id, parentId: parent, start, end })
  const length = Math.hypot(end[0] - start[0], end[1] - start[1])
  const mesh = new Mesh(new BoxGeometry(length, 2.8, 0.2).translate(length / 2, 1.4, 0))
  mesh.position.set(start[0], 0, start[1])
  mesh.rotation.y = -Math.atan2(end[1] - start[1], end[0] - start[0])
  mesh.updateWorldMatrix(true, false)
  return {
    node,
    mesh,
    matrix: mesh.matrixWorld.clone(),
    normal: new Vector3().setFromMatrixColumn(mesh.matrixWorld, 2).normalize(),
  }
}
function room() {
  return [
    wall('wall_front', [-5, 3], [5, 3]),
    wall('wall_right', [5, 3], [5, -3]),
    wall('wall_back', [5, -3], [-5, -3]),
    wall('wall_left', [-5, -3], [-5, 3]),
  ]
}
function camera(x: number, y = 1.4, z = 13) {
  const camera = new PerspectiveCamera(60, 1.4, 0.1, 100)
  camera.position.set(x, y, z)
  camera.lookAt(focus)
  camera.updateWorldMatrix(true, false)
  return camera
}
const ids = (hidden: Set<string>) => [...hidden].sort()

test('straight-on and shallow oblique views hide one wall; corner views hide two', () => {
  const solver = new WallCutawayOcclusion()
  const walls = room()
  expect(ids(solver.resolve(camera(0), walls, focus))).toEqual(['wall_front'])
  expect(ids(solver.resolve(camera(5.3), walls, focus))).toEqual(['wall_front'])
  expect(ids(solver.resolve(camera(13, 1.4, 13), walls, focus))).toEqual([
    'wall_front',
    'wall_right',
  ])
  expect(ids(solver.resolve(camera(0, 1.4, -13), walls, focus))).toEqual(['wall_back'])
})

test('inside and overhead cameras preserve exterior walls and partitions do not vanish unconditionally', () => {
  const walls = room()
  walls.push(wall('wall_partition', [-4, -2], [-4, 2]))
  walls[4]!.node.frontSide = 'interior'
  walls[4]!.node.backSide = 'interior'
  const solver = new WallCutawayOcclusion()
  expect(ids(solver.resolve(camera(0, 1.4, 1), walls, focus))).toEqual([])
  expect(ids(solver.resolve(camera(0, 30, 0.01), walls, focus))).toEqual([])
  expect(ids(solver.resolve(camera(0), walls, focus))).toEqual(['wall_front'])
})

test('collinear connected facade segments hide together, with distant parallel walls preserved', () => {
  const walls = room().slice(1)
  walls.push(wall('wall_front_a', [-5, 3], [-4.5, 3]), wall('wall_front_b', [-4.5, 3], [5, 3]))
  walls.push(wall('wall_remote', [-5, -8], [5, -8]))
  expect(ids(new WallCutawayOcclusion().resolve(camera(0), walls, focus))).toEqual([
    'wall_front_a',
    'wall_front_b',
  ])
})

test('translated and rotated levels use world positions; hidden levels do not interfere', () => {
  const walls = room()
  const parent = new Group()
  parent.position.set(20, 4, 10)
  parent.rotation.y = Math.PI / 3
  parent.add(...walls.map(({ mesh }) => mesh))
  parent.updateWorldMatrix(true, true)
  for (const wall of walls) {
    wall.matrix.copy(wall.mesh.matrixWorld)
    wall.normal.setFromMatrixColumn(wall.matrix, 2).normalize()
  }
  const target = focus.clone().applyMatrix4(parent.matrixWorld)
  const view = camera(0)
  view.position.applyMatrix4(parent.matrixWorld)
  view.lookAt(target)
  view.updateWorldMatrix(true, false)
  const solver = new WallCutawayOcclusion()
  expect(ids(solver.resolve(view, walls, target))).toEqual(['wall_front'])
  parent.visible = false
  expect(ids(solver.resolve(view, walls, target))).toEqual([])
})

test('orthographic views use parallel rays and preserve far walls', () => {
  const view = new OrthographicCamera(-7, 7, 5, -5, 0.1, 100)
  view.position.set(0, 1.4, 13)
  view.lookAt(focus)
  view.updateWorldMatrix(true, false)
  expect(ids(new WallCutawayOcclusion().resolve(view, room(), focus))).toEqual(['wall_front'])
})

test('occlusion hysteresis avoids oscillating at a side-wall threshold', () => {
  const walls = room()
  const initial = new WallCutawayOcclusion()
  let transition = 0
  for (let x = 5; x <= 13; x += 0.05) {
    if (initial.resolve(camera(x), walls, focus).has('wall_right')) {
      transition = x
      break
    }
  }
  expect(transition).toBeGreaterThan(5)
  const solver = new WallCutawayOcclusion()
  expect(solver.resolve(camera(transition + 0.1), walls, focus).has('wall_right')).toBe(true)
  expect(solver.resolve(camera(transition - 0.15), walls, focus).has('wall_right')).toBe(true)
  expect(solver.resolve(camera(5), walls, focus).has('wall_right')).toBe(false)
})

test('an L-shaped room hides the facade before its interior samples', () => {
  const points: [number, number][] = [
    [-5, 3],
    [0, 3],
    [0, 0],
    [5, 0],
    [5, -3],
    [-5, -3],
  ]
  const walls = points.map((point, i) =>
    wall(`wall_l${i}`, point, points[(i + 1) % points.length]!),
  )
  const target = new Vector3(-2, 1.2, 0)
  const view = camera(-2)
  view.lookAt(target)
  view.updateWorldMatrix(true, false)
  const hidden = new WallCutawayOcclusion().resolve(view, walls, target)
  expect(hidden.has('wall_l0')).toBe(true)
  expect(hidden.has('wall_l4')).toBe(false)
})

test('focusing across two rooms preserves their shared wall from either side', () => {
  const twoRooms = room()
  twoRooms.push(wall('wall_partition', [-5, 0], [5, 0]))
  const solver = new WallCutawayOcclusion()
  for (const side of [1, -1]) {
    const target = new Vector3(0, 1.2, -1.5 * side)
    for (const view of [camera(0), new OrthographicCamera(-7, 7, 5, -5, 0.1, 100)]) {
      view.position.set(0, 2.8, 13 * side)
      view.lookAt(target)
      view.updateWorldMatrix(true, false)
      expect(ids(solver.resolve(view, twoRooms, target))).toEqual([
        side === 1 ? 'wall_front' : 'wall_back',
      ])
    }
  }
})

test('closing an adjoining room protects the former facade even beside a collinear exterior segment', () => {
  const walls = room().slice(1)
  walls.push(wall('wall_shared', [-5, 3], [0, 3]), wall('wall_facade', [0, 3], [5, 3]))
  const solver = new WallCutawayOcclusion()
  const view = camera(0)
  expect(ids(solver.resolve(view, walls, focus))).toEqual(['wall_facade', 'wall_shared'])
  walls.push(
    wall('wall_extension_left', [-5, 3], [-5, 6]),
    wall('wall_extension_front', [-5, 6], [0, 6]),
    wall('wall_extension_right', [0, 6], [0, 3]),
  )
  expect(ids(solver.resolve(view, walls, focus))).toEqual(['wall_extension_front', 'wall_facade'])
})

test('a freestanding interior divider across the line of sight stays visible', () => {
  const walls = [...room(), wall('wall_divider', [-4.5, 1.5], [4.5, 1.5])]
  expect(ids(new WallCutawayOcclusion().resolve(camera(0), walls, focus))).toEqual(['wall_front'])
})

test('a visible adjoining room gets its own cutaway when the orbit target is in its neighbour', () => {
  const walls = [
    ...room(),
    wall('wall_bath_front', [5, 1], [9, 1]),
    wall('wall_bath_side', [9, 1], [9, -3]),
    wall('wall_bath_back', [9, -3], [5, -3]),
  ]
  const solver = new WallCutawayOcclusion()
  for (const view of [camera(0), new OrthographicCamera(-12, 12, 6, -6, 0.1, 100)]) {
    view.position.set(2, 5, 16)
    view.lookAt(focus)
    view.updateWorldMatrix(true, false)
    expect(ids(solver.resolve(view, walls, focus))).toEqual(['wall_bath_front', 'wall_front'])

    view.position.set(2, 5, -16)
    view.lookAt(focus)
    view.updateWorldMatrix(true, false)
    expect(ids(solver.resolve(view, walls, focus))).toEqual(['wall_back', 'wall_bath_back'])
  }

  const closeup = new OrthographicCamera(-2, 2, 3, -3, 0.1, 100)
  closeup.position.set(0, 3, 13)
  closeup.lookAt(focus)
  closeup.updateWorldMatrix(true, false)
  expect(ids(solver.resolve(closeup, walls, focus))).toEqual(['wall_front'])
})

test('an open wall arrangement has no interior region to cut away', () => {
  expect(
    ids(new WallCutawayOcclusion().resolve(camera(0), [wall('wall_open', [-5, 3], [5, 3])], focus)),
  ).toEqual([])
})

test('an open terrace cuts its perimeter wall from outside and keeps the posts and adjacent slab seam', () => {
  const solver = new WallCutawayOcclusion()
  const walls = [
    wall('wall_terrace', [-3.6, 0], [3.6, 0]),
    wall('wall_post', [-3.2, 0.24], [-3.2, 0.48]),
    wall('wall_seam', [0, 0], [0, 5]),
  ]
  walls[0]!.node.thickness = 0.24
  const floor = (left: number, right: number) =>
    SlabNode.parse({
      parentId: 'level_test',
      polygon: [
        [left, -0.12],
        [right, -0.12],
        [right, 5.12],
        [left, 5.12],
      ],
    })
  const floors = [floor(-3.6, 0), floor(0, 3.6)]
  const target = new Vector3(1, 1, 2.5)
  for (const z of [-12, 14]) {
    const view = camera(4, 3, z)
    view.lookAt(target)
    view.updateWorldMatrix(true, false)
    expect(ids(solver.resolve(view, walls, target, floors))).toEqual(z < 0 ? ['wall_terrace'] : [])
    expect(solver.hiddenSpans.size).toBe(0)
    expect(ids(solver.resolve(view, walls, target))).toEqual([])
  }
})

test('independently drawn adjacent rooms protect just the contacting length of both walls', () => {
  for (const separation of [0, 0.2, 0.6]) {
    const near = 3 + separation
    const walls = [
      ...room(),
      wall('wall_annex_inner', [-5, near], [0, near]),
      wall('wall_annex_right', [0, near], [0, 6]),
      wall('wall_annex_front', [0, 6], [-5, 6]),
      wall('wall_annex_left', [-5, 6], [-5, near]),
    ]
    for (const { node } of walls) node.thickness = 0.2
    const solver = new WallCutawayOcclusion()
    const hidden = solver.resolve(camera(0), walls, focus)
    expect(hidden.has('wall_annex_front')).toBe(true)
    if (separation <= 0.2) {
      expect(hidden.has('wall_front')).toBe(false)
      expect(hidden.has('wall_annex_inner')).toBe(false)
      expect(solver.hiddenSpans.get('wall_front')).toEqual([[5, Infinity]])
    } else {
      expect(hidden.has('wall_front')).toBe(true)
      expect(solver.hiddenSpans.has('wall_front')).toBe(false)
    }
  }
})

test('two complete side-by-side rooms keep both copies of their dividing wall while orbiting', () => {
  for (const gap of [0, 0.2]) {
    const seam = 5 + gap
    const walls = [
      ...room(),
      wall('wall_second_front', [seam, 3], [seam + 5, 3]),
      wall('wall_second_right', [seam + 5, 3], [seam + 5, -3]),
      wall('wall_second_back', [seam + 5, -3], [seam, -3]),
      wall('wall_second_left', [seam, -3], [seam, 3]),
    ]
    for (const { node } of walls) node.thickness = 0.2
    const solver = new WallCutawayOcclusion()
    for (const [x, z, expected] of [
      [2, 16, 'wall_front'],
      [2, -16, 'wall_back'],
      [-14, 0, 'wall_left'],
      [18, 0, 'wall_second_right'],
    ] as const) {
      const view = camera(x, 2.8, z)
      const hidden = solver.resolve(view, walls, focus)
      expect(hidden.has(expected)).toBe(true)
      for (const id of ['wall_right', 'wall_second_left']) {
        expect(hidden.has(id)).toBe(false)
        expect(solver.hiddenSpans.has(id)).toBe(false)
      }
    }
  }
})

test('a closed room wholly inside a larger enclosure keeps its partition walls', () => {
  const walls = [
    ...room(),
    wall('wall_inner_front', [-2, 1], [2, 1]),
    wall('wall_inner_right', [2, 1], [2, -1]),
    wall('wall_inner_back', [2, -1], [-2, -1]),
    wall('wall_inner_left', [-2, -1], [-2, 1]),
  ]
  const solver = new WallCutawayOcclusion()
  expect(ids(solver.resolve(camera(0, 1.4, 2.5), walls, focus))).toEqual([])
  expect(ids(solver.resolve(camera(0), walls, focus))).toEqual(['wall_front'])
})

test('a wall clipped away by the camera near plane cannot block a visible room', () => {
  const walls = room()
  for (const view of [camera(0), new OrthographicCamera(-7, 7, 5, -5, 0.1, 100)]) {
    view.position.set(0, 1.2, 13)
    view.lookAt(focus)
    view.updateWorldMatrix(true, false)
    const solver = new WallCutawayOcclusion()
    expect(ids(solver.resolve(view, walls, focus))).toEqual(['wall_front'])
    view.near = 11
    view.updateProjectionMatrix()
    expect(ids(solver.resolve(view, walls, focus))).toEqual([])
  }
})

test('batched wall sources still block rays, while isolated and shadow-only levels do not', () => {
  const walls = room()
  const solver = new WallCutawayOcclusion()
  for (const { mesh } of walls) hideFromScene(mesh, 'wall-batched')
  expect(ids(solver.resolve(camera(0), walls, focus))).toEqual(['wall_front'])
  for (const { mesh } of walls) hideFromScene(mesh, 'shadow-only')
  expect(ids(solver.resolve(camera(0), walls, focus))).toEqual([])
  const isolated = room()
  for (const { mesh } of isolated) hideFromScene(mesh, 'isolated')
  expect(ids(solver.resolve(camera(0), isolated, focus))).toEqual([])
})
