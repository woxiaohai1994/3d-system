import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { walkStart } from './build-collider-world'
import {
  applyCameraView,
  cameraView,
  frameWalkthrough,
  isWalkthroughPose,
  levelFlight,
  viewAspect,
  walkEntry,
  walkLook,
  wheelLift,
} from './entry-view'

function room() {
  const mesh = new Mesh(
    mergeGeometries([
      new BoxGeometry(20, 0.1, 20).translate(0, -0.05, 0),
      new BoxGeometry(20, 0.1, 20).translate(0, 2.95, 0),
      new BoxGeometry(10, 3, 0.12).translate(0, 1.5, -1),
    ]),
  )
  return { meshes: [mesh], bounds: null, dispose: () => mesh.geometry.dispose() }
}

describe('walkthrough entry', () => {
  test('the phone receives the displayed perspective lens, including zoom, tilt and roll', () => {
    const pc = new PerspectiveCamera(43, 1.5, 0.07, 2000)
    pc.position.set(2, 7.4, -5)
    pc.rotation.set(-0.8, 1, 0.02, 'YXZ')
    pc.zoom = 1.4
    const phone = new PerspectiveCamera(50, 2)
    const view = JSON.parse(JSON.stringify(cameraView(pc)))
    pc.position.set(0, 1, 0)
    expect(applyCameraView(phone, view)).toBe(true)
    expect(cameraView(phone)).toEqual(view)
    expect(viewAspect(phone)).toBe(2)
  })
  test('orthographic transfer keeps world height across different canvas sizes', () => {
    const pc = new OrthographicCamera(-500, 500, 400, -400, -1000, 1000)
    pc.zoom = 100
    const phone = new OrthographicCamera(-400, 400, 200, -200)
    const view = cameraView(pc)
    expect(applyCameraView(phone, view)).toBe(true)
    expect(phone.zoom).toBe(50)
    expect(viewAspect(phone)).toBe(2)
    expect(applyCameraView(phone, cameraView(new PerspectiveCamera()))).toBe(false)
    expect(phone.zoom).toBe(50)
  })
  test('repeated human and drone handoffs do not flatten even a near-vertical view', () => {
    const camera = new PerspectiveCamera()
    const look = walkLook()
    camera.rotation.set(-Math.PI / 2 + 0.00001, 1.07, -0.08, 'YXZ')
    const original = camera.quaternion.clone()
    for (let i = 0; i < 20; i++) {
      look.fromCamera(camera)
      look.turn(0, 0)
      camera.quaternion.copy(look.rotation)
    }
    expect(camera.quaternion.equals(original)).toBe(true)
    look.turn(0.05, -0.15)
    expect(look.rotation.angleTo(original)).toBeGreaterThan(0.1)
  })
  test('gravity and shoulder recovery never change a stationary shot, then the first step eases in', () => {
    const start = new Vector3(2, 8, 3)
    const place = walkEntry(start)
    const camera = new Vector3()
    for (let i = 0; i < 240; i++) {
      place(camera.set(0, 1.6 + 1 / (1 + i), 1), false, 1 / 30)
      expect(camera.equals(start)).toBe(true)
    }
    place(camera.set(0, 1.6, 1), true, 0.1)
    expect(camera.distanceTo(start)).toBeLessThan(0.05)
    for (let i = 0; i < 90; i++) place(camera.set(0, 1.6, 1), false, 1 / 30)
    expect(camera.toArray()).toEqual([0, 1.6, 1])
  })
  test('use the floor below the lens, without jumping upstairs or falling back to the origin', () => {
    const world = room()
    const camera = new PerspectiveCamera()
    camera.position.set(2, 1.4, 1)
    expect(walkStart(camera, world, 1.15, 0.45, null).y).toBeCloseTo(1.15)
    camera.position.set(2, 4.4, 1)
    expect(walkStart(camera, world, 1.15, 0.45, null).y).toBeCloseTo(4.15)
    camera.position.set(45, 8, 26)
    expect(walkStart(camera, world, 1.15, 0.45, null).toArray()).toEqual([45, 7.55, 26])
    world.dispose()
  })
  test('third person places the actor ahead of the lens but on the near side of a wall', () => {
    const world = room()
    const camera = new PerspectiveCamera()
    camera.position.set(1, 1.5, 0)
    const start = walkStart(camera, world, 1.15, 0.45, new Vector3(0, 0, 3))
    expect(start.z).toBeLessThan(-0.3)
    expect(start.z).toBeGreaterThan(-0.7)
    expect(camera.position.toArray()).toEqual([1, 1.5, 0])
    world.dispose()
  })
})

describe('walkthrough handoff and drone input', () => {
  test('accept finite positions with a unit quaternion from the paired phone', () => {
    const pose = cameraView(new PerspectiveCamera())
    expect(isWalkthroughPose(pose)).toBe(true)
    expect(isWalkthroughPose({ ...pose, position: [1, NaN, 0] })).toBe(false)
    expect(isWalkthroughPose({ ...pose, rotation: [0, 0, 0, 0] })).toBe(false)
    expect(isWalkthroughPose(null)).toBe(false)
  })
  test('the left stick travels horizontally for every pitch, even directly overhead', () => {
    const cam = new PerspectiveCamera()
    const look = walkLook()
    const v = new Vector3()
    for (const pitch of [0, 0.75, -1.3, Math.PI / 2, -Math.PI / 2]) {
      cam.rotation.set(pitch, Math.PI / 2, 0, 'YXZ')
      look.fromCamera(cam)
      levelFlight(v, look.yaw, 1, 0, 0)
      expect(v.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6)
      levelFlight(v, look.yaw, -0.35, 0.25, 1)
      expect(v.distanceTo(new Vector3(0.35, 1, -0.25))).toBeLessThan(1e-6)
      levelFlight(v, look.yaw, -1, -1, -1)
      expect(Math.hypot(v.x, v.z)).toBeCloseTo(1)
      expect(v.y).toBe(-1)
    }
  })
  test('wheel travel is damped and bounded across devices and frame rates', () => {
    for (const hz of [30, 60, 120]) {
      const wheel = wheelLift()
      const settle = () =>
        Array.from({ length: hz }, () => wheel.step(1 / hz)).reduce((a, b) => a + b, 0)
      wheel.push(-100, 0, false)
      const first = wheel.step(1 / hz)
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThan(0.4)
      expect(first + settle()).toBeCloseTo(0.4, 5)
      wheel.push(3, 1, true)
      expect(settle()).toBeCloseTo(-0.0768, 5)
      for (let i = 0; i < 100; i++) wheel.push(-5000, 0, false)
      expect(settle()).toBeCloseTo(1, 5)
      wheel.push(1, 2, false)
      wheel.clear()
      expect(settle()).toBe(0)
    }
  })
})

describe('walkthrough framing before movement', () => {
  for (const mode of ['eye', 'follow', 'drone'] as const) {
    test(mode, () => {
      const camera = new PerspectiveCamera()
      camera.position.set(0, 52, 20)
      camera.lookAt(0, 2, 0)
      frameWalkthrough(camera, mode, 2)
      expect(camera.position.y).toBeCloseTo(mode === 'drone' ? 5.1 : 3.7)
      expect(camera.position.z).toBeCloseTo(mode === 'drone' ? 3.5 : 0)
      expect(camera.rotation.x).toBeCloseTo(
        mode === 'drone' ? -0.48 : mode === 'follow' ? -0.24 : -0.07,
      )
    })
  }
  test('high horizontal orbit uses its pivot on the selected level', () => {
    const camera = new PerspectiveCamera()
    camera.position.set(10, 90, 210)
    frameWalkthrough(camera, 'eye', 3, undefined, new Vector3(10, 90, 8))
    expect(camera.position.toArray()).toEqual([10, 4.7, 8])
  })
  test('returning from flight keeps the walker in place', () => {
    const camera = new PerspectiveCamera()
    const actor = new Vector3(7, 1, 9)
    frameWalkthrough(camera, 'drone', 0, actor)
    camera.position.set(12, 100, 5)
    frameWalkthrough(camera, 'follow', 0, actor)
    expect(camera.position.toArray()).toEqual([7, 1, 9])
  })
})
