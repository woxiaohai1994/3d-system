import { describe, expect, test } from 'bun:test'
import { BoxGeometry, Mesh, Quaternion, Vector3 } from 'three'
import { computeBoundsTree } from 'three-mesh-bvh'
import { followCameraArm } from './follow-camera'

function obstacle(width: number, depth: number, x: number, z: number) {
  const geometry = new BoxGeometry(width, 3, depth)
  computeBoundsTree.call(geometry)
  const mesh = new Mesh(geometry)
  mesh.position.set(x, 1.5, z)
  mesh.updateMatrixWorld()
  return mesh
}
const eye = new Vector3(0, 1.6, 0)
const facing = new Quaternion()
describe('follow camera clearance', () => {
  test('running parallel to a wall recenters the lens without zooming', () => {
    for (const portrait of [true, false]) {
      const arm = followCameraArm()
      const free = arm(eye, facing, [], 1, portrait, 1 / 60).clone()
      const wall = obstacle(0.15, 15, 0.325, 0)
      const tight = arm(eye, facing, [wall], 1, portrait, 1 / 60)
      expect(tight.x).toBeCloseTo(0.15, 2)
      expect(tight.z).toBeCloseTo(free.z)
      expect(tight.y).toBeCloseTo(0.24)
    }
  })
  test('thin obstacles stop the whole camera and the return is damped', () => {
    const arm = followCameraArm()
    const wall = obstacle(6, 0.01, 0, 1.3)
    arm(eye, facing, [], 1, false, 1 / 60)
    const short = arm(eye, facing, [wall], 1, false, 1 / 60).z
    expect(short).toBeGreaterThan(1.1)
    expect(short).toBeLessThan(1.2)
    const next = arm(eye, facing, [], 1, false, 1 / 60).z
    expect(next).toBeGreaterThan(short)
    expect(next).toBeLessThan(1.6)
  })
  test('rotated view, close corner and disabled door colliders', () => {
    const arm = followCameraArm()
    const wall = obstacle(0.08, 4, 0.32, 0)
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    expect(arm(eye, turn, [wall], 0.69, true, 0.016).x).toBeLessThan(0.19)
    wall.visible = false
    expect(followCameraArm()(eye, turn, [wall], 0.69, true, 0.016).x).toBeCloseTo(4.25 * 0.69)
  })
})
