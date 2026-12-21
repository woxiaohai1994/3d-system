import { expect, test } from 'bun:test'
import { sceneRegistry } from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import { bends, faceEdges, snapContour } from './contour'
import { modelParts, namedPart, partAt, partCorners } from './model-parts'
import type { Vec3 } from './schema'

test('named parts keep group transforms and stop at a complete assembly', () => {
  const house = new Group(),
    frame = new Group()
  frame.name = 'Window_02'
  const pane = new Mesh(new BoxGeometry(1, 2, 0.12))
  pane.name = 'Window_Glass'
  frame.add(pane)
  house.rotation.y = Math.PI / 3
  house.position.set(3, 4, 5)
  house.scale.set(1.5, 1, 1)
  house.add(frame)
  const parts = modelParts(house)
  expect(parts).toHaveLength(1)
  expect(partAt(parts, pane)).toBe(parts[0])
  const front = partCorners(parts[0]!, false, 0.01),
    back = partCorners(parts[0]!, true, 0.01)
  expect(front.world[0]!.distanceTo(front.world[1]!)).toBeCloseTo(2)
  expect(front.world[1]!.distanceTo(front.world[2]!)).toBeCloseTo(1.5)
  expect(front.world[1]!.distanceTo(back.world[1]!)).toBeCloseTo(0.14)
  expect(front.normal.dot(back.normal)).toBeCloseTo(-1)
  expect(partCorners(parts[0]!, false, 0.01, true).world).toHaveLength(2)
  for (const [label, kind] of [
    ['Door_Entry', 'door'],
    ['围栏01', 'rail'],
    ['RainGutter', 'eave'],
    ['门把手', undefined],
    ['窗帘杆', undefined],
    ['WindowShutter', undefined],
    ['House', undefined],
  ] as const)
    expect(namedPart(label)).toBe(kind)
})
test('fused mesh exposes face boundaries without triangulation, far walls or invented named parts', () => {
  const house = new Group(),
    mesh = new Mesh(new BoxGeometry(2, 2, 1))
  house.add(mesh)
  expect(modelParts(house)).toHaveLength(0)
  const hit = {
    targetId: 'unit-test',
    object: mesh,
    point: [0, 0.96, 0.5] as Vec3,
    localPoint: [0, 0.96, 0.5] as Vec3,
    normal: [0, 0, 1] as Vec3,
    distance: 5,
  }
  const line = faceEdges(hit)
  expect(line).toHaveLength(5)
  expect(line.every((p) => p[2] === 0.5)).toBe(true)
  expect(line[0]).toEqual(line.at(-1)!)
  const camera = new PerspectiveCamera(45, 1, 0.01, 100)
  camera.position.z = 5
  camera.updateMatrixWorld()
  const pick = (x: number, y: number) => {
    const ray = new Raycaster(),
      pt = new Vector3(x, y, 0.5).project(camera)
    const cursor = new Vector2(pt.x, pt.y)
    ray.setFromCamera(cursor, camera)
    return snapContour({ line, hit }, camera, ray.ray, cursor, { width: 900, height: 900 }, true)
  }
  sceneRegistry.nodes.set(hit.targetId, house)
  try {
    expect(pick(0.01, 0.965)?.point[1]).toBeCloseTo(1)
    expect(pick(0, 0)).toBeNull()
    expect(pick(1.02, 0.2)?.point[0]).toBeCloseTo(1)
  } finally {
    sceneRegistry.nodes.delete(hit.targetId)
  }
})
test('a locked cable follows both directions around corners including the frame seam', () => {
  const loop: Vec3[] = [
    [0, 0, 0],
    [0, 1, 0],
    [2, 1, 0],
    [2, 0, 0],
    [0, 0, 0],
  ]
  const a = new Vector3(0, 0.3, 0),
    b = new Vector3(0.4, 0, 0)
  expect(bends(loop, a, b)).toEqual([new Vector3()])
  expect(bends(loop, b, a)).toEqual([new Vector3()])
  expect(bends(loop, a, new Vector3(0.8, 1, 0))).toEqual([new Vector3(0, 1, 0)])
  expect(bends(loop, a, new Vector3(0, 0.6, 0))).toEqual([])
  expect(bends(loop.slice(0, -1), a, new Vector3(2, 0.2, 0))).toEqual([
    new Vector3(0, 1, 0),
    new Vector3(2, 1, 0),
  ])
})
