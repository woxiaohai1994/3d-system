import {
  getScaledDimensions,
  type ItemNode,
  sceneRegistry,
  useInteractive,
  useScene,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { MathUtils, type Mesh, type Object3D, type Quaternion, Raycaster, Vector3 } from 'three'
import { gripSize, itemUse, type Seat, seatSlots } from './furniture'
import { placementInReach } from './prop-placement'

type Prop = { id: ItemNode['id']; root: Object3D; item: ItemNode }
export type PropAction = Prop &
  (
    | { type: 'seat'; seat: Seat }
    | { type: 'switch'; index: number; on: boolean; point: Vector3 }
    | { type: 'press'; point: Vector3 }
    | { type: 'closer' }
    | { type: 'stand' }
    | { type: 'replace' }
    | { type: 'pickup' }
    | { type: 'drop'; point: Vector3; support?: string }
  )

function blocked(collider: Mesh | Mesh[], from: Vector3, to: Vector3, margin = 0) {
  const dir = to.clone().sub(from)
  const distance = dir.length() - margin
  return (
    distance > 0 &&
    new Raycaster(from, dir.normalize(), 0, distance).intersectObjects(
      Array.isArray(collider) ? collider : [collider],
      false,
    ).length > 0
  )
}

export function nearbyAction(
  collider: Mesh | Mesh[],
  center: Vector3,
  feet: number,
  yaw: number,
  held?: Prop,
  scale = 1,
  aim?: Raycaster,
  seated = false,
): PropAction | undefined {
  const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  if (held) {
    const pose = placementInReach(held, center, forward, feet, scale, aim?.ray)
    if (pose && !blocked(collider, center, pose.point, 0.035))
      return { ...held, type: 'drop', ...pose }
    return { ...held, type: 'replace' }
  }
  const failures = useViewer.getState().itemLoadFailures
  let best: PropAction | undefined
  let score = Infinity
  let closer: PropAction | undefined
  const nodes = useScene.getState().nodes
  const origin = new Vector3()
  for (const id of sceneRegistry.byType.item!) {
    const item = nodes[id as ItemNode['id']]
    const root = sceneRegistry.nodes.get(id)
    if (item?.type !== 'item' || id in failures || !root?.userData.itemModelSettled) continue
    origin.setFromMatrixPosition(root.matrixWorld)
    if (origin.distanceToSquared(center) > 16 || origin.y < feet - 0.25 || origin.y > feet + 2.25)
      continue
    const type = itemUse(item)
    if (!item.visible || item.metadata?.isGhostPreview || (!type && !aim)) continue
    let ancestor: Object3D | null = root
    while (ancestor?.visible) ancestor = ancestor.parent
    if (ancestor) continue
    const [w, h, d] = getScaledDimensions(item)
    const prop = { root, id: item.id, item }
    if (type !== 'seat') {
      if (!type && (item.asset.surface || item.children.length)) continue
      if (origin.clone().setY(center.y).distanceTo(center) > 1.6 + Math.hypot(w, d) / 2) continue
      const mesh = root.children[0]
      const aimed = mesh && aim?.intersectObject(mesh, true)[0]
      // Aiming at an unconfigured product is enough to mime a press.
      if (!type && !aimed) continue
      if (seated && type === 'pickup') continue
      const eye = center.clone().add(new Vector3(0, 0.36 * scale, 0))
      const middle = origin.clone().add(new Vector3(0, h / 2, 0))
      const probe = new Raycaster(
        eye,
        middle.clone().sub(eye).normalize(),
        0,
        eye.distanceTo(middle) + 0.01,
      )
      probe.layers.enableAll()
      const front = mesh && probe.intersectObject(mesh, true)[0]
      const hit = aimed ?? front
      const point = type === 'pickup' ? middle : (hit?.point ?? middle)
      const delta = point.clone().sub(center)
      const range = delta.setY(0).length()
      const facing = delta.normalize().dot(forward)
      const rank = range + 0.9 * (1 - facing) - (aimed ? 0.62 : 0.24)
      if (range > 1.6 || facing < (seated ? 0.48 : 0.65) || rank >= score) continue
      const visiblePoint = type === 'pickup' ? (front?.point ?? point) : point
      if (
        blocked(
          collider,
          eye,
          visiblePoint,
          hit ? 0.035 : Math.min(0.16, Math.hypot(w, h, d) * 0.5),
        )
      )
        continue
      const height = (point.y - feet) / scale
      const maxRange = (seated ? 0.55 : height > 1.8 ? 0.58 : 1.02) * scale
      if (range > maxRange || height > (seated ? 1.56 : 2.08) || height < (seated ? 0.58 : 0.01)) {
        if (!seated && !closer && (aimed || type) && height <= 2.08)
          closer = { ...prop, type: 'closer' }
        continue
      }
      if (type === 'switch') {
        const index = item.asset.interactive!.controls.findIndex((c) => c.kind === 'toggle')
        const on = useInteractive.getState().items[id as ItemNode['id']]?.controlValues[index]
        if (typeof on !== 'boolean') continue
        best = { ...prop, type, index, on, point }
      } else best = type === 'pickup' ? { ...prop, type } : { ...prop, type: 'press', point }
      score = rank
      continue
    }
    if (
      seated ||
      Math.abs(origin.y - feet) > 0.19 ||
      origin.clone().setY(feet).distanceTo(center.clone().setY(feet)) > 1.4 + Math.max(w, d) / 2
    )
      continue
    for (const slot of seatSlots(item, root)) {
      const toward = center.clone().sub(slot.point).setY(0)
      const distance = toward.length()
      const facing = -toward.normalize().dot(forward)
      const rank = distance + 0.35 * (1 - facing)
      if (
        distance > 1.3 ||
        facing < -0.18 ||
        rank >= score ||
        (slot.back && toward.dot(slot.forward) < -0.08)
      )
        continue
      const point = slot.point.clone()
      if (point.y - feet < 0.21 || point.y - feet > Math.min(1.1, 1.18 * scale)) continue
      const torso = point.clone().add(new Vector3(0, 0.14, 0))
      if (
        blocked(collider, center, torso) ||
        blocked(collider, torso, point.clone().add(new Vector3(0, 1, 0)))
      )
        continue
      score = rank
      const direction =
        slot.back || slot.footrest
          ? slot.forward
          : w < 0.82
            ? toward
            : slot.forward.clone().multiplyScalar(slot.forward.dot(toward) < 0 ? -1 : 1)
      const lounge = slot.lounge
      const room =
        lounge && !blocked(collider, torso, lounge.point.clone().add(new Vector3(0, 0.24, 0)))
      best = {
        ...prop,
        type,
        seat: {
          point,
          forward: direction,
          footrest: slot.footrest,
          lounge: room ? lounge : undefined,
        },
      }
    }
  }
  return best ?? closer
}

export type HandAction = Extract<PropAction, { type: 'press' | 'switch' | 'drop' | 'pickup' }>
export type Gesture = {
  action: HandAction
  target: Vector3
  time: number
  reach: number
  contact: boolean
  duration: number
}

// Walkthrough changes are local to this run. Keep scene data, undo and saved
// transforms untouched, including when the viewer is unmounted mid-carry.
export function propSession() {
  const originals = new Map<Object3D, Vector3>()
  const toggles = new Map<Prop['id'], { index: number; on: boolean }>()
  let held: Prop | undefined
  let gesture: Gesture | undefined
  function move(prop: Prop, world: Vector3) {
    const { root } = prop
    if (!root.parent) return
    root.position.copy(root.parent.worldToLocal(world.clone()))
    root.updateMatrixWorld(true)
  }
  return {
    originals,
    grip: undefined as Vector3 | undefined,
    get held() {
      return held
    },
    cancel() {
      gesture = undefined
      this.grip = undefined
    },
    get gesture() {
      return gesture
    },
    start(action: HandAction) {
      if (gesture) return
      const target =
        action.type === 'pickup'
          ? action.root.getWorldPosition(new Vector3())
          : action.point.clone()
      if (action.type === 'pickup' || action.type === 'drop')
        target.y += gripSize(action.item).height * 0.48
      gesture = {
        action,
        target,
        time: 0,
        reach: 0,
        contact: false,
        duration: action.type === 'press' || action.type === 'switch' ? 0.76 : 1.04,
      }
    },
    step(dt: number) {
      if (!gesture) return false
      const g = gesture
      g.time = Math.min(1, g.time + Math.min(0.1, dt) / g.duration)
      g.reach = MathUtils.smoothstep(g.time, 0, 0.46) * (1 - MathUtils.smoothstep(g.time, 0.54, 1))
      if (g.time >= 1) gesture = undefined
      if (g.time < 0.5 || g.contact) return false
      g.contact = true
      this.use(g.action)
      return g.action.type === 'pickup' || g.action.type === 'drop'
    },
    use(action: PropAction) {
      if (action.type === 'switch') {
        if (!toggles.has(action.id)) toggles.set(action.id, { index: action.index, on: action.on })
        useInteractive.getState().setControlValue(action.id, action.index, !action.on)
      } else if (action.type === 'pickup') {
        if (!originals.has(action.root)) originals.set(action.root, action.root.position.clone())
        held = { id: action.id, root: action.root, item: action.item }
      } else if (held && (action.type === 'drop' || action.type === 'replace')) {
        if (action.type === 'drop') move(held, action.point)
        else held.root.position.copy(originals.get(held.root)!)
        held = undefined
      }
    },
    carry(eye: Vector3, rotation: Quaternion, grip?: Vector3) {
      if (!held) return
      const [w, h] = getScaledDimensions(held.item)
      const point =
        grip?.clone() ?? new Vector3(0.18, -0.14, -0.56 - w).applyQuaternion(rotation).add(eye)
      if (!grip && gesture) point.lerp(gesture.target, gesture.reach)
      point.y -= h * 0.48
      move(held, point)
    },
    reset() {
      for (const [object, position] of originals) {
        object.position.copy(position)
        object.updateMatrixWorld(true)
      }
      for (const [id, { index, on }] of toggles)
        useInteractive.getState().setControlValue(id, index, on)
      gesture = undefined
      toggles.clear()
      originals.clear()
      held = undefined
    },
  }
}
