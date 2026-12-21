import type { CameraControlsImpl } from '@react-three/drei'
import { Euler, type OrthographicCamera, type PerspectiveCamera, Quaternion, Vector3 } from 'three'

export type WalkthroughCamera = PerspectiveCamera | OrthographicCamera

export function viewAspect(camera: WalkthroughCamera) {
  return 'aspect' in camera
    ? camera.aspect
    : (camera.right - camera.left) / (camera.top - camera.bottom)
}

export function cameraView(camera: WalkthroughCamera) {
  return {
    position: camera.position.toArray(),
    rotation: camera.quaternion.toArray(),
    zoom: camera.zoom,
    near: camera.near,
    far: camera.far,
    ...('fov' in camera
      ? { projection: 'perspective' as const, fov: camera.fov }
      : {
          projection: 'orthographic' as const,
          height: (camera.top - camera.bottom) / camera.zoom,
        }),
  }
}

export type WalkthroughView = ReturnType<typeof cameraView>

export function applyCameraView(camera: WalkthroughCamera, view: WalkthroughView) {
  if ('fov' in camera && view.projection === 'perspective') {
    camera.fov = view.fov
    camera.zoom = view.zoom
  } else if ('top' in camera && view.projection === 'orthographic') {
    camera.zoom = (camera.top - camera.bottom) / view.height
  } else return false
  camera.position.fromArray(view.position)
  camera.quaternion.fromArray(view.rotation)
  camera.near = view.near
  camera.far = view.far
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  return true
}

// Keep heading, but frame the selected floor instead of inheriting an orbit shot.
export function frameWalkthrough(
  camera: WalkthroughCamera,
  mode: 'eye' | 'follow' | 'drone',
  floor: number,
  actor?: Vector3,
  target?: Vector3,
) {
  const angles = new Euler().setFromQuaternion(camera.quaternion, 'YXZ')
  const position = camera.position
  if (actor) position.copy(actor)
  else if (target && position.y > floor + 3) position.copy(target)
  else if (position.y > floor + 3 && angles.x < -0.25) {
    const distance = (position.y - floor) / -Math.sin(angles.x)
    position.addScaledVector(camera.getWorldDirection(new Vector3()), distance)
  }
  angles.x = mode === 'drone' ? -0.48 : mode === 'follow' ? -0.24 : -0.07
  angles.z = 0
  camera.quaternion.setFromEuler(angles)
  if (mode === 'drone') {
    position.y = actor ? actor.y + 1.95 : floor + 3.1
    position.x += Math.sin(angles.y) * 3.5
    position.z += Math.cos(angles.y) * 3.5
  } else if (!actor) position.y = floor + 1.7
  camera.updateMatrixWorld(true)
}

// Keep the original quaternion until real input. Converting a near-vertical
// view to yaw and pitch and back on entry loses part of the rotation.
export function walkLook() {
  const angles = new Euler(0, 0, 0, 'YXZ')
  const rotation = new Quaternion()
  return {
    rotation,
    get yaw() {
      return angles.y
    },
    fromCamera(camera: WalkthroughCamera) {
      rotation.copy(camera.quaternion)
      angles.setFromQuaternion(rotation)
    },
    turn(dx: number, dy: number) {
      if (!dx && !dy) return
      angles.y -= dx
      angles.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, angles.x - dy))
      rotation.setFromEuler(angles)
    },
  }
}

// Collision settling must not move a shot while the operator is still framing it.
export function walkEntry(position: Vector3) {
  const start = position.clone()
  let elapsed = 0
  let duration = 0
  return (eye: Vector3, moving: boolean, delta: number) => {
    if (!duration && moving) duration = Math.max(0.35, Math.sqrt(start.distanceTo(eye)) * 0.55)
    if (!duration) return eye.copy(start)
    if (elapsed >= duration) return eye
    elapsed += Math.min(0.05, delta)
    const t = Math.min(1, elapsed / duration)
    return eye.lerp(start, 1 - t * t * (3 - 2 * t))
  }
}

export type WalkthroughPose = Pick<WalkthroughView, 'position' | 'rotation'>

export function isWalkthroughPose(value: unknown): value is WalkthroughPose {
  if (!value || typeof value !== 'object') return false
  const { position, rotation } = value as WalkthroughPose
  return (
    Array.isArray(position) &&
    position.length === 3 &&
    position.every((v) => Number.isFinite(v) && Math.abs(v) < 1e7) &&
    Array.isArray(rotation) &&
    rotation.length === 4 &&
    rotation.every(Number.isFinite) &&
    Math.abs(Math.hypot(...rotation) - 1) < 0.0001
  )
}

// Orbit controls need both ends of the sight line. Leaving the old target in
// place would turn the camera back towards it on the first drag or wheel step.
export function resumeOrbit(
  control: CameraControlsImpl,
  pose: WalkthroughPose,
  distance = control.distance,
) {
  const rotation = new Quaternion().fromArray(pose.rotation)
  const direction = new Vector3(0, 0, -1).applyQuaternion(rotation)
  // Orbit's makeSafe() already offsets the poles by 1e-6. Carry the last
  // heading into that offset so a straight-down shot cannot spin on exit.
  if (Math.hypot(direction.x, direction.z) < 1e-6) {
    const yaw = new Euler().setFromQuaternion(rotation, 'YXZ').y
    direction.x = -Math.sin(yaw) * 1e-6
    direction.z = -Math.cos(yaw) * 1e-6
  }
  const target = new Vector3()
    .fromArray(pose.position)
    .addScaledVector(direction, Math.max(control.minDistance, distance))
  void control.setLookAt(...pose.position, target.x, target.y, target.z, false)
  control.update(0)
}

// Yaw stays defined even when looking straight down, where projecting the
// camera's forward vector onto the floor would give a zero-length vector.
export function levelFlight(
  out: Vector3,
  yaw: number,
  forward: number,
  right: number,
  lift: number,
) {
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  out.set(right * cos - forward * sin, 0, -forward * cos - right * sin).clampLength(0, 1)
  out.y = lift
  return out
}

// Convert a mouse notch or a series of trackpad pixels into a short vertical move.
export function wheelLift() {
  let pending = 0
  return {
    push(delta: number, mode: number, fine: boolean) {
      const pixels = delta * (mode === 1 ? 32 : mode === 2 ? 100 : 1)
      const distance = Math.max(-0.5, Math.min(0.5, -pixels * 0.004))
      pending = Math.max(-1, Math.min(1, pending + distance * (fine ? 0.2 : 1)))
    },
    step(dt: number) {
      const shift =
        Math.abs(pending) < 0.0001 ? pending : pending * (1 - Math.exp(-16 * Math.min(0.05, dt)))
      pending -= shift
      return shift
    },
    clear() {
      pending = 0
    },
  }
}
