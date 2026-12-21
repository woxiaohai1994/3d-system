import type { Vector3 } from 'three'

// A step can lift the player, but a bed or table needs an intentional jump.
export const STEP_HEIGHT = 0.26

export function resolveWalkContact(
  velocity: Vector3,
  position: Vector3,
  normal: Vector3,
  penetration: number,
  damping: number,
  delta: number,
) {
  const incoming = velocity.dot(normal)
  if (incoming < 0) {
    // Keep sliding along walls. A bevel must not redirect a run upward or a fall sideways.
    const planar = Math.hypot(velocity.x, velocity.z)
    const up = Math.max(0, velocity.y)
    velocity.addScaledVector(normal, -incoming)
    velocity.y = Math.min(up, velocity.y)
    const slide = Math.hypot(velocity.x, velocity.z)
    if (slide > planar) {
      velocity.x *= planar / slide
      velocity.z *= planar / slide
    }
  }
  // Penetration is a position error, never a stored impulse. Limit correction per
  // solver pass even for a door that closed around the capsule.
  if (penetration > 0)
    position.addScaledVector(normal, Math.min(penetration, penetration * (1 - damping), 2 * delta))
}

export function supportVelocity(speed: number, acceleration: number, delta: number) {
  // Bound only the support spring. Jumping and free fall bypass this response.
  const next = speed + acceleration * delta
  return Math.max(Math.min(speed, -2.4), Math.min(2.4, next))
}

// Launch in the same frame as a direction press, even before ground acceleration
// has reached walking speed. Releasing the stick in flight preserves momentum.
export function launchWalkJump(velocity: Vector3, direction: Vector3, speed: number, lift: number) {
  const length = direction.length()
  if (length > 0) {
    const forward = velocity.dot(direction) / length
    const scale = Math.max(speed, forward / length)
    velocity.x = direction.x * scale
    velocity.z = direction.z * scale
  }
  velocity.y = lift
}
