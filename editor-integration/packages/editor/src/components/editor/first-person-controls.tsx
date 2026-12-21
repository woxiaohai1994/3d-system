'use client'

import {
  type AnyNode,
  type AnyNodeId,
  type ElevatorDoorSide,
  type ElevatorNode,
  emitter,
  getElevatorCabCenterZ,
  getElevatorCabDepth,
  getElevatorCabWidth,
  getElevatorDoorLeafSides,
  getElevatorDoorLeafWidth,
  getElevatorDoorLeafX,
  getElevatorShaftDepth,
  getElevatorShaftWallThickness,
  getElevatorShaftWidth,
  getLevelElevations,
  getResolvedElevatorDoorStyle,
  openElevatorDoor,
  pointInPolygon2D,
  requestElevatorLevel,
  resolveElevatorDispatchTarget,
  resolveElevatorLevels,
  sceneRegistry,
  useInteractive,
  useScene,
} from '@pascal-app/core'
import {
  BVHEcctrl,
  type BVHEcctrlApi,
  CROUCH_CAPSULE,
  CROUCH_EYE_OFFSET,
  CROUCH_FLOAT_HEIGHT,
  CROUCH_RUN_SPEED,
  CROUCH_WALK_SPEED,
  EYE_LERP_SPEED,
  type MovementInput,
  STAND_CAPSULE,
  STAND_CLEARANCE,
  STAND_FLOAT_HEIGHT,
  setSurfaceRaycastLayers,
  useViewer,
  WALKTHROUGH_KEYS,
} from '@pascal-app/viewer'
import { KeyboardControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Box3,
  BoxGeometry,
  Euler,
  type Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Quaternion,
  Ray,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh'
import { getLocale, localizedRoomName, useI18n } from '../../i18n'
import { localizedLevelName } from '../../i18n/level-name'
import { translateLabel } from '../../i18n/messages'
import '../../three-types'
import {
  closeDoorOpenState,
  DOOR_SWING_OPEN_ANGLE,
  getDisplayedDoorValue,
  isOperationDoorType,
  toggleDoorOpenState,
} from '../../lib/door-interaction'
import { navigationSpaces } from '../../lib/room-navigation'
import {
  closeWindowOpenState,
  getDisplayedWindowValue,
  isOperableWindowType,
  toggleWindowOpenState,
} from '../../lib/window-interaction'
import useEditor from '../../store/use-editor'
import { useFirstPersonHud, type WalkthroughInteract } from '../../store/use-first-person-hud'
import { currentViewportSource } from '../studio/viewport-source'
import { WalkthroughHud } from '../walkthrough-hud'
import { armView } from './first-person/arm-view'
import {
  buildFirstPersonColliderWorldFromRegistry,
  type FirstPersonColliderWorld,
  walkStart,
} from './first-person/build-collider-world'
import {
  applyCameraView,
  cameraView,
  levelFlight,
  resumeOrbit,
  viewAspect,
  type WalkthroughPose,
  frameWalkthrough,
  walkEntry,
  walkLook,
  wheelLift,
} from './first-person/entry-view'
import { followCameraArm } from './first-person/follow-camera'
import { portable } from './first-person/furniture'
import { gimbal } from './first-person/gimbal'
import { bindPad, sendPad } from './first-person/pad'
import { nearbyAction, type PropAction, propSession } from './first-person/prop-actions'
import {
  applyTakeFrame,
  bindTakeSurface,
  finishTakeFrame,
  lensPose,
  prepareTakeFrame,
  sampleTake,
  useWalkTake,
} from './first-person/take'
import { TouchControls } from './first-person/touch-controls'
import { Walker } from './first-person/walker'
import { sitMotion } from './first-person/walker-rig'
import { cast, stanceHeight, useWalker, viewKeys } from './first-person/walker-state'
import { wallPassage } from './first-person/wall-passage'

const CAMERA_EYE_OFFSET = 0.45
const LOOK_SENSITIVITY = 0.002
// Drone mode: metres per second, and how hard Shift boosts it. The smoothing
// constant is an exponential approach rate, not a linear acceleration.
const DRONE_SPEED = 7
const DRONE_RUN_MULTIPLIER = 3
const DRONE_SLOW_MULTIPLIER = 0.2
const DRONE_SMOOTHING = 12
const DOOR_INTERACTION_DISTANCE = 2.5
const DOOR_LEAF_INTERACTION_DEPTH = 0.08
const ELEVATOR_RIDE_HORIZONTAL_PADDING = 0.18
const ELEVATOR_COLLIDER_HORIZONTAL_PADDING = 0.14
const ELEVATOR_COLLIDER_FLOOR_THICKNESS = 0.08
const ELEVATOR_COLLIDER_DOOR_DEPTH = 0.12
const ELEVATOR_ENTRY_DOOR_OPEN_THRESHOLD = 0.72
const VOID_FALL_RESPAWN_DEPTH = 12
const HUD_LABEL_SAMPLE_FRAMES = 10

type MovementKeyName = Exclude<keyof MovementInput, 'joystick'>

const movementKeys: Record<string, MovementKeyName> = Object.fromEntries(
  WALKTHROUGH_KEYS.flatMap(({ name, keys }) => keys.map((code) => [code, name])),
)

const inactiveMovementInput: MovementInput = {
  backward: false,
  forward: false,
  jump: false,
  joystick: { x: 0, y: 0 },
  leftward: false,
  rightward: false,
  run: false,
}

function focusFirstPersonCanvas(canvas: HTMLCanvasElement) {
  const activeElement = document.activeElement
  if (activeElement instanceof HTMLElement && !canvas.contains(activeElement)) {
    activeElement.blur()
  }

  if (!canvas.hasAttribute('tabindex')) {
    canvas.tabIndex = -1
  }
  canvas.focus({ preventScroll: true })
}

const cameraOffset = new Vector3()
const armRotation = new Quaternion()
// Align the shoulder arm with the lens instead of re-aiming the lens at the actor.
const shoulderFromLens = new Quaternion().setFromEuler(new Euler(0.15, -0.15, 0, 'YXZ'))

const droneDesiredVelocity = new Vector3()
const standClearanceRaycaster = new Raycaster()
const standClearanceUp = new Vector3(0, 1, 0)
const centerScreenPoint = new Vector2(0, 0)
const doorInteractionRaycaster = new Raycaster()
setSurfaceRaycastLayers(doorInteractionRaycaster.layers)
const doorLeafBox = new Box3()
const doorLeafInverseMatrix = new Matrix4()
const doorLeafLocalHit = new Vector3()
const doorLeafLocalRay = new Ray()
const doorLeafMatrix = new Matrix4()
const doorLeafWorldHit = new Vector3()
const doorOpeningBox = new Box3()
const doorOpeningInverseMatrix = new Matrix4()
const doorOpeningLocalHit = new Vector3()
const doorOpeningLocalRay = new Ray()
const doorOpeningMatrix = new Matrix4()
const doorOpeningWorldHit = new Vector3()
const elevatorLocalControllerPosition = new Vector3()
const elevatorInteractionRaycaster = new Raycaster()
const elevatorColliderMatrix = new Matrix4()
const elevatorColliderLocalMatrix = new Matrix4()
const elevatorLocalEyePosition = new Vector3()
const elevatorWorldControllerPosition = new Vector3()
const elevatorColliderMaterial = new MeshBasicMaterial({ visible: false })
const spawnWorldPosition = new Vector3()
const windowInteractionRaycaster = new Raycaster()
setSurfaceRaycastLayers(windowInteractionRaycaster.layers)
const hudBuildingLocalEyePosition = new Vector3()
const hudWorldEyePosition = new Vector3()
const hudLevelBounds = new Box3()

type ElevatorColliderKind =
  | 'cab-back'
  | 'cab-ceiling'
  | 'cab-door-left'
  | 'cab-door-right'
  | 'cab-door-gate'
  | 'cab-floor'
  | 'cab-left'
  | 'cab-right'
  | 'landing-door-gate'
  | 'landing-door-left'
  | 'landing-door-right'
  | 'shaft-back'
  | 'shaft-front-header'
  | 'shaft-front-left'
  | 'shaft-front-right'
  | 'shaft-left'
  | 'shaft-right'
  | 'shaft-top'

type ElevatorColliderUserData = {
  doorWidth?: number
  dynamic?: boolean
  elevatorId: AnyNodeId
  kind: ElevatorColliderKind
  levelId?: AnyNodeId
  localPosition: [number, number, number]
  matrixInitialized?: boolean
  side?: ElevatorDoorSide
}

type ElevatorColliderMesh = Mesh & {
  userData: Mesh['userData'] & ElevatorColliderUserData
}

type FirstPersonInteractableTarget =
  | PropAction
  | NonNullable<ReturnType<typeof wallPassage>>
  | {
      id: AnyNodeId
      type: 'door' | 'window'
    }
  | {
      action: 'open-door' | 'request-level'
      buttonKind: 'cab' | 'landing'
      id: AnyNodeId
      levelId?: AnyNodeId
      type: 'elevator'
    }

type ElevatorButtonTarget = {
  action: 'open-door' | 'request-level'
  buttonKind: 'cab' | 'landing'
  elevatorId: AnyNodeId
  levelId?: AnyNodeId
}

function getLevelChildren(
  level: Extract<AnyNode, { type: 'level' }>,
  nodes: Record<string, AnyNode>,
) {
  const childIds = new Set<string>(level.children)
  return Object.values(nodes).filter((node) => node.parentId === level.id || childIds.has(node.id))
}

function pointIsInLevelFootprint(
  point: [number, number],
  worldPoint: Vector3,
  level: Extract<AnyNode, { type: 'level' }>,
  nodes: Record<string, AnyNode>,
) {
  const children = getLevelChildren(level, nodes)
  const slabs = children.filter(
    (node): node is Extract<AnyNode, { type: 'slab' }> =>
      node.type === 'slab' && node.polygon.length >= 3,
  )
  const zones = children.filter(
    (node): node is Extract<AnyNode, { type: 'zone' }> =>
      node.type === 'zone' && node.polygon.length >= 3,
  )

  if (slabs.length > 0) {
    return slabs.some(
      (slab) =>
        pointInPolygon2D(point, slab.polygon) &&
        !slab.holes.some((hole) => pointInPolygon2D(point, hole)),
    )
  }

  if (zones.length > 0) {
    if (zones.some((zone) => pointInPolygon2D(point, zone.polygon))) return true
  }

  const levelObject = sceneRegistry.nodes.get(level.id)
  if (!levelObject) return false
  hudLevelBounds.setFromObject(levelObject)
  return (
    !hudLevelBounds.isEmpty() &&
    worldPoint.x >= hudLevelBounds.min.x &&
    worldPoint.x <= hudLevelBounds.max.x &&
    worldPoint.z >= hudLevelBounds.min.z &&
    worldPoint.z <= hudLevelBounds.max.z
  )
}

function resolveFirstPersonHudLabels(worldPoint: Vector3) {
  const nodes = useScene.getState().nodes
  const levelElevations = getLevelElevations(nodes as Record<AnyNodeId, AnyNode>)

  for (const building of Object.values(nodes)) {
    if (building.type !== 'building') continue
    const buildingObject = sceneRegistry.nodes.get(building.id)
    if (!buildingObject) continue

    buildingObject.updateWorldMatrix(true, true)
    hudBuildingLocalEyePosition.copy(worldPoint)
    buildingObject.worldToLocal(hudBuildingLocalEyePosition)

    const levels = Object.values(nodes)
      .filter((node) => node.type === 'level')
      .filter((level) => levelElevations.get(level.id)?.buildingId === building.id)
      .sort(
        (left, right) =>
          (levelElevations.get(left.id)?.baseY ?? 0) - (levelElevations.get(right.id)?.baseY ?? 0),
      )

    let activeLevel: (typeof levels)[number] | null = null
    for (const level of levels) {
      const elevation = levelElevations.get(level.id)
      if (!elevation) continue
      if (
        hudBuildingLocalEyePosition.y >= elevation.baseY - 0.5 &&
        hudBuildingLocalEyePosition.y < elevation.baseY + elevation.height + 0.5
      ) {
        activeLevel = level
      }
    }
    if (!activeLevel) continue

    const point: [number, number] = [hudBuildingLocalEyePosition.x, hudBuildingLocalEyePosition.z]
    if (!pointIsInLevelFootprint(point, worldPoint, activeLevel, nodes)) continue

    const zone = getLevelChildren(activeLevel, nodes).find(
      (node) =>
        node.type === 'zone' && node.polygon.length >= 3 && pointInPolygon2D(point, node.polygon),
    )

    return {
      floorLabel: localizedLevelName(getLocale(), activeLevel),
      zoneLabel: zone?.type === 'zone' ? localizedRoomName(getLocale(), zone.name ?? '') : null,
    }
  }

  return { floorLabel: null, zoneLabel: null }
}

function resolveHudInteract(
  target: FirstPersonInteractableTarget | null,
  rest?: ReturnType<typeof sitMotion> | null,
  operate?: PropAction,
): WalkthroughInteract {
  const text = (value: string) => translateLabel(getLocale(), value)
  if (!target) return null
  if ('item' in target) {
    const zh = getLocale() === 'zh-CN'
    const press = zh ? '按一下' : 'Press'
    if (target.type === 'drop' && target.support)
      return { verb: zh ? '放到' : 'Place on', label: target.support }
    if (target.type === 'closer')
      return { verb: zh ? '请再靠近一点' : 'Move closer', label: '', hint: true }
    if (target.type === 'stand' && rest?.lying) return { verb: zh ? '坐起' : 'Sit up', label: '' }
    const verb = {
      press,
      switch: target.type === 'switch' && target.on ? 'Turn off' : 'Turn on',
      seat: 'Sit down',
      stand: 'Stand up',
      pickup: 'Pick up',
      drop: 'Put down',
      replace: 'Return item',
    }[target.type]
    return {
      verb: target.type === 'press' ? press : text(verb),
      alternate:
        target.type === 'stand' && rest?.action.seat.lounge
          ? zh
            ? '躺下'
            : 'Lie down'
          : target.type === 'press' && portable(target.item)
            ? text('Pick up')
            : undefined,
      operate:
        target.type === 'stand' && operate
          ? operate.type === 'switch'
            ? text(operate.on ? 'Turn off' : 'Turn on')
            : press
          : undefined,
      label: target.type === 'stand' ? '' : target.item.name || target.item.asset.name,
    }
  }
  if (target.type === 'wall')
    return { verb: text(target.entering ? 'Enter house' : 'Leave house'), label: '' }
  if (target.type === 'elevator') {
    return {
      label: text(target.action === 'open-door' ? 'door button' : 'elevator button'),
      verb: text('press'),
    }
  }

  const node = useScene.getState().nodes[target.id]
  if (target.type === 'window') {
    if (node?.type !== 'window') return null
    const isOpen = getDisplayedWindowValue(target.id, node.operationState) > 0
    return { label: node.name || text('window'), verb: text(isOpen ? 'close' : 'open') }
  }

  if (node?.type !== 'door') return null
  const isOpen = isOperationDoorType(node.doorType)
    ? getDisplayedDoorValue(target.id, 'operationState', node.operationState) > 0
    : getDisplayedDoorValue(target.id, 'swingAngle', node.swingAngle) > 0
  return { label: node.name || text('door'), verb: text(isOpen ? 'close' : 'open') }
}

function resolveElevatorButtonTarget(object: Object3D): ElevatorButtonTarget | null {
  let current: Object3D | null = object

  while (current) {
    const candidate = (
      current.userData as {
        elevatorButton?: {
          action?: unknown
          disabled?: unknown
          elevatorId?: unknown
          kind?: unknown
          levelId?: unknown
        }
      }
    ).elevatorButton

    if (candidate?.disabled === true) {
      return null
    }

    if (typeof candidate?.elevatorId === 'string' && candidate.kind === 'cab') {
      const action = candidate.action === 'open-door' ? 'open-door' : 'request-level'
      if (action === 'open-door') {
        return {
          action,
          buttonKind: candidate.kind,
          elevatorId: candidate.elevatorId as AnyNodeId,
        }
      }
    }

    if (
      typeof candidate?.elevatorId === 'string' &&
      typeof candidate.levelId === 'string' &&
      (candidate.kind === 'cab' || candidate.kind === 'landing')
    ) {
      return {
        action: 'request-level',
        buttonKind: candidate.kind,
        elevatorId: candidate.elevatorId as AnyNodeId,
        levelId: candidate.levelId as AnyNodeId,
      }
    }

    current = current.parent
  }

  return null
}

function getInteractableTargetKey(target: FirstPersonInteractableTarget | null) {
  if (!target) return null
  return target.type === 'elevator'
    ? `${target.type}:${target.id}:${target.levelId}`
    : `${target.type}:${target.id}`
}

function isDynamicElevatorCollider(kind: ElevatorColliderKind) {
  return kind.startsWith('cab-') || kind.startsWith('landing-door')
}

function isInsideElevatorCab(
  elevator: ElevatorNode,
  runtime: NonNullable<ReturnType<typeof useInteractive.getState>['elevators'][AnyNodeId]>,
  localEyePosition: Vector3,
) {
  const halfWidth = getElevatorCabWidth(elevator) / 2 - ELEVATOR_RIDE_HORIZONTAL_PADDING
  const halfDepth = getElevatorCabDepth(elevator) / 2 - ELEVATOR_RIDE_HORIZONTAL_PADDING
  const cabCenterZ = getElevatorCabCenterZ(elevator)
  const cabHeight = Math.max(elevator.cabHeight, 1.4)

  return (
    Math.abs(localEyePosition.x) <= Math.max(halfWidth, 0.24) &&
    Math.abs(localEyePosition.z - cabCenterZ) <= Math.max(halfDepth, 0.24) &&
    localEyePosition.y >= runtime.carY + 0.35 &&
    localEyePosition.y <= runtime.carY + cabHeight + 0.7
  )
}

function createElevatorColliderMesh(
  elevatorId: AnyNodeId,
  kind: ElevatorColliderKind,
  size: [number, number, number],
  localPosition: [number, number, number],
  userData: Partial<ElevatorColliderUserData> = {},
) {
  const geometry = new BoxGeometry(size[0], size[1], size[2])

  const bvhGeometry = geometry as typeof geometry & {
    computeBoundsTree?: typeof computeBoundsTree
    disposeBoundsTree?: typeof disposeBoundsTree
  }
  ;(bvhGeometry as any).computeBoundsTree = computeBoundsTree
  ;(bvhGeometry as any).disposeBoundsTree = disposeBoundsTree
  bvhGeometry.computeBoundsTree?.({
    maxLeafSize: 12,
    strategy: 0,
  } as never)
  bvhGeometry.computeBoundingBox()

  const mesh = new Mesh(bvhGeometry, elevatorColliderMaterial) as unknown as ElevatorColliderMesh
  mesh.raycast = acceleratedRaycast
  mesh.matrixAutoUpdate = false
  mesh.visible = true
  mesh.userData = {
    ...userData,
    dynamic: isDynamicElevatorCollider(kind),
    elevatorId,
    excludeCollisionCheck: false,
    excludeFloatHit: false,
    friction: 0.8,
    kind,
    localPosition,
    matrixInitialized: false,
    restitution: 0.03,
    type: 'ELEVATOR_COLLIDER',
  }
  return mesh
}

function buildElevatorColliderMeshes(): ElevatorColliderMesh[] {
  const nodes = useScene.getState().nodes
  const meshes: ElevatorColliderMesh[] = []

  for (const elevatorId of sceneRegistry.byType.elevator!) {
    const typedElevatorId = elevatorId as AnyNodeId
    const node = nodes[typedElevatorId]
    if (node?.type !== 'elevator' || node.visible === false) continue

    const { entries, shaftBaseY, shaftTopY, totalHeight } = resolveElevatorLevels(node, nodes)
    const cabWidth = getElevatorCabWidth(node)
    const cabDepth = getElevatorCabDepth(node)
    const shaftWidth = getElevatorShaftWidth(node, cabWidth)
    const shaftDepth = getElevatorShaftDepth(node, cabDepth)
    const cabHeight = Math.max(node.cabHeight, 1.4)
    const doorWidth = Math.min(Math.max(node.doorWidth, 0.45), cabWidth - 0.18, shaftWidth - 0.18)
    const doorHeight = Math.min(Math.max(node.doorHeight, 1.2), cabHeight - 0.1)
    const doorStyle = getResolvedElevatorDoorStyle(node.doorStyle)
    const shaftHeight = Math.max(totalHeight, cabHeight + 0.3)
    const wallThickness = getElevatorShaftWallThickness(node)
    const cabFloorWidth = Math.max(cabWidth - ELEVATOR_COLLIDER_HORIZONTAL_PADDING * 2, 0.48)
    const cabFloorDepth = Math.max(cabDepth - ELEVATOR_COLLIDER_HORIZONTAL_PADDING * 2, 0.48)
    const frontWallZ = -shaftDepth / 2 - wallThickness / 2
    const frontZ = frontWallZ - wallThickness / 2 - 0.018
    const cabCenterZ = -shaftDepth / 2 + cabDepth / 2
    const leafWidth = getElevatorDoorLeafWidth(doorWidth, doorStyle)
    const doorLeafSides = getElevatorDoorLeafSides(doorStyle)
    const resolvedShaftTopY = Math.max(shaftTopY, shaftBaseY + shaftHeight)

    meshes.push(
      createElevatorColliderMesh(
        typedElevatorId,
        'shaft-back',
        [shaftWidth + wallThickness * 2, shaftHeight, wallThickness],
        [0, shaftBaseY + shaftHeight / 2, shaftDepth / 2 + wallThickness / 2],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'shaft-left',
        [wallThickness, shaftHeight, shaftDepth + wallThickness * 2],
        [-shaftWidth / 2 - wallThickness / 2, shaftBaseY + shaftHeight / 2, 0],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'shaft-right',
        [wallThickness, shaftHeight, shaftDepth + wallThickness * 2],
        [shaftWidth / 2 + wallThickness / 2, shaftBaseY + shaftHeight / 2, 0],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'shaft-top',
        [shaftWidth + wallThickness * 2, wallThickness, shaftDepth + wallThickness * 2],
        [0, shaftBaseY + shaftHeight - wallThickness / 2, 0],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-floor',
        [cabFloorWidth, ELEVATOR_COLLIDER_FLOOR_THICKNESS, cabFloorDepth],
        [0, ELEVATOR_COLLIDER_FLOOR_THICKNESS / 2, cabCenterZ],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-ceiling',
        [cabWidth, wallThickness, cabDepth],
        [0, cabHeight - wallThickness / 2, cabCenterZ],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-back',
        [cabWidth, cabHeight, wallThickness],
        [0, cabHeight / 2, cabCenterZ + cabDepth / 2 - wallThickness / 2],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-left',
        [wallThickness, cabHeight, cabDepth],
        [-cabWidth / 2 + wallThickness / 2, cabHeight / 2, cabCenterZ],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-right',
        [wallThickness, cabHeight, cabDepth],
        [cabWidth / 2 - wallThickness / 2, cabHeight / 2, cabCenterZ],
      ),
      createElevatorColliderMesh(
        typedElevatorId,
        'cab-door-gate',
        [doorWidth, doorHeight, ELEVATOR_COLLIDER_DOOR_DEPTH],
        [0, doorHeight / 2, frontZ],
        { doorWidth },
      ),
      ...doorLeafSides.map((side) =>
        createElevatorColliderMesh(
          typedElevatorId,
          side === 'left' ? 'cab-door-left' : 'cab-door-right',
          [leafWidth, doorHeight, ELEVATOR_COLLIDER_DOOR_DEPTH],
          [0, doorHeight / 2, frontZ],
          { doorWidth, side },
        ),
      ),
    )

    const entrySpans = entries.map((entry, index) => {
      const nextEntry = entries[index + 1]
      return {
        entry,
        levelTopY: Math.max(nextEntry?.baseY ?? resolvedShaftTopY, entry.baseY + doorHeight + 0.24),
      }
    })

    for (const { entry, levelTopY } of entrySpans) {
      const wallDepth = wallThickness
      const levelHeight = Math.max(levelTopY - entry.baseY, doorHeight + 0.24)
      const jambWidth = Math.max((shaftWidth - doorWidth) / 2, 0.08)
      const jambCenterOffset = doorWidth / 2 + jambWidth / 2
      const headerHeight = Math.max(levelHeight - doorHeight, 0.14)

      meshes.push(
        createElevatorColliderMesh(
          typedElevatorId,
          'shaft-front-left',
          [jambWidth, levelHeight, wallDepth],
          [-jambCenterOffset, entry.baseY + levelHeight / 2, frontWallZ],
        ),
        createElevatorColliderMesh(
          typedElevatorId,
          'shaft-front-right',
          [jambWidth, levelHeight, wallDepth],
          [jambCenterOffset, entry.baseY + levelHeight / 2, frontWallZ],
        ),
        createElevatorColliderMesh(
          typedElevatorId,
          'shaft-front-header',
          [shaftWidth, headerHeight, wallDepth],
          [0, entry.baseY + doorHeight + headerHeight / 2, frontWallZ],
        ),
        createElevatorColliderMesh(
          typedElevatorId,
          'landing-door-gate',
          [doorWidth, doorHeight, ELEVATOR_COLLIDER_DOOR_DEPTH],
          [0, entry.baseY + doorHeight / 2, frontZ - 0.02],
          { doorWidth, levelId: entry.id },
        ),
        ...doorLeafSides.map((side) =>
          createElevatorColliderMesh(
            typedElevatorId,
            side === 'left' ? 'landing-door-left' : 'landing-door-right',
            [leafWidth, doorHeight, ELEVATOR_COLLIDER_DOOR_DEPTH],
            [0, entry.baseY + doorHeight / 2, frontZ - 0.02],
            { doorWidth, levelId: entry.id, side },
          ),
        ),
      )
    }
  }

  return meshes
}

function disposeElevatorColliderMeshes(meshes: ElevatorColliderMesh[]) {
  for (const mesh of meshes) {
    const geometry = mesh.geometry as typeof mesh.geometry & {
      disposeBoundsTree?: typeof disposeBoundsTree
    }
    geometry.disposeBoundsTree?.()
    geometry.dispose()
  }
}

const resolvePlacedSpawnNode = (
  nodes: ReturnType<typeof useScene.getState>['nodes'],
  _levelId: string | null,
) => {
  const candidates = Object.values(nodes).filter((node) => node.type === 'spawn')
  if (candidates.length === 0) return null

  return [...candidates].sort((a, b) => a.id.localeCompare(b.id))[0] ?? null
}

export function currentWalkthroughView() {
  const source = currentViewportSource()
  return source ? cameraView(source.camera) : null
}

export function finishPhoneWalkthrough(pose: WalkthroughPose) {
  const source = currentViewportSource()
  if (source?.controls) resumeOrbit(source.controls, pose)
}

export const FirstPersonControls = () => {
  const { camera, gl, size, get, setEvents } = useThree()
  // Walk input uses DOM listeners and its own probes. Suspend scene picking for
  // the entire session, including cursor pauses and switches between views.
  useLayoutEffect(() => {
    const { events } = get()
    const enabled = events.enabled
    events.handlers?.onPointerLeave?.(new PointerEvent('pointerleave'))
    setEvents({ enabled: false })
    const viewer = useViewer.getState()
    viewer.setHoveredId(null)
    viewer.outliner.hoveredObjects.length = 0
    viewer.outliner.selectedObjects.length = 0
    return () => setEvents({ enabled })
  }, [get, setEvents])
  const selectedLevelId = useViewer((state) => state.selection.levelId)
  const placedSpawnNode = useScene((state) => resolvePlacedSpawnNode(state.nodes, selectedLevelId))
  const isDroneMode = useEditor((state) => state.firstPersonMovementMode === 'drone')
  const controllerRef = useRef<BVHEcctrlApi | null>(null)
  const { index, follow, seated, entryView } = useWalker()
  const capture = useEditor((s) => s.isCaptureMode)
  const suspended = useViewer((s) => s.walkthroughSuspended)
  const take = useWalkTake((s) => s.phase)
  const exporting = take === 'exporting'
  const reviewing = exporting || take === 'review'
  useEffect(() => bindTakeSurface(camera, gl.domElement), [camera, gl])
  // Pose openings before the door/window systems and read pixels after the viewer draw.
  useFrame(prepareTakeFrame, -2)
  useFrame(() => applyTakeFrame(camera), 9)
  useFrame(finishTakeFrame, 101)
  const view = isDroneMode ? 'drone' : follow && !capture ? 'follow' : 'eye'
  const showActor = view === 'follow'
  const body = cast[index]!
  const props = useMemo(propSession, [])
  const seat = useRef<ReturnType<typeof sitMotion> | null>(null)
  const [rising, setRising] = useState(false)
  const sitting = (seated || rising) && !capture
  useLayoutEffect(() => () => props.reset(), [props])
  const standingDrop = capture ? 0 : 1.8 - body.height
  const standingCapsule = useMemo<typeof STAND_CAPSULE>(
    () => [STAND_CAPSULE[0], STAND_CAPSULE[1] - standingDrop, 4, 8],
    [standingDrop],
  )
  const movementInputRef = useRef<MovementInput>({ ...inactiveMovementInput })
  const hadPointerLockRef = useRef(false)
  const pointerCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const look = useMemo(walkLook, [])
  const mouse = useMemo(gimbal, [])
  const wheel = useMemo(wheelLift, [])
  const shoulderArm = useMemo(followCameraArm, [])
  const entry = useRef<ReturnType<typeof walkEntry> | null>(null)
  const needsPlacement = useRef(false)
  const changedSeat = useRef(false)
  const portrait = viewAspect(camera) < 0.8
  const armScale =
    body.scale *
    ('getEffectiveFOV' in camera
      ? Math.max(1, 0.48 / Math.tan((camera.getEffectiveFOV() * Math.PI) / 360))
      : 1)
  const interactableTargetRef = useRef<FirstPersonInteractableTarget | null>(null)
  const hudLabelFrameRef = useRef(HUD_LABEL_SAMPLE_FRAMES - 1)
  const crouchKeyRef = useRef(false)
  const pendingJump = useRef(false)
  const droneAscendKeyRef = useRef(false)
  const droneSlowKeyRef = useRef(false)
  const droneDescendKeyRef = useRef(false)
  const droneVelocityRef = useRef(new Vector3())
  const suspendRef = useRef(false)
  const eyeOffsetRef = useRef(CAMERA_EYE_OFFSET)
  const [crouched, setCrouched] = useState(false)
  const capsule = crouched ? CROUCH_CAPSULE : standingCapsule
  const floatHeight = crouched ? CROUCH_FLOAT_HEIGHT : STAND_FLOAT_HEIGHT
  const centerHeight = stanceHeight(capsule, floatHeight)
  const previousHeight = useRef(centerHeight)
  useLayoutEffect(() => {
    const shift = centerHeight - previousHeight.current
    previousHeight.current = centerHeight
    const controller = controllerRef.current
    if (!shift || !controller?.group || !controller.grounded) return
    // Resize about the feet in the same commit as the model, before the next physics step.
    controller.group.position.y += shift
    eyeOffsetRef.current -= shift
  }, [centerHeight])
  const [hasWalker, setHasWalker] = useState(!isDroneMode)
  useEffect(() => {
    if (!isDroneMode) setHasWalker(true)
  }, [isDroneMode])
  useEffect(() => {
    if (capture) setCrouched(false)
  }, [capture])
  // A remount while entering the viewer must not clear the phone's starting view.
  useEffect(
    () => () => {
      if (!useEditor.getState().isFirstPersonMode)
        useWalker.setState({ seated: false, follow: false, entryView: null, controlsHidden: false })
    },
    [],
  )
  const captureShutterHold = useEditor((state) => state.captureShutterHold)
  const [isElevatorRideLocked, setIsElevatorRideLocked] = useState(false)
  const ridingElevatorRef = useRef<{
    elevatorId: AnyNodeId
    localControllerY: number | null
    previousCarY: number
  } | null>(null)
  const rideLockedRef = useRef(false)
  const worldRef = useRef<FirstPersonColliderWorld | null>(null)
  const elevatorColliderMeshesRef = useRef<ElevatorColliderMesh[]>([])
  const [world, setWorld] = useState<FirstPersonColliderWorld | null>(null)
  const [elevatorColliderMeshes, setElevatorColliderMeshes] = useState<ElevatorColliderMesh[]>([])
  const [controllerStart, setControllerStart] = useState<[number, number, number] | null>(null)

  useLayoutEffect(() => {
    if (entryView) applyCameraView(camera, entryView)
  }, [camera, entryView])

  // Fullscreen can finish resizing after the phone has mounted its camera.
  // Keep the world height of the shot without reapplying the starting pose.
  useLayoutEffect(() => {
    if (entryView?.projection !== 'orthographic' || !('top' in camera) || !size.height) return
    camera.zoom = size.height / entryView.height
    camera.updateProjectionMatrix()
  }, [camera, entryView, size.height])

  useEffect(() => {
    useFirstPersonHud.getState().reset()
    return () => useFirstPersonHud.getState().reset()
  }, [])

  const replaceColliderWorld = useCallback((nextWorld: FirstPersonColliderWorld | null) => {
    worldRef.current?.dispose()
    worldRef.current = nextWorld
    setWorld(nextWorld)
  }, [])

  const replaceElevatorColliderMeshes = useCallback((nextMeshes: ElevatorColliderMesh[]) => {
    disposeElevatorColliderMeshes(elevatorColliderMeshesRef.current)
    elevatorColliderMeshesRef.current = nextMeshes
    setElevatorColliderMeshes(nextMeshes)
  }, [])

  const rebuildColliderWorld = useCallback(() => {
    replaceColliderWorld(buildFirstPersonColliderWorldFromRegistry(props.held?.id))
    replaceElevatorColliderMeshes(buildElevatorColliderMeshes())
  }, [replaceColliderWorld, replaceElevatorColliderMeshes, props])

  const setElevatorRideLocked = useCallback((locked: boolean) => {
    if (rideLockedRef.current === locked) return
    rideLockedRef.current = locked
    setIsElevatorRideLocked(locked)
  }, [])

  const setControllerApi = useCallback(
    (api: BVHEcctrlApi | null) => {
      controllerRef.current = api
      if (api) {
        api.setMovement(movementInputRef.current)
        if (api.model) api.model.rotation.y = look.yaw + Math.PI
      }
    },
    [look],
  )

  const resolveInteractableDoorId = useCallback((): AnyNodeId | null => {
    const nodes = useScene.getState().nodes
    camera.updateMatrixWorld(true)
    doorInteractionRaycaster.setFromCamera(centerScreenPoint, camera)

    let closestDoorId: AnyNodeId | null = null
    let closestDistance = DOOR_INTERACTION_DISTANCE

    for (const doorId of sceneRegistry.byType.door!) {
      const node = nodes[doorId as AnyNodeId]
      if (node?.type !== 'door') continue
      if (node.openingKind === 'opening') continue
      if (node.segments.every((segment) => segment.type === 'empty')) continue

      const object = sceneRegistry.nodes.get(doorId)
      if (!object) continue

      object.updateWorldMatrix(true, true)

      const placementHit = doorInteractionRaycaster
        .intersectObject(object, true)
        .find((intersection) => intersection.distance <= DOOR_INTERACTION_DISTANCE)
      if (placementHit && placementHit.distance < closestDistance) {
        closestDoorId = doorId as AnyNodeId
        closestDistance = placementHit.distance
      }

      const leafW = node.width - 2 * node.frameThickness
      const leafH = node.height - node.frameThickness
      if (leafW <= 0 || leafH <= 0) continue

      const leafCenterY = -node.frameThickness / 2

      if (isOperationDoorType(node.doorType)) {
        doorOpeningMatrix
          .copy(object.matrixWorld)
          .multiply(new Matrix4().makeTranslation(0, leafCenterY, 0))
        doorOpeningInverseMatrix.copy(doorOpeningMatrix).invert()
        doorOpeningBox.min.set(-leafW / 2, -leafH / 2, -DOOR_LEAF_INTERACTION_DEPTH / 2)
        doorOpeningBox.max.set(leafW / 2, leafH / 2, DOOR_LEAF_INTERACTION_DEPTH / 2)
        doorOpeningLocalRay
          .copy(doorInteractionRaycaster.ray)
          .applyMatrix4(doorOpeningInverseMatrix)

        const localOpeningHit = doorOpeningLocalRay.intersectBox(
          doorOpeningBox,
          doorOpeningLocalHit,
        )
        if (!localOpeningHit) continue

        doorOpeningWorldHit.copy(localOpeningHit).applyMatrix4(doorOpeningMatrix)
        const openingHitDistance = doorOpeningWorldHit.distanceTo(
          doorInteractionRaycaster.ray.origin,
        )

        if (
          openingHitDistance <= DOOR_INTERACTION_DISTANCE &&
          openingHitDistance < closestDistance
        ) {
          closestDoorId = doorId as AnyNodeId
          closestDistance = openingHitDistance
        }
        continue
      }

      const hingeX = node.hingesSide === 'right' ? leafW / 2 : -leafW / 2
      const swingDirectionSign = node.swingDirection === 'inward' ? 1 : -1
      const hingeDirectionSign = node.hingesSide === 'right' ? 1 : -1
      const currentSwingAngle =
        useInteractive.getState().doors[doorId as AnyNodeId]?.swingAngle ?? node.swingAngle ?? 0
      const clampedSwingAngle = Math.max(0, Math.min(DOOR_SWING_OPEN_ANGLE, currentSwingAngle))
      const leafSwingRotation = clampedSwingAngle * swingDirectionSign * hingeDirectionSign

      doorLeafMatrix
        .copy(object.matrixWorld)
        .multiply(new Matrix4().makeTranslation(hingeX, 0, 0))
        .multiply(new Matrix4().makeRotationY(leafSwingRotation))
        .multiply(new Matrix4().makeTranslation(-hingeX, leafCenterY, 0))
      doorLeafInverseMatrix.copy(doorLeafMatrix).invert()
      doorLeafBox.min.set(-leafW / 2, -leafH / 2, -DOOR_LEAF_INTERACTION_DEPTH / 2)
      doorLeafBox.max.set(leafW / 2, leafH / 2, DOOR_LEAF_INTERACTION_DEPTH / 2)
      doorLeafLocalRay.copy(doorInteractionRaycaster.ray).applyMatrix4(doorLeafInverseMatrix)

      const localHit = doorLeafLocalRay.intersectBox(doorLeafBox, doorLeafLocalHit)
      if (!localHit) continue

      doorLeafWorldHit.copy(localHit).applyMatrix4(doorLeafMatrix)
      const hitDistance = doorLeafWorldHit.distanceTo(doorInteractionRaycaster.ray.origin)

      if (hitDistance <= DOOR_INTERACTION_DISTANCE && hitDistance < closestDistance) {
        closestDoorId = doorId as AnyNodeId
        closestDistance = hitDistance
      }
    }

    return closestDoorId
  }, [camera])

  const resolveInteractableWindowId = useCallback((): AnyNodeId | null => {
    const nodes = useScene.getState().nodes
    camera.updateMatrixWorld(true)
    windowInteractionRaycaster.setFromCamera(centerScreenPoint, camera)

    let closestWindowId: AnyNodeId | null = null
    let closestDistance = DOOR_INTERACTION_DISTANCE

    for (const windowId of sceneRegistry.byType.window!) {
      const node = nodes[windowId as AnyNodeId]
      if (node?.type !== 'window') continue
      if (node.openingKind === 'opening') continue
      if (!isOperableWindowType(node.windowType)) continue

      const object = sceneRegistry.nodes.get(windowId)
      if (!object) continue

      const hit = windowInteractionRaycaster
        .intersectObject(object, true)
        .find((intersection) => intersection.distance <= DOOR_INTERACTION_DISTANCE)
      if (!(hit && hit.distance < closestDistance)) continue

      closestWindowId = windowId as AnyNodeId
      closestDistance = hit.distance
    }

    return closestWindowId
  }, [camera])

  const resolveInteractableElevatorTarget =
    useCallback((): FirstPersonInteractableTarget | null => {
      const nodes = useScene.getState().nodes
      camera.updateMatrixWorld(true)
      elevatorInteractionRaycaster.setFromCamera(centerScreenPoint, camera)

      let closestTarget: FirstPersonInteractableTarget | null = null
      let closestDistance = DOOR_INTERACTION_DISTANCE

      for (const elevatorId of sceneRegistry.byType.elevator!) {
        const typedElevatorId = elevatorId as AnyNodeId
        const node = nodes[typedElevatorId]
        if (node?.type !== 'elevator') continue

        const object = sceneRegistry.nodes.get(typedElevatorId)
        if (!object) continue

        const runtime = useInteractive.getState().elevators[typedElevatorId]
        object.updateWorldMatrix(true, true)
        if (runtime) {
          elevatorLocalEyePosition.copy(camera.position)
          object.worldToLocal(elevatorLocalEyePosition)
        }
        const canUseCabButtons =
          runtime && isInsideElevatorCab(node, runtime, elevatorLocalEyePosition)

        const intersections = elevatorInteractionRaycaster.intersectObject(object, true)
        for (const intersection of intersections) {
          if (intersection.distance > closestDistance) continue

          const target = resolveElevatorButtonTarget(intersection.object)
          if (!target || target.elevatorId !== elevatorId) continue
          if (target.action === 'request-level') {
            if (!target.levelId || nodes[target.levelId]?.type !== 'level') continue
          }
          if (target.buttonKind === 'cab' && !canUseCabButtons) continue

          closestTarget = {
            action: target.action,
            buttonKind: target.buttonKind,
            id: target.elevatorId,
            levelId: target.levelId,
            type: 'elevator',
          }
          closestDistance = intersection.distance
        }
      }

      return closestTarget
    }, [camera])

  const spaces = useMemo(() => navigationSpaces(() => useEditor.getState().spaces), [])
  const proximityCheck = useRef(0)
  const aim = useMemo(() => {
    const ray = new Raycaster()
    ray.layers.enableAll()
    return ray
  }, [])
  const seatedTarget = useRef<PropAction | undefined>(undefined)
  const findSeatedTarget = useCallback(() => {
    const rest = seat.current
    const position = controllerRef.current?.group?.position
    if (!world || !rest || !position || rest.lying || rest.recline > 0 || rest.progress !== 1)
      return
    return nearbyAction(
      world.meshes,
      position,
      position.y - centerHeight + 9.81 / 1200,
      rest.facing - Math.PI,
      undefined,
      body.scale,
      aim,
      true,
    )
  }, [world, centerHeight, body.scale, aim])
  const findProp = useCallback((): PropAction | undefined => {
    const controller = controllerRef.current
    if (!controller?.group || !world || capture || rideLockedRef.current) return
    if (props.gesture) return
    if (seat.current)
      return seated &&
        seat.current.progress === 1 &&
        seat.current.recline === (seat.current.lying ? 1 : 0)
        ? { ...seat.current.action, type: 'stand' }
        : undefined
    if (!controller.grounded || crouched || crouchKeyRef.current || pendingJump.current) return
    const center = controller.group.position
    return nearbyAction(
      world.meshes,
      center,
      center.y - centerHeight + 9.81 / 1200,
      look.yaw,
      props.held,
      body.scale,
      aim,
    )
  }, [capture, centerHeight, crouched, look, props, seated, world, body.scale, aim])
  const findPassage = useCallback(() => {
    const controller = controllerRef.current
    if (
      !controller?.group ||
      !controller.grounded ||
      !showActor ||
      !world ||
      sitting ||
      props.gesture ||
      crouched ||
      rideLockedRef.current ||
      useWalker.getState().controlsHidden
    )
      return
    return wallPassage(
      Object.values(spaces()),
      world.meshes,
      controller.group.position,
      look.yaw,
      centerHeight,
      body.height,
    )
  }, [spaces, world, look, showActor, sitting, crouched, centerHeight, body.height, props])
  const resolveInteractableTarget = useCallback((): FirstPersonInteractableTarget | null => {
    const elevatorTarget = resolveInteractableElevatorTarget()
    if (elevatorTarget) return elevatorTarget

    const doorId = resolveInteractableDoorId()
    if (doorId) return { id: doorId, type: 'door' }

    const windowId = resolveInteractableWindowId()
    if (windowId) return { id: windowId, type: 'window' }

    return null
  }, [resolveInteractableDoorId, resolveInteractableElevatorTarget, resolveInteractableWindowId])

  const toggleInteractableTarget = useCallback(
    (command: 'use' | 'alternate' | 'operate' = 'use') => {
      // Drone is a camera, not an avatar: the click that re-acquires pointer lock
      // must not swing a door open under the shot being framed. (In capture
      // mode's walk camera the CLICK path is gated on pointer release — there a
      // locked-pointer click is the shutter — but E/R still open doors, so the
      // photographer can stage the shot.)
      if (isDroneMode || ['review', 'exporting'].includes(useWalkTake.getState().phase)) return
      if (props.gesture || ((seat.current || props.held) && !interactableTargetRef.current)) return
      const target = interactableTargetRef.current ?? resolveInteractableTarget()
      if (!target || (command !== 'use' && !('item' in target))) return
      if ('item' in target) {
        let fresh = findProp()
        const controller = controllerRef.current
        if (!controller?.group || fresh?.id !== target.id || fresh.type !== target.type) return
        const rest = seat.current
        if (command === 'operate') {
          if (fresh.type !== 'stand') return
          const next = findSeatedTarget()
          if (
            !next ||
            next.id !== seatedTarget.current?.id ||
            (next.type !== 'press' && next.type !== 'switch')
          )
            return
          fresh = next
        }
        if (command === 'alternate' && fresh.type === 'press' && portable(fresh.item))
          fresh = { ...fresh, type: 'pickup' }
        else if (
          command === 'alternate' &&
          !(fresh.type === 'stand' && rest?.action.seat.lounge && !rest.lying)
        )
          return
        if (fresh.type === 'closer') return
        if (fresh.type === 'stand' && rest && (rest.lying || command === 'alternate')) {
          rest.lying = !rest.lying
        } else if (fresh.type === 'seat' || fresh.type === 'stand') {
          sendPad({ type: 'stop' })
          controller.resetLinVel()
          changedSeat.current = true
          if (fresh.type === 'seat') {
            const start = controller.group.position
            seat.current = sitMotion(
              fresh,
              start,
              controller.model?.rotation.y ?? look.yaw + Math.PI,
              start.y - centerHeight + 9.81 / 1200,
              body.scale,
            )
          } else setRising(true)
          useWalker.setState({ seated: fresh.type === 'seat' })
        } else if (fresh.type === 'replace') {
          props.use(fresh)
          rebuildColliderWorld()
        } else {
          sendPad({ type: 'stop' })
          controller.resetLinVel()
          props.start(fresh)
        }
        interactableTargetRef.current = null
        useFirstPersonHud.getState().setHud({ interact: null })
        proximityCheck.current = 0
        return
      }
      if (target.type === 'wall') {
        const passage = findPassage()
        const controller = controllerRef.current
        if (!controller?.group || passage?.id !== target.id || passage.entering !== target.entering)
          return
        controller.group.position.copy(passage.end)
        controller.resetLinVel()
        entry.current = null
        interactableTargetRef.current = null
        useFirstPersonHud.getState().setHud({ interact: null })
        return
      }

      if (target.type === 'elevator') {
        if (target.buttonKind === 'cab') {
          const state = useInteractive.getState().elevators[target.id]
          if (state) {
            ridingElevatorRef.current = {
              elevatorId: target.id,
              localControllerY: null,
              previousCarY: state.carY,
            }
          }
        }
        if (target.action === 'open-door') {
          openElevatorDoor(target.id)
          return
        }
        if (target.levelId) {
          const targetElevatorId =
            target.buttonKind === 'landing'
              ? resolveElevatorDispatchTarget({
                  elevators: useInteractive.getState().elevators,
                  levelId: target.levelId,
                  nodes: useScene.getState().nodes,
                  requestedElevatorId: target.id,
                })
              : target.id
          requestElevatorLevel(targetElevatorId, target.levelId)
        }
        return
      }

      if (target.type === 'window') {
        const node = useScene.getState().nodes[target.id]
        if (
          node?.type !== 'window' ||
          node.openingKind === 'opening' ||
          !isOperableWindowType(node.windowType)
        ) {
          return
        }

        toggleWindowOpenState(target.id, { persist: false })
        return
      }

      const doorId = target.id

      const node = useScene.getState().nodes[doorId]
      if (node?.type !== 'door' || node.openingKind === 'opening') return

      toggleDoorOpenState(doorId, { persist: false })
    },
    [
      isDroneMode,
      resolveInteractableTarget,
      findPassage,
      findProp,
      findSeatedTarget,
      props,
      body.scale,
      centerHeight,
      look,
      rebuildColliderWorld,
    ],
  )

  const closeInteractableTarget = useCallback(() => {
    if (isDroneMode || ['review', 'exporting'].includes(useWalkTake.getState().phase)) return

    const target = interactableTargetRef.current ?? resolveInteractableTarget()
    if (!target) return

    if ('item' in target || target.type === 'elevator' || target.type === 'wall') return

    if (target.type === 'window') {
      const node = useScene.getState().nodes[target.id]
      if (
        node?.type !== 'window' ||
        node.openingKind === 'opening' ||
        !isOperableWindowType(node.windowType)
      ) {
        return
      }

      closeWindowOpenState(target.id, { persist: false })
      return
    }

    const node = useScene.getState().nodes[target.id]
    if (node?.type !== 'door' || node.openingKind === 'opening') return

    closeDoorOpenState(target.id, { persist: false })
  }, [isDroneMode, resolveInteractableTarget])

  const placedSpawn = useMemo(() => {
    if (!placedSpawnNode) return null
    const object = sceneRegistry.nodes.get(placedSpawnNode.id)
    const floor = object
      ? object.getWorldPosition(spawnWorldPosition)
      : spawnWorldPosition.fromArray(placedSpawnNode.position)
    return [floor.x, floor.y + centerHeight, floor.z]
  }, [placedSpawnNode, centerHeight])

  useEffect(() => {
    // A drone-only session needs no BVH. Once walking, keep the controller
    // mounted so a flight detour preserves the actor and recorded bone references.
    if (hasWalker) rebuildColliderWorld()

    return () => {
      worldRef.current?.dispose()
      worldRef.current = null
      disposeElevatorColliderMeshes(elevatorColliderMeshesRef.current)
      elevatorColliderMeshesRef.current = []
      setElevatorColliderMeshes([])
      setWorld(null)
    }
  }, [hasWalker, rebuildColliderWorld])

  useEffect(() => {
    if (!hasWalker) return
    emitter.on('door:animation-completed', rebuildColliderWorld)
    emitter.on('window:animation-completed', rebuildColliderWorld)
    return () => {
      emitter.off('door:animation-completed', rebuildColliderWorld)
      emitter.off('window:animation-completed', rebuildColliderWorld)
    }
  }, [hasWalker, rebuildColliderWorld])

  useLayoutEffect(() => {
    mouse.clear()
    wheel.clear()
    if (!capture) {
      const actor = controllerRef.current?.group?.position
      const level = selectedLevelId && sceneRegistry.nodes.get(selectedLevelId)
      const floor = level ? level.getWorldPosition(new Vector3()).y : 0
      frameWalkthrough(camera, view, floor, actor, useWalker.getState().orbitTarget)
      useWalker.setState({ orbitTarget: undefined })
      suspendRef.current = false
      useViewer.getState().setWalkthroughSuspended(false)
    }
    look.fromCamera(camera)
    droneVelocityRef.current.set(0, 0, 0)
    controllerRef.current?.resetLinVel()
    if (view === 'drone' || capture) {
      seat.current = null
      seatedTarget.current = undefined
      props.cancel()
      useWalker.setState({ seated: false })
      setRising(false)
      if (props.held) {
        props.use({ ...props.held, type: 'replace' })
        rebuildColliderWorld()
      }
    }
    proximityCheck.current = 0
    needsPlacement.current =
      view !== 'drone' && !seat.current && (capture || !controllerRef.current?.group)
    entry.current = capture && needsPlacement.current ? walkEntry(camera.position) : null
    changedSeat.current = false
    interactableTargetRef.current = null
    useFirstPersonHud.getState().reset()
  }, [camera, look, mouse, wheel, view, capture, props, rebuildColliderWorld, selectedLevelId])

  useLayoutEffect(() => {
    if (!world || !needsPlacement.current || view === 'drone') return
    needsPlacement.current = false
    const offset = CAMERA_EYE_OFFSET - standingDrop / 2
    const start = walkStart(camera, world, centerHeight, offset, null)
    if (!capture) {
      camera.position.copy(start)
      camera.position.y += offset
      camera.updateMatrixWorld(true)
    }
    const controller = controllerRef.current
    if (controller?.group) controller.group.position.copy(start)
    if (controller?.model) controller.model.rotation.y = look.yaw + Math.PI
    setControllerStart(start.toArray())
  }, [camera, world, view, look, capture, centerHeight, standingDrop])

  useEffect(() => {
    const canvas = gl.domElement
    focusFirstPersonCanvas(canvas)

    const frame = window.requestAnimationFrame(() => focusFirstPersonCanvas(canvas))
    return () => window.cancelAnimationFrame(frame)
  }, [gl])

  // Cleanup releases pointer lock, so changes to the active camera must
  // not reinstall the listeners and inadvertently end the session.
  const toggleInteractableTargetRef = useRef(toggleInteractableTarget)
  useEffect(() => {
    toggleInteractableTargetRef.current = toggleInteractableTarget
  }, [toggleInteractableTarget])

  useEffect(() => {
    const canvas = gl.domElement
    if (!capture) {
      let drag: { id: number; x: number; y: number; moved: boolean } | null = null
      const cancel = () => {
        const active = drag
        drag = null
        if (active && canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id)
      }
      const down = (event: PointerEvent) => {
        if (event.pointerType === 'touch' || event.button !== 0 || drag) return
        focusFirstPersonCanvas(canvas)
        if (suspendRef.current) {
          suspendRef.current = false
          useViewer.getState().setWalkthroughSuspended(false)
          return
        }
        canvas.setPointerCapture(event.pointerId)
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
      }
      const move = (event: PointerEvent) => {
        if (!drag || drag.id !== event.pointerId) return
        if (!(event.buttons & 1) || suspendRef.current) return cancel()
        const dx = event.clientX - drag.x
        const dy = event.clientY - drag.y
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        drag.moved = true
        drag.x = event.clientX
        drag.y = event.clientY
        const scale =
          LOOK_SENSITIVITY * (isDroneMode && droneSlowKeyRef.current ? DRONE_SLOW_MULTIPLIER : 1)
        mouse.push(dx * scale, dy * scale)
      }
      const up = (event: PointerEvent) => {
        if (!drag || drag.id !== event.pointerId) return
        const click = !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4
        cancel()
        if (click && !suspendRef.current && interactableTargetRef.current?.type !== 'wall')
          toggleInteractableTargetRef.current()
      }
      const lost = (event: PointerEvent) => {
        if (drag?.id === event.pointerId) cancel()
      }
      canvas.addEventListener('pointerdown', down)
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', up)
      canvas.addEventListener('pointercancel', lost)
      canvas.addEventListener('lostpointercapture', lost)
      window.addEventListener('blur', cancel)
      return () => {
        cancel()
        canvas.removeEventListener('pointerdown', down)
        canvas.removeEventListener('pointermove', move)
        canvas.removeEventListener('pointerup', up)
        canvas.removeEventListener('pointercancel', lost)
        canvas.removeEventListener('lostpointercapture', lost)
        window.removeEventListener('blur', cancel)
        useViewer.getState().setWalkthroughSuspended(false)
      }
    }
    pointerCanvasRef.current = canvas
    const handleMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      // Shutter hold: the shot is rendering — a mouse twitch must not pan it.
      if (useEditor.getState().captureShutterHold) return

      const lookSensitivity =
        LOOK_SENSITIVITY *
        (useEditor.getState().firstPersonMovementMode === 'drone' && droneSlowKeyRef.current
          ? DRONE_SLOW_MULTIPLIER
          : 1)
      mouse.push(e.movementX * lookSensitivity, e.movementY * lookSensitivity)
    }

    const handleClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (!canvas.contains(target)) return
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.()
      }
    }

    const handlePointerLockChange = () => {
      const isLocked = document.pointerLockElement === canvas
      if (isLocked) {
        hadPointerLockRef.current = true
        suspendRef.current = false
        useViewer.getState().setWalkthroughSuspended(false)
        return
      }

      // Deliberately released (screenshot pause) — stay in first person;
      // clicking the canvas re-locks.
      if (suspendRef.current) return

      // Capture mode: Esc (the browser's own unlock — no keydown reaches us)
      // acts like P. Dropping back to orbit would throw away the framed pose,
      // which reads as a crash to anyone who never noticed P.
      if (
        hadPointerLockRef.current &&
        useEditor.getState().isCaptureMode &&
        useEditor.getState().isFirstPersonMode
      ) {
        suspendRef.current = true
        useViewer.getState().setWalkthroughSuspended(true)
        return
      }

      if (hadPointerLockRef.current && useEditor.getState().isFirstPersonMode) {
        useEditor.getState().setFirstPersonMode(false)
      }
    }

    handlePointerLockChange()
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('click', handleClick)
    document.addEventListener('pointerlockchange', handlePointerLockChange)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('click', handleClick)
      document.removeEventListener('pointerlockchange', handlePointerLockChange)
      useViewer.getState().setWalkthroughSuspended(false)
      // Effect replay can immediately reattach to the same locked canvas.
      pointerCanvasRef.current = null
      queueMicrotask(() => {
        if (pointerCanvasRef.current !== canvas && document.pointerLockElement === canvas) {
          document.exitPointerLock()
        }
      })
    }
  }, [gl, mouse, capture, isDroneMode, view])

  const hasStandingClearance = useCallback((position: Vector3) => {
    standClearanceRaycaster.set(position, standClearanceUp)
    standClearanceRaycaster.far = STAND_CLEARANCE
    const meshes: Mesh[] = []
    if (worldRef.current) meshes.push(...worldRef.current.meshes)
    for (const mesh of elevatorColliderMeshesRef.current) {
      if (mesh.visible) meshes.push(mesh)
    }
    return standClearanceRaycaster.intersectObjects(meshes, false).length === 0
  }, [])

  useEffect(() => {
    const canvas = gl.domElement

    const held = new Set<string>()

    const resetInput = () => {
      mouse.clear()
      wheel.clear()
      held.clear()
      pendingJump.current = false
      Object.assign(movementInputRef.current, inactiveMovementInput)
      controllerRef.current?.setMovement(inactiveMovementInput)
      droneVelocityRef.current.set(0, 0, 0)
      crouchKeyRef.current = false
      droneAscendKeyRef.current = false
      droneDescendKeyRef.current = false
      droneSlowKeyRef.current = false
    }
    const applyMovementKey = (event: KeyboardEvent, active: boolean) => {
      const name = movementKeys[event.code]
      if (!name) return false
      event.preventDefault()
      event.stopPropagation()
      if (name === 'jump' && !isDroneMode) {
        if (active && !event.repeat) pendingJump.current = true
        return true
      }
      if (active) held.add(event.code)
      else held.delete(event.code)
      const down = active || [...held].some((code) => movementKeys[code] === name)
      movementInputRef.current[name] = down
      controllerRef.current?.setMovement({ [name]: down })
      return true
    }

    const actorAction = (code: string) => {
      const state = useWalker.getState()
      if (code === 'KeyV') useWalker.setState({ follow: !state.follow })
      if (code === 'KeyH' && !seat.current && !props.gesture && !props.held) {
        const next = (state.index + 1) % cast.length
        const pos = controllerRef.current?.group?.position
        if (pos && cast[next]!.height > cast[state.index]!.height && !hasStandingClearance(pos))
          return
        useWalker.setState({ index: next })
      }
      if (code === 'KeyF') {
        if (useFirstPersonHud.getState().interact?.alternate)
          toggleInteractableTargetRef.current('alternate')
        else if (['seat', 'stand'].includes(interactableTargetRef.current?.type ?? ''))
          toggleInteractableTargetRef.current()
      }
      if (code === 'KeyG') toggleInteractableTargetRef.current('operate')
    }

    let expiry: ReturnType<typeof setTimeout> | undefined
    const detach = bindPad((input) => {
      if (input.type === 'controls') {
        useWalker.setState({ controlsHidden: input.hidden })
        return
      }
      if (input.type === 'stop') {
        clearTimeout(expiry)
        resetInput()
        return
      }
      if (
        (suspendRef.current && !['view', 'use', 'alternate', 'operate'].includes(input.type)) ||
        useEditor.getState().isCaptureMode ||
        ['review', 'exporting'].includes(useWalkTake.getState().phase)
      )
        return
      if (input.type === 'view') {
        const flying = input.mode === 'drone'
        if (flying !== isDroneMode) {
          resetInput()
          useEditor.getState().setFirstPersonMovementMode(flying ? 'drone' : 'walk')
        }
        useWalker.setState({ follow: input.mode === 'follow' })
        return
      }
      if (input.type === 'look') {
        look.turn(input.x, input.y)
      } else if (input.type === 'move') {
        if (!isDroneMode && (seat.current || props.gesture)) return
        const update = { joystick: { x: input.x, y: input.y }, run: input.boost }
        Object.assign(movementInputRef.current, update)
        controllerRef.current?.setMovement(update)
        crouchKeyRef.current = !isDroneMode && input.crouch
        droneAscendKeyRef.current = input.lift > 0
        droneDescendKeyRef.current = input.lift < 0
        clearTimeout(expiry)
        // While a finger is down the phone repeats its state every 160 ms.
        if (input.x || input.y || input.lift || input.crouch || input.boost)
          expiry = setTimeout(resetInput, 600)
      } else if (!isDroneMode) {
        if (input.type === 'jump' && !seat.current && !props.gesture) pendingJump.current = true
        if (input.type === 'use') toggleInteractableTargetRef.current()
        if (input.type === 'actor') actorAction('KeyH')
        if (
          input.type === 'sit' &&
          ['seat', 'stand'].includes(interactableTargetRef.current?.type ?? '')
        )
          toggleInteractableTargetRef.current()
        if (input.type === 'alternate' || input.type === 'operate')
          toggleInteractableTargetRef.current(input.type)
      }
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input,textarea,select'))
      )
        return
      if (event.metaKey || event.isComposing) return
      if (event.code !== 'Escape' && ['review', 'exporting'].includes(useWalkTake.getState().phase))
        return
      if (!useEditor.getState().isCaptureMode && !event.ctrlKey && !event.altKey) {
        const view = viewKeys[event.code as keyof typeof viewKeys]
        if (view || event.code === 'KeyU') {
          event.preventDefault()
          event.stopPropagation()
          if (event.repeat) return
          if (view) sendPad({ type: 'view', mode: view })
          else useWalker.setState((s) => ({ controlsHidden: !s.controlsHidden }))
          return
        }
      }
      if (suspendRef.current && event.code !== 'KeyP' && event.code !== 'Escape') return
      if (!isDroneMode && !useEditor.getState().isCaptureMode) {
        if (['KeyV', 'KeyH', 'KeyF', 'KeyG'].includes(event.code)) {
          event.preventDefault()
          event.stopPropagation()
          if (event.repeat) return
          actorAction(event.code)
          return
        }
        if (
          (seat.current || props.gesture) &&
          (movementKeys[event.code] || event.code === 'KeyC' || event.code.startsWith('Control'))
        ) {
          event.preventDefault()
          return
        }
      }
      if (applyMovementKey(event, true)) return

      if (event.code === 'ControlLeft' || event.code === 'ControlRight' || event.code === 'KeyC') {
        // While paused (P), crouch is frozen as-is — ⌃⇧⌘4 (clipboard
        // screenshot) must not toggle it under the user.
        held.add(event.code)
        crouchKeyRef.current = true
      } else if (event.code === 'KeyQ') {
        // Drone descend. Space (already bound to jump) and E are the matching ascend.
        event.preventDefault()
        event.stopPropagation()
        if (!suspendRef.current) droneDescendKeyRef.current = true
      } else if (event.code === 'KeyE' && isDroneMode) {
        event.preventDefault()
        event.stopPropagation()
        if (!suspendRef.current) droneAscendKeyRef.current = true
      } else if ((event.code === 'AltLeft' || event.code === 'AltRight') && isDroneMode) {
        event.preventDefault()
        event.stopPropagation()
        if (!suspendRef.current) droneSlowKeyRef.current = true
      } else if (event.code === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        // Capture mode, first Esc frees the cursor (see handlePointerLockChange
        // — while locked the browser usually unlocks without delivering the
        // keydown); with the cursor already free, Esc cancels the snapshot
        // (setCaptureMode(false) also lands the camera back on orbit).
        if (useEditor.getState().isCaptureMode) {
          if (document.pointerLockElement === canvas) {
            suspendRef.current = true
            useViewer.getState().setWalkthroughSuspended(true)
            document.exitPointerLock()
          } else {
            useEditor.getState().setCaptureMode(false)
          }
          return
        }
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock()
        }
        useEditor.getState().setFirstPersonMode(false)
      } else if (event.code === 'KeyE' || event.code === 'KeyR') {
        event.preventDefault()
        event.stopPropagation()
        if (
          !event.repeat &&
          !(
            event.code === 'KeyR' &&
            interactableTargetRef.current &&
            !['door', 'window', 'elevator'].includes(interactableTargetRef.current.type)
          )
        )
          toggleInteractableTargetRef.current()
      } else if (event.code === 'KeyT') {
        event.preventDefault()
        event.stopPropagation()
        closeInteractableTarget()
      } else if (event.code === 'KeyP') {
        if (event.repeat) return
        resetInput()
        if (!useEditor.getState().isCaptureMode) {
          event.preventDefault()
          event.stopPropagation()
          suspendRef.current = !suspendRef.current
          useViewer.getState().setWalkthroughSuspended(suspendRef.current)
          return
        }
        // P toggles a cursor pause (advertised in the HUD): frees the pointer
        // without leaving first person — e.g. for an OS screenshot, which
        // needs a movable cursor — and click or P resumes.
        event.preventDefault()
        event.stopPropagation()
        if (document.pointerLockElement === canvas) {
          suspendRef.current = true
          useViewer.getState().setWalkthroughSuspended(true)
          document.exitPointerLock()
        } else if (suspendRef.current) {
          const result = canvas.requestPointerLock?.() as Promise<void> | undefined
          if (result && typeof result.catch === 'function') result.catch(() => {})
        }
      }
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'ControlLeft' || event.code === 'ControlRight' || event.code === 'KeyC') {
        held.delete(event.code)
        crouchKeyRef.current =
          held.has('KeyC') || held.has('ControlLeft') || held.has('ControlRight')
      }
      if (event.code === 'KeyQ' && !suspendRef.current) {
        droneDescendKeyRef.current = false
      }
      if (event.code === 'KeyE' && !suspendRef.current) {
        droneAscendKeyRef.current = false
      }
      if ((event.code === 'AltLeft' || event.code === 'AltRight') && !suspendRef.current) {
        droneSlowKeyRef.current = false
      }
      applyMovementKey(event, false)
    }

    const handleWheel = (event: WheelEvent) => {
      if (
        !isDroneMode ||
        suspendRef.current ||
        event.metaKey ||
        (document.pointerLockElement !== canvas && event.target !== canvas) ||
        useEditor.getState().captureShutterHold ||
        ['review', 'exporting'].includes(useWalkTake.getState().phase)
      )
        return
      event.preventDefault()
      event.stopPropagation()
      wheel.push(event.deltaY, event.deltaMode, event.altKey)
    }
    const handleBlur = () => resetInput()
    const release = () => {
      if (document.pointerLockElement !== canvas) resetInput()
    }
    document.addEventListener('pointerlockchange', release)
    document.addEventListener('wheel', handleWheel, { capture: true, passive: false })
    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', handleBlur)
    return () => {
      document.removeEventListener('wheel', handleWheel, true)
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', handleBlur)
      detach()
      clearTimeout(expiry)
      document.removeEventListener('pointerlockchange', release)
      resetInput()
    }
  }, [closeInteractableTarget, gl, isDroneMode, look, mouse, wheel, hasStandingClearance, props])

  const syncElevatorColliderMeshes = useCallback(() => {
    const nodes = useScene.getState().nodes
    const interactive = useInteractive.getState()

    for (const mesh of elevatorColliderMeshesRef.current) {
      const { doorWidth, dynamic, elevatorId, kind, levelId, localPosition, side } = mesh.userData
      const node = nodes[elevatorId]
      const runtime = interactive.elevators[elevatorId]
      const object = sceneRegistry.nodes.get(elevatorId)
      if (!(node?.type === 'elevator' && object && node.visible !== false)) {
        mesh.visible = false
        continue
      }

      if (!dynamic && mesh.userData.matrixInitialized && mesh.visible) {
        continue
      }

      let [localX, localY, localZ] = localPosition
      const isCabCollider = kind.startsWith('cab-')
      const isDoorCollider = kind === 'landing-door-left' || kind === 'landing-door-right'
      const isCabDoorGate = kind === 'cab-door-gate'
      const isLandingDoorGate = kind === 'landing-door-gate'

      if (isCabCollider) {
        localY += runtime?.carY ?? 0
      }

      if (kind === 'cab-door-left' || kind === 'cab-door-right') {
        if (!runtime) {
          mesh.visible = false
          continue
        }
        localX = getElevatorDoorLeafX(
          side ?? 'left',
          doorWidth ?? node.doorWidth,
          runtime.doorOpen,
          node.doorStyle,
        )
        mesh.visible = true
      } else if (isCabDoorGate) {
        if (!runtime) {
          mesh.visible = false
          continue
        }
        mesh.visible = runtime.doorOpen < ELEVATOR_ENTRY_DOOR_OPEN_THRESHOLD
      } else if (isDoorCollider) {
        const doorOpen = runtime?.currentLevelId === levelId ? (runtime?.doorOpen ?? 0) : 0
        localX = getElevatorDoorLeafX(
          side ?? 'left',
          doorWidth ?? node.doorWidth,
          doorOpen,
          node.doorStyle,
        )
        mesh.visible = true
      } else if (isLandingDoorGate) {
        const doorOpen = runtime?.currentLevelId === levelId ? (runtime?.doorOpen ?? 0) : 0
        mesh.visible = doorOpen < ELEVATOR_ENTRY_DOOR_OPEN_THRESHOLD
      } else {
        mesh.visible = true
      }

      object.updateWorldMatrix(true, false)
      elevatorColliderMatrix.copy(object.matrixWorld)
      elevatorColliderMatrix.multiply(
        elevatorColliderLocalMatrix.makeTranslation(localX, localY, localZ),
      )
      mesh.matrix.copy(elevatorColliderMatrix)
      mesh.matrixWorld.copy(elevatorColliderMatrix)
      mesh.userData.matrixInitialized = true
    }
  }, [])

  useFrame((_, dt) => {
    const resting = seat.current
    const controller = controllerRef.current
    // An input may arrive between frames before React commits the animation
    // and pauses the capsule. Never advance (or discard) the seat until then.
    if (resting && sitting && controller?.group && !reviewing && !isDroneMode) {
      resting.step(dt, seated, controller.group, controller.model)
      if (seated && !showActor && resting.progress < 0.85) {
        const error = look.yaw - resting.facing - Math.PI
        look.turn(Math.atan2(Math.sin(error), Math.cos(error)) * (1 - Math.exp(-9 * dt)), 0)
        camera.quaternion.copy(look.rotation)
      }
      if (!seated && resting.progress === 0) {
        seat.current = null
        setRising(false)
      }
    }
    if (!reviewing && !isDroneMode && props.gesture && controller?.group) {
      if (props.step(dt)) rebuildColliderWorld()
      const g = props.gesture
      if (g && controller.model && !resting) {
        const d = g.target.clone().sub(controller.group.position)
        const yaw = Math.atan2(d.x, d.z) - controller.model.rotation.y
        controller.model.rotation.y +=
          Math.atan2(Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-dt * 14))
      }
    }
    if (reviewing || suspendRef.current || captureShutterHold) {
      mouse.clear()
      wheel.clear()
      return
    }
    const pan = mouse.step(dt, capture ? 'normal' : 'off')
    if (pan) look.turn(pan.x, pan.y)
    if (isDroneMode) return
    camera.quaternion.copy(look.rotation)
    syncElevatorColliderMeshes()
    if (controllerRef.current && pendingJump.current) {
      controllerRef.current.setMovement({ jump: true })
    }
  }, -1)

  const syncElevatorRide = useCallback(
    (group: Group) => {
      const nodes = useScene.getState().nodes
      const interactive = useInteractive.getState()
      const activeRide = ridingElevatorRef.current
      let nextRide: {
        cabHeight: number
        cabCenterZ: number
        carY: number
        doorOpen: number
        elevatorId: AnyNodeId
        halfDepth: number
        halfWidth: number
        object: Object3D
        phase: NonNullable<(typeof interactive.elevators)[AnyNodeId]>['phase']
      } | null = null

      const elevatorIds = activeRide
        ? [
            activeRide.elevatorId,
            ...Array.from(sceneRegistry.byType.elevator!).filter(
              (elevatorId) => elevatorId !== activeRide.elevatorId,
            ),
          ]
        : Array.from(sceneRegistry.byType.elevator!)

      for (const elevatorId of elevatorIds) {
        const typedElevatorId = elevatorId as AnyNodeId
        const node = nodes[typedElevatorId]
        if (node?.type !== 'elevator') continue

        const runtime = interactive.elevators[typedElevatorId]
        const object = sceneRegistry.nodes.get(typedElevatorId)
        if (!(runtime && object)) continue

        object.updateWorldMatrix(true, true)
        elevatorLocalEyePosition.copy(camera.position)
        object.worldToLocal(elevatorLocalEyePosition)

        const halfWidth = getElevatorCabWidth(node) / 2 - ELEVATOR_RIDE_HORIZONTAL_PADDING
        const halfDepth = getElevatorCabDepth(node) / 2 - ELEVATOR_RIDE_HORIZONTAL_PADDING
        const cabCenterZ = getElevatorCabCenterZ(node)
        const cabHeight = Math.max(node.cabHeight, 1.4)
        const insideFootprint =
          Math.abs(elevatorLocalEyePosition.x) <= Math.max(halfWidth, 0.24) &&
          Math.abs(elevatorLocalEyePosition.z - cabCenterZ) <= Math.max(halfDepth, 0.24)
        const insideCabHeight =
          elevatorLocalEyePosition.y >= runtime.carY + 0.35 &&
          elevatorLocalEyePosition.y <= runtime.carY + cabHeight + 0.7
        const continuingRide =
          activeRide?.elevatorId === typedElevatorId &&
          insideFootprint &&
          elevatorLocalEyePosition.y >= runtime.carY - 0.2 &&
          elevatorLocalEyePosition.y <= runtime.carY + cabHeight + 1.25

        if ((insideFootprint && insideCabHeight) || continuingRide) {
          nextRide = {
            cabHeight,
            cabCenterZ,
            carY: runtime.carY,
            doorOpen: runtime.doorOpen,
            elevatorId: typedElevatorId,
            halfDepth: Math.max(halfDepth, 0.24),
            halfWidth: Math.max(halfWidth, 0.24),
            object,
            phase: runtime.phase,
          }
          break
        }
      }

      if (!nextRide) {
        ridingElevatorRef.current = null
        setElevatorRideLocked(false)
        return
      }

      const previousCarY =
        activeRide?.elevatorId === nextRide.elevatorId ? activeRide.previousCarY : nextRide.carY
      const deltaY = nextRide.carY - previousCarY
      nextRide.object.updateWorldMatrix(true, true)
      elevatorLocalControllerPosition.copy(group.position)
      nextRide.object.worldToLocal(elevatorLocalControllerPosition)
      const localControllerY =
        activeRide?.elevatorId === nextRide.elevatorId && activeRide.localControllerY !== null
          ? activeRide.localControllerY
          : elevatorLocalControllerPosition.y - nextRide.carY

      if (Math.abs(deltaY) > 0.0001) {
        group.position.y += deltaY
        controllerRef.current?.resetLinVel()
      }

      const shouldLockToCab =
        nextRide.phase === 'closing' ||
        nextRide.phase === 'moving' ||
        (nextRide.phase === 'opening' && nextRide.doorOpen < ELEVATOR_ENTRY_DOOR_OPEN_THRESHOLD)
      if (shouldLockToCab) {
        elevatorLocalControllerPosition.copy(group.position)
        nextRide.object.worldToLocal(elevatorLocalControllerPosition)
        const desiredLocalY = nextRide.carY + localControllerY
        if (Math.abs(elevatorLocalControllerPosition.y - desiredLocalY) > 0.002) {
          elevatorLocalControllerPosition.y = desiredLocalY
          elevatorWorldControllerPosition.copy(elevatorLocalControllerPosition)
          nextRide.object.localToWorld(elevatorWorldControllerPosition)
          group.position.y = elevatorWorldControllerPosition.y
          controllerRef.current?.resetLinVel()
          elevatorLocalControllerPosition.copy(group.position)
          nextRide.object.worldToLocal(elevatorLocalControllerPosition)
        }

        const clampedX = Math.max(
          -nextRide.halfWidth,
          Math.min(nextRide.halfWidth, elevatorLocalControllerPosition.x),
        )
        const clampedZ = Math.max(
          nextRide.cabCenterZ - nextRide.halfDepth,
          Math.min(nextRide.cabCenterZ + nextRide.halfDepth, elevatorLocalControllerPosition.z),
        )

        if (
          Math.abs(clampedX - elevatorLocalControllerPosition.x) > 0.0001 ||
          Math.abs(clampedZ - elevatorLocalControllerPosition.z) > 0.0001
        ) {
          elevatorLocalControllerPosition.x = clampedX
          elevatorLocalControllerPosition.z = clampedZ
          elevatorWorldControllerPosition.copy(elevatorLocalControllerPosition)
          nextRide.object.localToWorld(elevatorWorldControllerPosition)
          group.position.x = elevatorWorldControllerPosition.x
          group.position.z = elevatorWorldControllerPosition.z
          controllerRef.current?.resetLinVel()
        }
      }

      setElevatorRideLocked(shouldLockToCab)

      ridingElevatorRef.current = {
        elevatorId: nextRide.elevatorId,
        localControllerY,
        previousCarY: nextRide.carY,
      }
    },
    [camera, setElevatorRideLocked],
  )

  // Drone: a free camera driven straight from the look angles — no controller,
  // no gravity or collision clamping. WASD follows horizontal heading, Space or E
  // rises, Q (or Ctrl) sinks, and Shift boosts.
  useFrame((_, delta) => {
    if (!isDroneMode || exporting) return
    if (controllerRef.current?.model) controllerRef.current.model.visible = false
    if (reviewing) return
    // Shutter hold: freeze the drone mid-air while the shot renders.
    if (useEditor.getState().captureShutterHold || suspendRef.current) return

    const step = Math.min(delta, 0.1)
    const movement = movementInputRef.current

    camera.quaternion.copy(look.rotation)
    levelFlight(
      droneDesiredVelocity,
      look.yaw,
      (movement.joystick?.y ?? 0) + Number(!!movement.forward) - Number(!!movement.backward),
      (movement.joystick?.x ?? 0) + Number(!!movement.rightward) - Number(!!movement.leftward),
      Number(!!movement.jump || droneAscendKeyRef.current) -
        Number(droneDescendKeyRef.current || crouchKeyRef.current),
    )
    if (droneDesiredVelocity.lengthSq() > 0) {
      droneDesiredVelocity.multiplyScalar(
        DRONE_SPEED *
          (droneSlowKeyRef.current
            ? DRONE_SLOW_MULTIPLIER
            : movement.run
              ? DRONE_RUN_MULTIPLIER
              : 1),
      )
    }

    droneVelocityRef.current.lerp(droneDesiredVelocity, 1 - Math.exp(-step * DRONE_SMOOTHING))
    camera.position.addScaledVector(droneVelocityRef.current, step)
    camera.position.y += wheel.step(step)
    camera.updateMatrixWorld(true)
    if (take === 'recording') sampleTake(camera, lensPose(camera), null, 'drone', props)
  }, 2.5)

  useFrame((_, delta) => {
    if (isDroneMode || exporting) return
    if (!controllerRef.current?.group) return

    const group = controllerRef.current.group
    aim.setFromCamera(centerScreenPoint, camera)
    const jumping = pendingJump.current
    if (pendingJump.current) {
      pendingJump.current = false
      controllerRef.current.setMovement({ jump: false })
    }

    // Crouch follows the held key; standing back up waits for headroom.
    // Frozen while the cursor pause is active.
    if (!suspendRef.current && crouchKeyRef.current !== crouched) {
      if (crouchKeyRef.current) setCrouched(true)
      else if (hasStandingClearance(group.position)) setCrouched(false)
    }
    const targetEyeOffset = crouched
      ? CROUCH_EYE_OFFSET
      : CAMERA_EYE_OFFSET -
        standingDrop / 2 -
        body.scale * (0.35 * (seat.current?.progress ?? 0) + 0.33 * (seat.current?.recline ?? 0))
    eyeOffsetRef.current +=
      (targetEyeOffset - eyeOffsetRef.current) * (1 - Math.exp(-delta * EYE_LERP_SPEED))
    cameraOffset.set(0, eyeOffsetRef.current, 0)
    if (seat.current)
      cameraOffset.addScaledVector(
        new Vector3(Math.sin(seat.current.facing), 0, Math.cos(seat.current.facing)),
        -(0.16 + seat.current.recline * 0.52) * body.scale * seat.current.progress,
      )

    // The site ground collider is effectively unbounded, but scenes without a
    // site node only have finite fallback floors — if the controller still ends
    // up below every collider it can never land, so put it back at the spawn.
    // Prefer the live spawn node over the mount-time start position so a spawn
    // moved mid-walkthrough doesn't respawn the player at stale coordinates.
    const worldBounds = worldRef.current?.bounds
    if (worldBounds && group.position.y < worldBounds.min.y - VOID_FALL_RESPAWN_DEPTH) {
      const respawnPosition = placedSpawn ?? controllerStart
      if (respawnPosition) {
        group.position.set(respawnPosition[0]!, respawnPosition[1]!, respawnPosition[2]!)
        controllerRef.current.resetLinVel()
        ridingElevatorRef.current = null
        setElevatorRideLocked(false)
      }
    }

    group.rotation.y = 0
    camera.position.copy(group.position).add(cameraOffset)
    const beforeRide = group.position.y
    syncElevatorRide(group)
    const movement = movementInputRef.current
    const moving = Boolean(
      movement.forward ||
        movement.backward ||
        movement.leftward ||
        movement.rightward ||
        movement.joystick?.x ||
        movement.joystick?.y ||
        crouchKeyRef.current ||
        changedSeat.current ||
        jumping ||
        group.position.y !== beforeRide,
    )
    changedSeat.current = false
    camera.position.copy(group.position).add(cameraOffset)
    if (!showActor) entry.current?.(camera.position, moving, delta)
    camera.updateMatrixWorld(true)

    let nextInteractableTarget =
      sitting || props.held || props.gesture ? null : resolveInteractableTarget()
    const previousInteractableTarget = interactableTargetRef.current
    if (!nextInteractableTarget && !capture && !reviewing) {
      const now = performance.now()
      if (now >= proximityCheck.current) {
        proximityCheck.current = now + 100
        seatedTarget.current = seat.current && !props.gesture ? findSeatedTarget() : undefined
        nextInteractableTarget =
          (!props.held && showActor ? findPassage() : undefined) ?? findProp() ?? null
      } else if (
        previousInteractableTarget &&
        (previousInteractableTarget.type === 'wall' || 'item' in previousInteractableTarget)
      ) {
        nextInteractableTarget = previousInteractableTarget
      }
    }
    interactableTargetRef.current = nextInteractableTarget
    const interact = resolveHudInteract(nextInteractableTarget, seat.current, seatedTarget.current)
    useFirstPersonHud.getState().setHud({
      interact: interact
        ? { ...interact, target: getInteractableTargetKey(nextInteractableTarget) ?? undefined }
        : null,
    })

    hudLabelFrameRef.current += 1
    if (hudLabelFrameRef.current >= HUD_LABEL_SAMPLE_FRAMES) {
      hudLabelFrameRef.current = 0
      camera.getWorldPosition(hudWorldEyePosition)
      useFirstPersonHud.getState().setHud(resolveFirstPersonHudLabels(hudWorldEyePosition))
    }
    // Keep interaction range at eye level even when the preview camera is behind the actor.
    const model = controllerRef.current.model
    const hands = !!props.gesture || !!props.held
    if (model) {
      model.visible = showActor || hands
      if (model.visible || take === 'recording')
        armView(model, !showActor && hands && take !== 'recording')
    }
    if (!reviewing) props.carry(camera.position, camera.quaternion, props.grip)
    if ((showActor || take === 'recording') && model) {
      const eye = take === 'recording' ? lensPose(camera) : null
      camera.position.copy(group.position).add(cameraOffset)
      const boom = shoulderArm(
        camera.position,
        armRotation.copy(camera.quaternion).multiply(shoulderFromLens),
        firstPersonColliderMeshes,
        armScale,
        portrait,
        delta,
      )
      camera.position.add(boom)
      if (showActor) entry.current?.(camera.position, moving, delta)
      model.visible = camera.position.distanceTo(group.position) > 1.05 * body.scale
      if (eye) {
        sampleTake(
          camera,
          eye,
          model,
          seat.current?.lying
            ? 'lie'
            : (props.gesture?.action.type ??
                (crouched ? 'crouch' : controllerRef.current.grounded ? 'ground' : 'jump')),
          props,
        )
        if (!showActor) {
          model.visible = hands
          if (hands) armView(model, true)
          camera.position.copy(eye.position)
        }
      }
      camera.updateMatrixWorld(true)
    }
  }, 2.5)

  const firstPersonColliderMeshes = useMemo(
    () => (world ? [...world.meshes, ...elevatorColliderMeshes] : elevatorColliderMeshes),
    [world, elevatorColliderMeshes],
  )

  if (!world) {
    return null
  }

  return (
    <>
      {controllerStart && (
        // BVHEcctrl needs a provider. The document handler above owns key
        // aliases, focus loss and pause, so Drei must not also latch these keys.
        <KeyboardControls map={[]}>
          <BVHEcctrl
            acceleration={26}
            airDragFactor={0.6}
            colliderCapsuleArgs={capsule}
            colliderMeshes={firstPersonColliderMeshes}
            collisionCheckIteration={3}
            collisionPushBackDamping={0.1}
            collisionPushBackThreshold={0.001}
            debug={false}
            deceleration={30}
            delay={0}
            fallGravityFactor={4}
            floatCheckType="BOTH"
            floatDampingC={36}
            floatHeight={floatHeight}
            floatPullBackHeight={0.35}
            floatSensorRadius={0.15}
            floatSpringK={1200}
            gravity={9.81}
            jumpVel={4.1}
            sleepTimeout={Infinity}
            key="first-person-controller"
            maxRunSpeed={crouched ? CROUCH_RUN_SPEED : 5 * (capture ? 1 : body.scale)}
            maxSlope={1.2}
            maxWalkSpeed={crouched ? CROUCH_WALK_SPEED : 2 * (capture ? 1 : body.scale)}
            paused={
              isDroneMode ||
              isElevatorRideLocked ||
              captureShutterHold ||
              suspended ||
              sitting ||
              reviewing
            }
            position={controllerStart}
            ref={setControllerApi}
          >
            {!capture && hasWalker && (
              <Suspense fallback={null}>
                <Walker
                  controller={controllerRef}
                  crouched={crouched}
                  paused={isDroneMode || (suspended && !sitting) || reviewing}
                  seat={seat}
                  props={props}
                  centerHeight={centerHeight}
                />
              </Suspense>
            )}
          </BVHEcctrl>
        </KeyboardControls>
      )}
    </>
  )
}

export const FirstPersonOverlay = ({ onExit }: { onExit: () => void }) => {
  const { t: uiText } = useI18n()

  const drone = useEditor((s) => s.firstPersonMovementMode === 'drone')
  const { index, follow, seated } = useWalker()
  const body = cast[index]!
  const floorLabel = useFirstPersonHud((state) => state.floorLabel)
  const zoneLabel = useFirstPersonHud((state) => state.zoneLabel)
  const interact = useFirstPersonHud((state) => state.interact)
  const suspended = useViewer((state) => state.walkthroughSuspended)

  const handleExit = useCallback(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock()
    }
    onExit()
  }, [onExit])

  const [touch, setTouch] = useState(false)
  useEffect(
    () =>
      setTouch(
        window.matchMedia('(pointer: coarse)').matches ||
          (navigator.maxTouchPoints > 0 && window.matchMedia('(hover: none)').matches),
      ),
    [],
  )
  if (touch)
    return (
      <TouchControls
        send={sendPad}
        onExit={handleExit}
        actor={uiText(body.label)}
        follow={follow}
        seated={!drone && seated}
        drone={drone}
        interact={interact}
      />
    )
  return (
    <WalkthroughHud
      floorLabel={floorLabel}
      interact={interact}
      onExit={handleExit}
      onUse={() => sendPad({ type: 'use' })}
      onAlternate={() => sendPad({ type: 'alternate' })}
      onOperate={() => sendPad({ type: 'operate' })}
      hints={
        drone
          ? [
              ['WASD', uiText('Level flight')],
              [uiText('Wheel or E / Q'), uiText('Ascend / descend')],
              ['Shift', uiText('Speed boost')],
              ['Alt', uiText('Slow flight')],
            ]
          : seated
            ? []
            : [
                ['WASD', uiText('Move')],
                ['Shift', uiText('Sprint')],
                ['Space', uiText('Jump')],
                ['C', uiText('Hold to crouch')],
                ['E', uiText('Interact')],
                ['H', uiText('Change character')],
              ]
      }
      actor={!drone ? `${uiText(body.label)} · ${Math.round(body.height * 100)} cm` : undefined}
      suspended={suspended}
      zoneLabel={zoneLabel}
    >
      <div
        className="pointer-events-auto flex rounded-full bg-zinc-950/85 p-1 text-white"
        role="group"
        aria-label={uiText('Switch view')}
      >
        {Object.values(viewKeys).map((mode, i) => (
          <button
            type="button"
            key={mode}
            aria-label={uiText(
              mode === 'eye' ? 'First person' : mode === 'follow' ? 'Third person' : 'Drone view',
            )}
            aria-pressed={mode === (drone ? 'drone' : follow ? 'follow' : 'eye')}
            className="flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-zinc-950 max-[400px]:px-2"
            onClick={() => sendPad({ type: 'view', mode })}
          >
            <kbd className="text-xs opacity-80">{i + 1}</kbd>
            {uiText(
              mode === 'eye' ? 'First person' : mode === 'follow' ? 'Third person' : 'Drone view',
            )}
          </button>
        ))}
      </div>
    </WalkthroughHud>
  )
}
