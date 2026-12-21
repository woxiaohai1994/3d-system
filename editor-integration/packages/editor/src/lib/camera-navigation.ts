import { sceneRegistry } from '@pascal-app/core'
import { CameraControlsImpl } from '@react-three/drei'
import {
  MathUtils,
  type PerspectiveCamera,
  Quaternion,
  Ray,
  Raycaster,
  Spherical,
  Vector2,
  Vector3,
} from 'three'
import type { RoomNavigation } from './room-navigation'
import { querySceneSurface } from './scene-surface-query'

export type CameraNavigationMode = {
  orthographic?: boolean
  preview?: boolean
  pan?: boolean
  interacting?: boolean
  fly?: boolean
}
export type KeyboardPanState = {
  forward: boolean
  backward: boolean
  left: boolean
  right: boolean
  up?: boolean
  down?: boolean
  fast?: boolean
}

export const cameraNavigationSettings = {
  restThreshold: 0.01,
  dollyToCursor: true,
  azimuthRotateSpeed: 1,
  polarRotateSpeed: 1,
  truckSpeed: 2,
  draggingSmoothTime: 0,
}

export function cameraNavigationLimits() {
  return {
    minDistance: 0.05,
    maxDistance: 10000,
    minPolarAngle: 0,
    maxPolarAngle: Math.PI - 0.001,
  }
}

const zoomSmoothTime = 0.085
const maxZoomStep = Math.log(1.2)

function zoomScale(delta: number, speed: number) {
  return Math.exp(Math.max(-maxZoomStep, Math.min(maxZoomStep, -delta * speed * Math.log(0.95))))
}

/** A locked center constrains the existing engine; gestures and damping stay shared. */
export class EditorCameraControls extends CameraControlsImpl {
  private orbitCenter: Vector3 | null = null
  // Read on press so excluding a batch member never reframes the view.
  panTargets?: () => readonly string[]
  private rotationPivot: Vector3 | null = null
  private pointerOrbitPivot: Vector3 | null = null
  private lastPointerOrbitPivot: Vector3 | null = null
  private zoomSurface: Vector3 | null = null
  private lastZoomInput = Number.NEGATIVE_INFINITY
  private lastZoomDirection = 0
  private lastZoomCursor = new Vector2()
  fly = false
  rooms?: RoomNavigation
  private lastRoomPick = Number.NEGATIVE_INFINITY

  // The engine normally consumes at most one pointer move between renders.
  // A short second drag can begin and end before that render. Preserve the
  // deltas of direct mouse gestures without advancing the render clock.
  acceptMouseMove() {
    if (this.draggingSmoothTime === 0) this._dragNeedsUpdate = true
  }

  finishPointerInput() {
    // Flush the last direct drag, but never snap wheel/pinch damping or a
    // programmatic transition to its unseen destination on release.
    if (this._needsUpdate && this.draggingSmoothTime === 0) {
      if (this._isUserControllingRotate) {
        this._spherical.theta = this._sphericalEnd.theta
        this._spherical.phi = this._sphericalEnd.phi
      }
      if (this._isUserControllingTruck) this._target.copy(this._targetEnd)
      if (this._isUserControllingOffset) this._focalOffset.copy(this._focalOffsetEnd)
    }
    this.lastZoomInput = Number.NEGATIVE_INFINITY
    this.endPointerOrbit()
    this.freezeAtCurrentPose()
    this.cancel()
    // A following press raycasts before the next canvas render.
    this.update(0)
    this.camera.updateMatrixWorld()
  }

  private freezeAtCurrentPose() {
    this._sphericalEnd.copy(this._spherical)
    this._targetEnd.copy(this._target)
    this._focalOffsetEnd.copy(this._focalOffset)
    this._zoomEnd = this._zoom
    this._thetaVelocity.value = this._phiVelocity.value = this._radiusVelocity.value = 0
    this._zoomVelocity.value = 0
    this._targetVelocity.set(0, 0, 0)
    this._focalOffsetVelocity.set(0, 0, 0)
    this._changedDolly = this._changedZoom = 0
    this._needsUpdate = true
  }

  beginPointerOrbit(hit: Vector3 | null) {
    if (this.fly || this.orbitCenter) return null
    this.freezeAtCurrentPose()

    let pivot = hit
    if (!pivot && this.lastPointerOrbitPivot) {
      const previous = this.lastPointerOrbitPivot
      const screen = previous.clone().project(this.camera)
      const depth = previous
        .clone()
        .sub(this.camera.position)
        .dot(this.camera.getWorldDirection(new Vector3()))
      if (
        depth > 0 &&
        Math.abs(screen.x) <= 1 &&
        Math.abs(screen.y) <= 1 &&
        Math.abs(screen.z) <= 1
      ) {
        pivot = previous
      }
    }
    if (hit) this.lastPointerOrbitPivot = hit
    this.pointerOrbitPivot = pivot
    return pivot
  }

  endPointerOrbit() {
    this.pointerOrbitPivot = null
  }

  constructor(...args: ConstructorParameters<typeof CameraControlsImpl>) {
    super(...args)
    const engineRotate = this._rotateInternal
    this._rotateInternal = (deltaX, deltaY) => {
      const direction = this.fly && !this.rotationPivot ? -1 : 1
      engineRotate(deltaX * direction, deltaY * direction)
    }
    const engineDolly = this._dollyInternal
    this._dollyInternal = (delta, x, y) => this.dollyInput(delta, x, y, engineDolly)
  }

  private dollyInput(
    delta: number,
    x: number,
    y: number,
    engineDolly: (delta: number, x: number, y: number) => void,
  ) {
    if (!Number.isFinite(delta) || !delta || !this.dollySpeed) return
    const scale = zoomScale(delta, this.dollySpeed)
    const now = performance.now()
    const direction = Math.sign(scale - 1)
    const rooms = this.orbitCenter || this.fly ? undefined : this.rooms
    if (rooms?.active) {
      rooms.input(this, direction, 0, now)
      return
    }
    const reversed = direction !== this.lastZoomDirection
    if (reversed && this.lastZoomDirection !== 0) this.freezeAtCurrentPose()
    let radius = this._sphericalEnd.radius
    if (radius <= 0) return
    // Keep the same surface for a burst, but refresh near openings and on indoor retreat.
    const pick =
      reversed ||
      (rooms && now - this.lastRoomPick > 160) ||
      now - this.lastZoomInput > 180 ||
      Math.abs(this.lastZoomCursor.x - x) > 0.045 ||
      Math.abs(this.lastZoomCursor.y - y) > 0.045
    this.lastZoomDirection = direction
    this.lastZoomInput = now
    if (pick) {
      this.lastRoomPick = now
      this.zoomSurface = null
      this.lastZoomCursor.set(x, y)
      if (scale < 1) {
        this.camera.updateMatrixWorld()
        const raycaster = new Raycaster()
        raycaster.setFromCamera(this.lastZoomCursor, this.camera)
        const hit = querySceneSurface(raycaster.ray, {
          targetIds: this.panTargets?.(),
          excludeIds: [...sceneRegistry.nodes]
            .filter(([, object]) => object.userData.cameraHelper)
            .map(([id]) => id),
          far: this.camera.far,
        })
        if (hit) this.zoomSurface = new Vector3(...hit.point)
        rooms?.pick(raycaster.ray, hit, false)
      } else if (rooms) {
        const raycaster = new Raycaster()
        this.camera.updateMatrixWorld()
        raycaster.setFromCamera(this.lastZoomCursor, this.camera)
        raycaster.ray.direction.negate()
        rooms.pick(raycaster.ray, null, true)
      }
    }
    const limit = rooms?.input(this, direction, Math.abs(Math.log(scale)), now) ?? Infinity
    if (rooms?.active) {
      this.freezeAtCurrentPose()
      this.lastZoomInput = Number.NEGATIVE_INFINITY
      return
    }
    let distance = radius
    if (scale < 1 && this.zoomSurface) {
      const position = this.getPosition(new Vector3(), false)
      const forward = this.camera.getWorldDirection(new Vector3())
      const depth = this.zoomSurface.clone().sub(position).dot(forward)
      // The previous room's orbit target can be closer than the next object.
      // Advance the pivot and radius together, keeping both eye poses unchanged.
      if (rooms && !rooms.bypass && pick && radius < 2.1 && depth > this._spherical.radius + 0.3) {
        const offset = Math.min(depth - this._spherical.radius, 2.4 - radius)
        this._target.addScaledVector(forward, offset)
        this._targetEnd.addScaledVector(forward, offset)
        this._lastDistance += offset
        this._spherical.radius += offset
        this._sphericalEnd.radius += offset
        radius += offset
        distance = radius
      }
      const remaining = depth - (this._spherical.radius - radius)
      distance = Math.min(distance, Math.max(0, remaining))
      if (rooms?.state === 'detail') {
        distance = Math.min(distance * 0.7, Math.max(0, remaining - this.camera.near - 0.015))
      }
    }
    if (rooms?.indoor && !rooms.bypass) distance = Math.min(distance, 2.4)
    const budget = Math.max(0, limit - Math.abs(radius - this._spherical.radius))
    const travel = Math.min(distance * Math.abs(scale - 1), budget)
    if (!travel) return
    const next = radius + direction * travel
    const adjustedDelta = Math.log(next / radius) / (-Math.log(0.95) * this.dollySpeed)
    engineDolly(adjustedDelta, x, y)
  }

  protected override _zoomInternal = (delta: number, x: number, y: number) => {
    if (!Number.isFinite(delta)) return
    // macOS sends a pinch as Ctrl+wheel, which the engine routes to optical zoom.
    if (this.rooms && !this.rooms.bypass && !this.fly && !this.orbitCenter) {
      this._dollyInternal(delta, x, y)
      return
    }
    // Accumulate against the destination; the displayed zoom still trails it while damping.
    const previous = this._zoomEnd
    this._zoomEnd = Math.max(
      this.minZoom,
      Math.min(this.maxZoom, previous / zoomScale(delta, this.dollySpeed)),
    )
    this._needsUpdate = true
    if (this.dollyToCursor) {
      this._changedZoom += this._zoomEnd - previous
      this._dollyControlCoord.set(x, y)
    }
  }

  override rotateTo(azimuth: number, polar: number, enableTransition = false) {
    const pointerPivot = this.fly ? null : this.pointerOrbitPivot
    if (this.orbitCenter || !(this.fly || pointerPivot)) {
      return super.rotateTo(azimuth, polar, enableTransition)
    }
    const position = this.getPosition(new Vector3(), false)
    const pivot = pointerPivot ?? this.rotationPivot
    if (pivot) {
      const theta = pointerPivot
        ? MathUtils.clamp(azimuth, this.minAzimuthAngle, this.maxAzimuthAngle)
        : azimuth
      const phi = pointerPivot
        ? MathUtils.clamp(
            polar,
            Math.max(1e-6, this.minPolarAngle),
            Math.min(Math.PI - 1e-6, this.maxPolarAngle),
          )
        : MathUtils.clamp(polar, 0.001, Math.PI - 0.001)
      // Rotate the eye and its look target together to keep an off-center pivot in place on screen.
      const rotation = this._yAxisUpSpaceInverse
        .clone()
        .multiply(
          new Quaternion().setFromAxisAngle(
            new Vector3(Math.cos(theta), 0, -Math.sin(theta)),
            phi - this._sphericalEnd.phi,
          ),
        )
        .multiply(
          new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), theta - this._sphericalEnd.theta),
        )
        .multiply(this._yAxisUpSpace)
      const target = this.getTarget(new Vector3(), false)
        .sub(pivot)
        .applyQuaternion(rotation)
        .add(pivot)
      position.sub(pivot).applyQuaternion(rotation).add(pivot)
      return this.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false)
    }
    const offset = new Vector3()
      .setFromSpherical(
        new Spherical(this.distance, Math.max(0.001, Math.min(Math.PI - 0.001, polar)), azimuth),
      )
      .applyQuaternion(this._yAxisUpSpaceInverse)
    const target = position.clone().sub(offset)
    return this.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false)
  }

  keyboardTravel(travel: number, delta: number) {
    const rooms = this.rooms
    if (!rooms || this.fly || this.orbitCenter) return travel
    const now = performance.now()
    const sign = -Math.sign(travel)
    if (!rooms.active && (this.lastZoomDirection !== sign || now - this.lastRoomPick > 100)) {
      this.lastRoomPick = now
      this.lastZoomInput = Number.NEGATIVE_INFINITY
      this.lastZoomDirection = sign
      const direction = this.camera
        .getWorldDirection(new Vector3())
        .setY(0)
        .normalize()
        .multiplyScalar(-sign)
      const ray = new Ray(this.camera.position.clone(), direction)
      rooms.pick(ray, sign < 0 ? querySceneSurface(ray, { far: 3 }) : null, sign > 0)
    }
    const limit = rooms.input(this, sign, Math.min(delta, 0.05) * 1.6, now, true)
    if (rooms.active) this.freezeAtCurrentPose()
    return -sign * Math.min(Math.abs(travel), limit, rooms.indoor ? delta * 2 : 0.2)
  }

  override update(delta: number) {
    if (this.rooms?.active) {
      this.rooms.step(this, delta)
      this._needsUpdate = true
    }
    const dolly = this._isUserControllingDolly
    const zoom = this._isUserControllingZoom
    const smoothTime = this.smoothTime
    // Wheel/pinch gets its own damping; pointer pan and rotation remain pixel-exact.
    if (dolly || zoom) {
      this._isUserControllingDolly = this._isUserControllingZoom = false
      this.smoothTime = zoomSmoothTime
    }
    let changed: boolean
    try {
      changed = super.update(delta)
    } finally {
      this._isUserControllingDolly = dolly
      this._isUserControllingZoom = zoom
      this.smoothTime = smoothTime
    }
    // Immediate input can go straight to sleep, skipping the engine's damping-only rest branch.
    if (!changed && this.active) {
      this._hasRested = true
      this.dispatchEvent({ type: 'rest' })
    }
    return changed
  }

  setOrbitCenter(target: Vector3 | null, options?: { panTargets: () => readonly string[] }) {
    this.panTargets = target ? options?.panTargets : undefined
    this.dollyToCursor = cameraNavigationSettings.dollyToCursor && !target
    if (!target) {
      this.orbitCenter = null
      return
    }
    if (this.orbitCenter?.equals(target) && this._targetEnd.equals(target)) return
    this.orbitCenter = target.clone()
    const position = this.getPosition(new Vector3(), false)
    void this.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false)
  }

  setRotationPivot(target: Vector3 | null) {
    this.rotationPivot = target?.clone() ?? null
  }

  override moveTo(x: number, y: number, z: number, enableTransition = false) {
    // A pannable focus translates the eye and orbit pivot together. A fixed
    // focus instead keeps looking at its original point as the eye moves.
    if (!this.orbitCenter || this.panTargets) return super.moveTo(x, y, z, enableTransition)
    const target = this.orbitCenter
    const position = this.getPosition(new Vector3()).add(
      new Vector3(x, y, z).sub(this.getTarget(new Vector3())),
    )
    const offset = position.clone().sub(target)
    const distance = Math.max(this.minDistance, Math.min(this.maxDistance, offset.length()))
    if (offset.lengthSq() < 1e-10) this.camera.getWorldDirection(offset).negate()
    position.copy(target).add(offset.normalize().multiplyScalar(distance))
    return this.setLookAt(
      position.x,
      position.y,
      position.z,
      target.x,
      target.y,
      target.z,
      enableTransition,
    )
  }
}

export function cameraNavigationSensitivity(
  height: number,
  referenceHeight: number,
  fov: number,
  orthographic = false,
) {
  // The engine divides mouse deltas by element height; undo the small-panel amplification.
  const sizeScale = Math.min(1, Math.max(1, height) / Math.max(1, referenceHeight))
  // A fixed optical reference also calibrates the main canvas when its own lens changes.
  const lensScale = orthographic
    ? 1
    : Math.tan((fov * Math.PI) / 360) / Math.tan((50 * Math.PI) / 360)
  return {
    azimuthRotateSpeed: cameraNavigationSettings.azimuthRotateSpeed * sizeScale * lensScale,
    polarRotateSpeed: cameraNavigationSettings.polarRotateSpeed * sizeScale * lensScale,
    // Perspective uses half the visible height internally; orthographic uses the full height.
    truckSpeed: orthographic ? 1 : cameraNavigationSettings.truckSpeed,
  }
}

export function cameraPanSpeed(control: CameraControlsImpl, point?: Vector3) {
  if (!(control.camera as PerspectiveCamera).isPerspectiveCamera) return 1
  if (!point) return cameraNavigationSettings.truckSpeed
  const camera = control.camera
  const position = control.getPosition(new Vector3(), false)
  const distance = position.distanceTo(control.getTarget(new Vector3(), false))
  const depth = point.clone().sub(position).dot(camera.getWorldDirection(new Vector3()))
  return distance > 1e-6 && depth > 0
    ? (cameraNavigationSettings.truckSpeed * depth) / distance
    : cameraNavigationSettings.truckSpeed
}

export function cameraNavigationBindings(mode: CameraNavigationMode, space = false) {
  const a = CameraControlsImpl.ACTION
  return {
    mouseButtons: {
      left: mode.preview || mode.pan || space ? a.TRUCK : a.NONE,
      middle: a.TRUCK,
      right: a.ROTATE,
      wheel: mode.orthographic ? a.ZOOM : a.DOLLY,
    },
    touches: {
      one: mode.preview || mode.pan ? a.TOUCH_TRUCK : mode.interacting ? a.NONE : a.TOUCH_ROTATE,
      two: mode.orthographic ? a.TOUCH_ZOOM_TRUCK : a.TOUCH_DOLLY_TRUCK,
      three: a.TOUCH_ROTATE,
    },
  }
}

export function stepKeyboardPan(
  control: CameraControlsImpl,
  keys: KeyboardPanState,
  viewWidth: number,
  delta: number,
  fly = false,
) {
  fly ||= control instanceof EditorCameraControls && control.fly
  const horizontal = Number(keys.right) - Number(keys.left)
  const vertical = Number(keys.forward) - Number(keys.backward)
  const elevation = fly ? Number(keys.up ?? false) - Number(keys.down ?? false) : 0
  if (!horizontal && !vertical && !elevation) return
  const speed = Math.min(Math.max(viewWidth * 0.65, 0.05), 55) * (keys.fast ? 4 : 1)
  if (fly) {
    const direction = control.camera.getWorldDirection(new Vector3()).multiplyScalar(vertical)
    direction.addScaledVector(
      new Vector3(1, 0, 0).applyQuaternion(control.camera.quaternion),
      horizontal,
    )
    direction.y += elevation
    if (direction.lengthSq() < 1e-12) return
    direction.normalize().multiplyScalar(speed * Math.min(delta, 0.05))
    const target = control.getTarget(new Vector3(), false).add(direction)
    void control.moveTo(target.x, target.y, target.z, false)
    return
  }
  const step = (speed * Math.min(delta, 0.05)) / Math.hypot(horizontal, vertical)
  if (horizontal) void control.truck(horizontal * step, 0, false)
  if (vertical) {
    const travel =
      control instanceof EditorCameraControls
        ? control.keyboardTravel(vertical * step, delta)
        : vertical * step
    if (travel) void control.forward(travel, false)
  }
}

const keyNames = {
  ArrowUp: 'forward',
  ArrowDown: 'backward',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyE: 'up',
  KeyQ: 'down',
} as const
const surfaces = new Map<HTMLElement, () => void>()
const inputReaders = new WeakMap<CameraControlsImpl, () => boolean>()
export function hasCameraNavigationInput(control: CameraControlsImpl) {
  return inputReaders.get(control)?.() ?? false
}
let activeSurface: HTMLElement | null = null
let referenceSurface: { element: HTMLElement; control: CameraControlsImpl } | null = null

/** Only the navigation surface under the pointer owns shared keyboard shortcuts. */
export function bindCameraNavigation({
  control,
  element,
  mode,
  keys,
  begin,
  end,
  wheel,
  onOrbitPivot,
  reference = false,
}: {
  control: CameraControlsImpl
  element: HTMLElement
  mode: CameraNavigationMode
  keys: KeyboardPanState
  begin: () => void
  end: () => void
  wheel: () => void
  onOrbitPivot?: (pivot: Vector3 | null) => void
  reference?: boolean
}) {
  const referenceEntry = { element, control }
  if (reference) referenceSurface = referenceEntry
  const calibrate = () => {
    const primary = referenceSurface ?? referenceEntry
    const lens = (camera: CameraControlsImpl['camera']) =>
      (camera as PerspectiveCamera).isPerspectiveCamera
        ? (camera as PerspectiveCamera).getEffectiveFOV()
        : 50
    Object.assign(
      control,
      cameraNavigationSensitivity(
        element.getBoundingClientRect().height,
        primary.element.getBoundingClientRect().height,
        lens(control.camera),
        !(control.camera as PerspectiveCamera).isPerspectiveCamera,
      ),
    )
  }
  let space = false
  let pointer: number | null = null
  let orbitPointer: number | null = null
  const heldPointers = new Set<number>()
  let lastWheel = Number.NEGATIVE_INFINITY
  const hasInput = () =>
    heldPointers.size > 0 ||
    [keys.forward, keys.backward, keys.left, keys.right, keys.up, keys.down].some(Boolean) ||
    performance.now() - lastWheel < 180
  inputReaders.set(control, hasInput)
  const originalCursor = element.style.cursor
  const configure = () =>
    Object.assign(control.mouseButtons, cameraNavigationBindings(mode, space).mouseButtons)
  const cursor = () => {
    element.style.cursor =
      pointer !== null ? 'grabbing' : space || mode.pan || mode.preview ? 'grab' : originalCursor
  }
  const endOrbit = () => {
    if (orbitPointer === null) return
    orbitPointer = null
    if (control instanceof EditorCameraControls) control.endPointerOrbit()
    onOrbitPivot?.(null)
  }
  const reset = () => {
    endOrbit()
    if (heldPointers.size) {
      if (control instanceof EditorCameraControls) control.finishPointerInput()
      else control.cancel()
    }
    heldPointers.clear()
    lastWheel = Number.NEGATIVE_INFINITY
    space = false
    pointer = null
    keys.forward = keys.backward = keys.left = keys.right = false
    keys.up = keys.down = keys.fast = false
    end()
    configure()
    element.style.cursor = originalCursor
  }
  const activate = () => {
    if (activeSurface !== element) {
      if (activeSurface) surfaces.get(activeSurface)?.()
      activeSurface = element
    }
    cursor()
  }
  surfaces.set(element, reset)
  if (!activeSurface) activeSurface = element
  const editable = (target: EventTarget | null) =>
    target instanceof Element &&
    Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
  const keyDown = (event: KeyboardEvent) => {
    if (activeSurface !== element || !control.enabled || editable(event.target)) return
    const key = keyNames[event.code as keyof typeof keyNames]
    if (
      (key === 'up' || key === 'down') &&
      !mode.fly &&
      !(control instanceof EditorCameraControls && control.fly)
    )
      return
    if (mode.fly && event.code.startsWith('Shift')) {
      keys.fast = true
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    if ((mode.preview || mode.pan) && key && !(event.metaKey || event.ctrlKey || event.altKey)) {
      if (!keys[key]) begin()
      keys[key] = true
      event.preventDefault()
      event.stopImmediatePropagation()
    } else if (event.code === 'Space') {
      event.preventDefault()
      space = true
      configure()
      cursor()
    }
  }
  const keyUp = (event: KeyboardEvent) => {
    if (event.key === 'Alt' && control instanceof EditorCameraControls && control.rooms)
      control.rooms.bypass = false
    if (event.code.startsWith('Shift')) keys.fast = false
    const key = keyNames[event.code as keyof typeof keyNames]
    if (key && keys[key]) {
      keys[key] = false
      if (![keys.forward, keys.backward, keys.left, keys.right, keys.up, keys.down].some(Boolean))
        end()
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (event.code === 'Space') {
      space = false
      configure()
      cursor()
    }
  }
  const pointerDown = (event: PointerEvent) => {
    if (control instanceof EditorCameraControls && control.rooms) control.rooms.bypass = false
    calibrate()
    activate()
    if (!control.enabled) return
    if (
      event.pointerType === 'touch' ||
      (event.button === 0 && control.mouseButtons.left !== CameraControlsImpl.ACTION.NONE) ||
      (event.button === 1 && control.mouseButtons.middle !== CameraControlsImpl.ACTION.NONE) ||
      (event.button === 2 && control.mouseButtons.right !== CameraControlsImpl.ACTION.NONE)
    )
      heldPointers.add(event.pointerId)
    const pan =
      event.button === 1 ||
      (event.button === 0 && control.mouseButtons.left === CameraControlsImpl.ACTION.TRUCK) ||
      (event.pointerType === 'touch' && (mode.pan || mode.preview))
    const orbit =
      onOrbitPivot &&
      control instanceof EditorCameraControls &&
      !control.fly &&
      event.button === 2 &&
      control.mouseButtons.right === CameraControlsImpl.ACTION.ROTATE
    if (!(pan || orbit)) return

    const rect = element.getBoundingClientRect()
    const raycaster = new Raycaster()
    control.camera.updateMatrixWorld()
    raycaster.setFromCamera(
      new Vector2(
        ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        1 - ((event.clientY - rect.top) / Math.max(1, rect.height)) * 2,
      ),
      control.camera,
    )
    // Freeze the surface hit on press so crossing other geometry cannot move the pivot.
    const hit = querySceneSurface(raycaster.ray, {
      targetIds: control instanceof EditorCameraControls ? control.panTargets?.() : undefined,
      excludeIds: [...sceneRegistry.nodes]
        .filter(([, object]) => object.userData.cameraHelper)
        .map(([id]) => id),
      far: control.camera.far,
    })
    const point = hit ? new Vector3(...hit.point) : null
    if (orbit) {
      orbitPointer = event.pointerId
      onOrbitPivot(control.beginPointerOrbit(point))
    }
    if (pan) {
      control.truckSpeed = cameraPanSpeed(control, point ?? undefined)
      pointer = event.pointerId
      cursor()
    }
  }
  const pointerUp = (event: PointerEvent) => {
    if (!heldPointers.has(event.pointerId)) return
    if (event.pointerId === orbitPointer && (event.type !== 'pointerup' || !(event.buttons & 2))) {
      endOrbit()
    }
    if (event.type === 'pointerup' && event.pointerType !== 'touch' && event.buttons) return
    heldPointers.delete(event.pointerId)
    if (!heldPointers.size) {
      if (control instanceof EditorCameraControls) control.finishPointerInput()
      else control.cancel()
    }
    if (event.pointerId === pointer) {
      pointer = null
      cursor()
    }
  }
  const pointerMove = (event: PointerEvent) => {
    if (
      event.pointerType === 'mouse' &&
      event.buttons &&
      heldPointers.has(event.pointerId) &&
      control instanceof EditorCameraControls
    )
      control.acceptMouseMove()
    if (event.pointerId === orbitPointer && !(event.buttons & 2)) endOrbit()
    if (event.pointerType !== 'touch' && event.buttons === 0) pointerUp(event)
  }
  const onWheel = (event: WheelEvent) => {
    if (control instanceof EditorCameraControls && control.rooms) {
      control.rooms.bypass = event.altKey
    }
    if (control.enabled) lastWheel = performance.now()
    activate()
    wheel()
    calibrate()
  }
  element.addEventListener('pointerenter', activate)
  element.addEventListener('pointerdown', pointerDown, true)
  element.addEventListener('wheel', onWheel, { capture: true, passive: true })
  document.addEventListener('keydown', keyDown, true)
  document.addEventListener('keyup', keyUp, true)
  window.addEventListener('pointerup', pointerUp, true)
  window.addEventListener('pointercancel', pointerUp, true)
  document.addEventListener('pointerup', pointerUp, true)
  document.addEventListener('pointermove', pointerMove, true)
  element.addEventListener('lostpointercapture', pointerUp)
  window.addEventListener('blur', reset)
  configure()
  cursor()
  return () => {
    element.removeEventListener('pointerenter', activate)
    element.removeEventListener('pointerdown', pointerDown, true)
    element.removeEventListener('wheel', onWheel, true)
    document.removeEventListener('keydown', keyDown, true)
    document.removeEventListener('keyup', keyUp, true)
    window.removeEventListener('pointerup', pointerUp, true)
    window.removeEventListener('pointercancel', pointerUp, true)
    document.removeEventListener('pointerup', pointerUp, true)
    document.removeEventListener('pointermove', pointerMove, true)
    element.removeEventListener('lostpointercapture', pointerUp)
    window.removeEventListener('blur', reset)
    reset()
    surfaces.delete(element)
    if (inputReaders.get(control) === hasInput) inputReaders.delete(control)
    if (referenceSurface === referenceEntry) referenceSurface = null
    if (activeSurface === element) activeSurface = surfaces.keys().next().value ?? null
  }
}
