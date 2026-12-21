import {
  type AnyNodeId,
  detectSpacesForLevel,
  getStoredLevelHeight,
  getWallCurveFrameAt,
  getWallCurveParameter,
  getWallThickness,
  pointInPolygon2D,
  type Space,
  sceneRegistry,
  useInteractive,
  useScene,
  type WallNode,
} from '@pascal-app/core'
import type { ModelSurfaceHit } from '@pascal-app/viewer'
import type { CameraControlsImpl } from '@react-three/drei'
import { addAfterEffect } from '@react-three/fiber'
import { Box3, Line3, MathUtils, Matrix4, type PerspectiveCamera, type Ray, Vector3 } from 'three'
import {
  closeDoorOpenState,
  DOOR_TOGGLE_ANIMATION_MS,
  getDisplayedDoorValue,
  isOperationDoorType,
  toggleDoorOpenState,
} from './door-interaction'
import { createSceneSurfaceProximityQuery, querySceneSurface } from './scene-surface-query'

type Aim = { id: string; point: Vector3 }
type Passage = {
  id: string
  wallId: string
  kind: 'door' | 'window' | 'wall'
  point: Vector3
  normal: Vector3
  half: number
  levelId: string
  from?: Space
  to?: Space
}

function roomAt(rooms: Space[], levelId: string, local: Vector3) {
  const level = useScene.getState().nodes[levelId as AnyNodeId]
  if (level?.type !== 'level' || local.y < 0 || local.y > getStoredLevelHeight(level)) return
  return rooms.find(
    (room) =>
      room.levelId === levelId &&
      !room.isExterior &&
      pointInPolygon2D([local.x, local.z], room.polygon),
  )
}

export function containingRoom(rooms: Space[], eye: Vector3) {
  const visited = new Set<string>()
  for (const room of rooms) {
    if (visited.has(room.levelId)) continue
    visited.add(room.levelId)
    const level = sceneRegistry.nodes.get(room.levelId)
    if (!level?.visible) continue
    const found = roomAt(rooms, room.levelId, level.worldToLocal(eye.clone()))
    if (found) return found
  }
}

// With an open leaf or an empty opening, the first solid hit can be across the room.
function openingAim(ray: Ray, hit: ModelSurfaceHit | null) {
  let distance = Math.min(2, hit?.distance ?? Infinity)
  let aim: Aim | undefined
  const nodes = useScene.getState().nodes
  for (const kind of ['door', 'window'] as const) {
    for (const id of sceneRegistry.byType[kind] ?? []) {
      const node = nodes[id as AnyNodeId]
      const object = sceneRegistry.nodes.get(id)
      if (!object?.visible || !node?.visible || (node.type !== 'door' && node.type !== 'window'))
        continue
      const world = object.matrixWorld
      if (
        ray.distanceSqToPoint(new Vector3().setFromMatrixPosition(world)) >
        node.width ** 2 + node.height ** 2
      )
        continue
      const local = ray.clone().applyMatrix4(new Matrix4().copy(world).invert())
      const bounds = new Box3(
        new Vector3(-node.width / 2, -node.height / 2, -0.02),
        new Vector3(node.width / 2, node.height / 2, 0.02),
      )
      const point = local.intersectBox(bounds, new Vector3())?.applyMatrix4(world)
      if (point && point.distanceTo(ray.origin) < distance) {
        distance = point.distanceTo(ray.origin)
        aim = { id, point }
      }
    }
  }
  return aim
}

export function passageAt(rooms: Space[], eye: Vector3, aim: Aim): Passage | undefined {
  const nodes = useScene.getState().nodes
  const node = nodes[aim.id as AnyNodeId]
  if (!node?.visible || !(node.type === 'door' || node.type === 'wall' || node.type === 'window'))
    return
  const wall = node.type === 'wall' ? node : nodes[node.parentId as AnyNodeId]
  if (wall?.type !== 'wall' || !wall.visible || !wall.parentId) return
  const levelId = wall.parentId
  const level = sceneRegistry.nodes.get(levelId)
  const root = sceneRegistry.nodes.get(wall.id)
  if (!level?.visible || !root?.visible || root.userData.wallHidden) return
  const local = level.worldToLocal(aim.point.clone())
  const frame = getWallCurveFrameAt(wall, getWallCurveParameter(wall, local.x, local.z))
  const center = new Vector3(frame.point.x, local.y, frame.point.y)
  const half = getWallThickness(wall) / 2
  if (center.distanceTo(local) > half + 0.23) return
  const normal = new Vector3(frame.normal.x, 0, frame.normal.y)
  const origin = level.worldToLocal(eye.clone())
  if (origin.clone().sub(center).dot(normal) > 0) normal.negate()
  const side = (sign: number) =>
    roomAt(rooms, levelId, center.clone().addScaledVector(normal, sign * (half + 0.06)))
  const from = side(-1),
    to = side(1)
  if (
    from === to ||
    (from && to && node.type === 'wall') ||
    roomAt(rooms, levelId, origin) !== from
  )
    return
  if (!(from || to)?.wallIds.includes(wall.id)) return
  return {
    id: aim.id,
    wallId: wall.id,
    kind: node.type,
    levelId,
    from,
    to,
    half,
    point: level.localToWorld(center),
    normal: normal.transformDirection(level.matrixWorld),
  }
}

export function landing(
  rooms: Space[],
  pass: Passage,
  eye: Vector3,
  backingOut = false,
  standAt?: (point: Vector3) => boolean,
) {
  const level = sceneRegistry.nodes.get(pass.levelId)
  if (!level) return
  const levelNode = useScene.getState().nodes[pass.levelId as AnyNodeId]
  if (levelNode?.type !== 'level') return
  const local = level.worldToLocal(pass.point.clone())
  const height = getStoredLevelHeight(levelNode)
  if (local.y < 0.18 || local.y > height - 0.15) return
  const proximity = createSceneSurfaceProximityQuery({ excludeIds: [pass.wallId] })
  const line = new Line3(eye.clone(), new Vector3())
  // On retreat the camera still faces the facade. Leave room to see the doorway.
  const depths =
    standAt || (backingOut && !pass.to) ? [2.25, 1.45, 0.8, 0.52, 0.3] : [0.8, 0.52, 0.3]
  for (const depth of depths) {
    const end = pass.point.clone().addScaledVector(pass.normal, pass.half + depth)
    if (!standAt && pass.to)
      end.y += MathUtils.clamp(1.5 - local.y, -0.35, Math.min(0.35, height - local.y - 0.24))
    if (roomAt(rooms, pass.levelId, level.worldToLocal(end.clone())) !== pass.to) continue
    line.end.copy(end)
    if (proximity(line, standAt ? 0.26 : 0.13) || (standAt && !standAt(end))) continue
    return end
  }
}

// Fade the last rendered frame, never the shared wall materials or the saved wall display mode.
function dissolve(canvas: HTMLCanvasElement) {
  let layer: HTMLCanvasElement | undefined
  const off = addAfterEffect(() => {
    off()
    if (!canvas.parentElement) return
    const frame = document.createElement('canvas')
    frame.width = canvas.width
    frame.height = canvas.height
    const context = frame.getContext('2d')
    if (!context) return
    context.drawImage(canvas, 0, 0)
    frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
    canvas.after(frame)
    layer = frame
  })
  return (progress: number) => {
    if (progress >= 1) {
      off()
      layer?.remove()
    } else if (layer) layer.style.opacity = String(1 - MathUtils.smoothstep(progress, 0.22, 0.96))
  }
}

// A hydrated project can have no published spaces until the first wall edit.
// Reuse the core read-only detector once per immutable scene snapshot.
export function navigationSpaces(read: () => Record<string, Space>) {
  let snapshot: ReturnType<typeof useScene.getState>['nodes'] | undefined
  let cached: Record<string, Space> = {}
  return () => {
    const published = read()
    if (Object.keys(published).length) return published
    const { nodes } = useScene.getState()
    if (snapshot === nodes) return cached
    const walls = new Map<string, WallNode[]>()
    for (const node of Object.values(nodes)) {
      if (node.type !== 'wall' || !node.parentId) continue
      const group = walls.get(node.parentId) ?? []
      group.push(node)
      walls.set(node.parentId, group)
    }
    cached = {}
    for (const [id, group] of walls) {
      for (const room of detectSpacesForLevel(id, group).spaces) cached[room.id] = room
    }
    snapshot = nodes
    return cached
  }
}

export class RoomNavigation {
  bypass = false
  state: 'outside' | 'inside' | 'detail' = 'outside'
  private room?: Space
  private pass?: Passage
  private obstacle?: Vector3
  private pressure = 0
  private last = 0
  private held = ''
  private cooldown = 0
  private flight?: {
    sign: number
    reverse: boolean
    ready: boolean
    elapsed: number
    duration: number
    delay: number
    from: Vector3
    to: Vector3
    target: Vector3
    focus: Vector3
    near: number
    clip: number
    fade?: (progress: number) => void
    door?: AnyNodeId
    pass: Passage
  }
  constructor(
    private readonly spaces: () => Record<string, Space>,
    private readonly canvas: HTMLCanvasElement,
  ) {}
  get active() {
    return !!this.flight
  }
  get indoor() {
    return !!this.room
  }

  pick(ray: Ray, hit: ModelSurfaceHit | null, back: boolean) {
    const rooms = Object.values(this.spaces())
    this.room = containingRoom(rooms, ray.origin)
    this.state = this.room ? 'inside' : 'outside'
    this.pass = undefined
    this.obstacle = undefined
    if (this.bypass || (back && !this.room)) return
    if (back) hit = querySceneSurface(ray, { far: 3 })
    const aim =
      openingAim(ray, hit) ??
      (hit ? { id: hit.targetId, point: new Vector3(...hit.point) } : undefined)
    if (!aim) return
    this.pass = passageAt(rooms, ray.origin, aim)
    if (!this.pass) {
      this.obstacle = aim.point
      if (!back && aim.point.distanceTo(ray.origin) < 1.25) this.state = 'detail'
    }
  }

  input(control: CameraControlsImpl, sign: number, amount: number, now: number, keyboard = false) {
    const flight = this.flight
    if (flight) {
      flight.reverse = sign !== flight.sign
      return 0
    }
    const pass = this.pass
    if (!this.bypass && now < this.cooldown) return 0
    if (!pass || this.bypass) {
      this.held = ''
      // Forward wheel already uses the picked surface for precision dolly.
      if (!this.bypass && this.obstacle && (keyboard || sign > 0)) {
        const camera = control.camera
        const axis = camera.getWorldDirection(new Vector3()).multiplyScalar(-sign)
        if (keyboard) axis.setY(0).normalize()
        return Math.max(
          0,
          this.obstacle.clone().sub(camera.position).dot(axis) - camera.near - 0.04,
        )
      }
      return Infinity
    }
    const eye = control.camera.position
    const delta = pass.point.clone().sub(eye)
    const direction = control.camera.getWorldDirection(new Vector3()).multiplyScalar(-sign)
    const front = delta.dot(direction)
    const distance = delta.dot(pass.normal) - pass.half
    if (front <= 0 || direction.dot(pass.normal) < 0.32 || delta.length() > front * 1.55)
      return Infinity
    const threshold = pass.kind === 'door' ? 1.2 : 0.55
    const limit = Math.max(0, distance - 0.22)
    if (distance > threshold || distance < -0.04) {
      this.held = ''
      return limit
    }
    const id = `${pass.id}:${sign}`
    if (id !== this.held || now - this.last > 420) this.pressure = 0
    this.held = id
    this.last = now
    this.pressure += amount
    if (this.pressure < 0.43) return limit
    this.held = ''
    const end = landing(Object.values(this.spaces()), pass, eye, sign > 0)
    if (!end) return limit
    const node = useScene.getState().nodes[pass.id as AnyNodeId]
    let door: AnyNodeId | undefined
    if (node?.type === 'door' && node.openingKind !== 'opening') {
      const field = isOperationDoorType(node.doorType) ? 'operationState' : 'swingAngle'
      if (
        !useInteractive.getState().doorAnimations[node.id] &&
        getDisplayedDoorValue(node.id, field, node[field]) === 0
      ) {
        toggleDoorOpenState(node.id, { persist: false })
        door = node.id
      }
    }
    const look = control.camera.getWorldDirection(new Vector3())
    if (pass.to && look.y < -0.18) look.setY(-0.12).normalize()
    const focus = end.clone().addScaledVector(look, pass.to ? 1.5 : 2.5)
    this.flight = {
      sign,
      reverse: false,
      ready: pass.kind === 'door',
      elapsed: 0,
      duration: MathUtils.clamp(eye.distanceTo(end) / 3.5, 0.55, 0.85),
      delay: door ? (DOOR_TOGGLE_ANIMATION_MS / 1000) * 0.66 : 0,
      from: eye.clone(),
      to: end,
      target: control.getTarget(new Vector3(), false),
      focus,
      near: control.camera.near,
      clip: front + pass.half + 0.16,
      fade: pass.kind === 'door' ? undefined : dissolve(this.canvas),
      door,
      pass,
    }
    return 0
  }

  step(control: CameraControlsImpl, dt: number) {
    const f = this.flight
    if (!f) return
    const camera = control.camera as PerspectiveCamera
    if (f.reverse && f.elapsed === 0) {
      this.reset(control)
      return
    }
    if (!f.ready) {
      f.ready = true
      return
    }
    f.delay -= dt
    if (f.delay > 0) return
    f.elapsed += Math.min(dt, 0.064) * (f.reverse ? -1 : 1)
    const progress = MathUtils.smootherstep(f.elapsed, 0, f.duration)
    const eye = f.from.clone().lerp(f.to, progress)
    const target = f.target.clone().lerp(f.focus, progress)
    if (f.fade) {
      // Backing out, keep the indoor frame until the eye clears the wall.
      f.fade(f.sign > 0 ? MathUtils.smoothstep(progress, 0.26, 0.96) : progress)
      const clip = f.sign > 0 ? 0 : f.clip * (1 - progress)
      camera.near = Math.max(f.near, clip)
      camera.updateProjectionMatrix()
    }
    void control.setLookAt(eye.x, eye.y, eye.z, target.x, target.y, target.z, false)
    if (progress >= 1 || (f.elapsed <= 0 && f.reverse)) this.reset(control)
  }

  reset(control: CameraControlsImpl) {
    const f = this.flight
    if (f) {
      f.fade?.(1)
      control.camera.near = f.near
      control.camera.updateProjectionMatrix()
      if (f.door) closeDoorOpenState(f.door, { persist: false })
      this.cooldown = performance.now() + 200
      this.room = f.reverse ? f.pass.from : f.pass.to
      this.state = this.room ? 'inside' : 'outside'
    }
    this.held = ''
    this.pass = undefined
    this.obstacle = undefined
    this.flight = undefined
  }
}
