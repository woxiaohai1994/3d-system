import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { launchWalkJump, resolveWalkContact, supportVelocity } from './walkthrough-contact'

test('a simultaneous direction and jump press launches at the requested pace', () => {
  for (const speed of [2, 5]) {
    const velocity = new Vector3()
    launchWalkJump(velocity, new Vector3(0, 0, -1), speed, 4.1)
    expect(velocity.toArray()).toEqual([0, 4.1, -speed])
  }
})

test('jump respects analog deflection and retains forward momentum', () => {
  const velocity = new Vector3()
  const stick = new Vector3(0.3, 0, -0.4)
  launchWalkJump(velocity, stick, 2, 4.1)
  expect(velocity.toArray()).toEqual([0.6, 4.1, -0.8])
  velocity.set(0, 0, -5)
  launchWalkJump(velocity, new Vector3(0, 0, -1), 2, 4.1)
  expect(velocity.z).toBe(-5)
  velocity.set(0, 0, 0)
  launchWalkJump(velocity, new Vector3(), 5, 4.1)
  expect(velocity.toArray()).toEqual([0, 4.1, 0])
})

test('resolving deep overlap cannot create a launch at a short frame interval', () => {
  for (const delta of [1 / 45, 1 / 120, 0.000001]) {
    const position = new Vector3()
    const velocity = new Vector3(-5, 0, 1)
    for (let i = 0; i < 3; i++)
      resolveWalkContact(velocity, position, new Vector3(1, 0, 0), 0.23, 0.1, delta)
    expect(velocity.toArray()).toEqual([0, 0, 1])
    expect(position.x).toBeCloseTo(delta * 6)
  }
})

test('running into a bevel or landing on an edge cannot redirect speed into a launch', () => {
  const bevel = new Vector3(1, 1, 0).normalize()
  const run = new Vector3(-5, 0, 0)
  resolveWalkContact(run, new Vector3(), bevel, 0.1, 0.1, 1 / 60)
  expect(run.y).toBe(0)
  const drop = new Vector3(0, -8, 0)
  resolveWalkContact(drop, new Vector3(), bevel, 0.1, 0.1, 1 / 60)
  expect(Math.hypot(drop.x, drop.z)).toBe(0)
  expect(supportVelocity(0, 1200, 1 / 45)).toBe(2.4)
  expect(supportVelocity(0, -1200, 1 / 45)).toBe(-2.4)
  expect(supportVelocity(-8, -1200, 1 / 45)).toBe(-8)
})
