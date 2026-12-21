import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three'
import { gripSize } from './furniture'
import type { PropAction, propSession } from './prop-actions'

const smooth = MathUtils.smoothstep
const world = (node: Object3D) => node.getWorldPosition(new Vector3())
const angle = (r: number) => Math.atan2(Math.sin(r), Math.cos(r))

// Measurements of the shared Sitting_Idle_Loop rig in metres before body scaling.
export function sitMotion(
  action: Extract<PropAction, { type: 'seat' }>,
  standing: Vector3,
  yaw: number,
  floor: number,
  scale: number,
) {
  const { point, forward, lounge } = action.seat
  const destination = point.clone().addScaledVector(forward, 0.3 * scale)
  const end = lounge?.point.clone().addScaledVector(lounge.forward, 0.3 * scale)
  const lift = point.y - floor - 0.415 * scale
  const facing = Math.atan2(forward.x, forward.z)
  const turn = angle(facing - yaw)
  const swivel = lounge ? angle(Math.atan2(lounge.forward.x, lounge.forward.z) - facing) : 0
  let progress = 0,
    lean = 0
  return {
    action,
    standing: standing.clone(),
    facing,
    progress,
    lift: 0,
    lying: false,
    recline: 0,
    step(dt: number, seated: boolean, group: Object3D, model: Object3D | null) {
      const delta = Math.min(dt, 0.1)
      progress = MathUtils.clamp(progress + delta * 1.55 * (seated ? 1 / 1.292 : -1), 0, 1)
      this.progress = progress
      lean = MathUtils.clamp(lean + delta * (this.lying && seated && lounge ? 1.05 : -1.35), 0, 1)
      this.recline = smooth(lean, 0, 1)
      const approach = smooth(progress, 0, 0.78)
      this.lift =
        lift *
        smooth(progress, action.seat.footrest ? 0.32 : 0.25, action.seat.footrest ? 0.77 : 0.96)
      group.position.lerpVectors(this.standing, destination, approach)
      if (end) group.position.lerp(end, this.recline)
      group.position.y =
        this.standing.y + this.lift - (lounge?.sideways ? 0.045 * scale * this.recline : 0)
      this.facing = facing + swivel * this.recline
      if (model) model.rotation.y = yaw + turn * smooth(progress, 0, 0.65) + swivel * this.recline
    },
  }
}

export function walkerRig(root: Object3D) {
  root.getObjectByName('Stool')?.removeFromParent()
  const get = (name: string) => root.getObjectByName(name)!
  const legs = ['l', 'r'].map((side) => ({
    hip: get('thigh_' + side),
    knee: get('calf_' + side),
    ankle: get('foot_' + side),
    toe: get('ball_' + side),
  }))
  const arms = ['r', 'l'].map((side) => ({
    shoulder: get('upperarm_' + side),
    elbow: get('lowerarm_' + side),
    hand: get('hand_' + side),
  }))
  const spine = get('spine_01'),
    chest = get('spine_02'),
    pelvis = get('pelvis')
  const originals = new Map<Object3D, Quaternion>()
  let base: Vector3 | undefined
  const direction = (x: number, y: number, z: number) =>
    new Vector3(x, y, z).transformDirection(root.matrixWorld)
  function rotate(joint: Object3D, child: Object3D, desired: Vector3, weight = 1) {
    const current = world(child).sub(world(joint))
    const parent = joint.parent!.getWorldQuaternion(new Quaternion())
    const initial = joint.quaternion.clone()
    if (!originals.has(joint)) originals.set(joint, initial)
    const change = new Quaternion().setFromUnitVectors(current.normalize(), desired.normalize())
    joint.quaternion.premultiply(parent.clone().invert().multiply(change).multiply(parent))
    if (weight < 1) joint.quaternion.slerp(initial, 1 - weight)
  }

  // Intersect the two limb lengths in the bend plane, clamping unreachable
  // targets rather than scaling bones or snapping elbows through the torso.
  function reach(
    a: Object3D,
    b: Object3D,
    c: Object3D,
    target: Vector3,
    pole: Vector3,
    weight = 1,
  ) {
    const origin = world(a),
      joint = world(b)
    const upper = joint.distanceTo(origin),
      lower = joint.distanceTo(world(c))
    const axis = target.clone().sub(origin)
    const length = MathUtils.clamp(
      axis.length(),
      Math.abs(upper - lower) + 0.001,
      upper + lower - 0.001,
    )
    axis.normalize()
    const along = (length * length + upper * upper - lower * lower) / (2 * length)
    const bend = pole
      .addScaledVector(axis, -pole.dot(axis))
      .setLength(Math.sqrt(Math.max(0, upper * upper - along * along)))
    const first = bend.addScaledVector(axis, along)
    rotate(a, b, first.clone(), weight)
    rotate(b, c, axis.multiplyScalar(length).sub(first), weight)
  }

  function shift(y: number, z: number) {
    base = pelvis.position.clone()
    pelvis.position.copy(
      pelvis.parent!.worldToLocal(
        world(pelvis)
          .addScaledVector(direction(0, 0, 1), z)
          .add(new Vector3(0, y, 0)),
      ),
    )
  }

  return {
    restore() {
      if (base) pelvis.position.copy(base)
      base = undefined
      for (const [joint, q] of originals) joint.quaternion.copy(q)
      originals.clear()
    },
    hands(props: ReturnType<typeof propSession>, scale: number, seated: boolean, speed: number) {
      const g = props.gesture
      const item = props.held?.item ?? g?.action.item
      if (!item) return
      root.updateWorldMatrix(true, false)
      const { both, width } = gripSize(item)
      const two = both && (!!props.held || g?.action.type === 'pickup' || g?.action.type === 'drop')
      const weight = g?.reach ?? 0
      const running = smooth(speed, 1.6 * scale, 4.6 * scale)
      const grip = root.localToWorld(
        new Vector3(
          two ? 0 : -0.27,
          two ? 1.13 + running * 0.09 : 1.04 + running * 0.16,
          two ? 0.42 : 0.34,
        ),
      )
      if (g) {
        grip.lerp(g.target, weight)
        const local = root.worldToLocal(g.target.clone())
        const low = seated ? 0 : 1 - smooth(local.y, 0.12, 1.1)
        const tall = seated ? 0 : smooth(local.y, 1.73, 2)
        const pitch =
          weight *
          Math.min(1.31, 0.12 + low * 0.95 + Math.max(0, local.z - 0.47) * 0.94) *
          (1 - tall)
        if (!seated) {
          const feet = legs.map(({ hip, knee, ankle, toe }) => {
            const foot = world(ankle)
            const start = world(hip)
            return {
              foot,
              bend: world(knee)
                .sub(start)
                .projectOnPlane(foot.clone().sub(start).normalize())
                .normalize(),
              toes: world(toe).sub(foot).normalize(),
            }
          })
          shift(
            (tall * 0.087 - low * 0.54) * scale * weight,
            Math.max(0, Math.min(0.23, local.z - 0.57)) * scale * weight,
          )
          legs.forEach(({ hip, knee, ankle, toe }, i) => {
            const { foot, bend, toes } = feet[i]!
            foot.y += tall * 0.077 * scale * weight
            // The pelvis already follows the blend. Keep each supporting foot
            // planted for the entire transition, including the halfway pose.
            reach(hip, knee, ankle, foot, bend.lerp(direction(i ? -0.22 : 0.22, 0, 1), weight))
            rotate(ankle, toe, toes.lerp(direction(i ? -0.25 : 0.25, -1.85, 1), tall * weight))
          })
        }
        rotate(spine, chest, direction(0, Math.cos(pitch), Math.sin(pitch)), weight)
      }
      const armWeight = props.held ? 1 : weight
      for (let i = 0; i < (two ? 2 : 1); i++) {
        const { shoulder, elbow, hand } = arms[i]!
        const side = i ? 1 : -1
        const wrist = grip
          .clone()
          .addScaledVector(direction(1, 0, 0), two ? side * (width * 0.46 + 0.025) : 0)
        wrist.addScaledVector(wrist.clone().sub(world(shoulder)).normalize(), -0.055 * scale)
        reach(shoulder, elbow, hand, wrist, direction(side * 0.65, -1, -0.45), armWeight)
      }
      return grip
    },
    sit(lift: number, motion?: ReturnType<typeof sitMotion>, scale = 1) {
      const recline = motion?.recline ?? 0
      const seat = motion?.action.seat
      const lean = seat?.lounge?.sideways ? 1.48 : 0.87
      if (recline) {
        rotate(spine, chest, direction(0, Math.cos(lean), -Math.sin(lean)), recline)
        for (const { shoulder, elbow, hand } of arms) {
          rotate(shoulder, elbow, direction(0, -0.62, 0.8), recline)
          rotate(elbow, hand, direction(0, -0.14, 1), recline)
        }
      }
      for (const [i, { hip, knee, ankle, toe }] of legs.entries()) {
        if (lift) {
          const thigh = world(knee).sub(world(hip))
          const shin = world(ankle).sub(world(knee))
          const length = thigh.length()
          const y = MathUtils.clamp(thigh.y - lift, -0.2 * length, 0.56 * length)
          thigh
            .setY(0)
            .setLength(Math.sqrt(length * length - y * y))
            .setY(y)
          rotate(hip, knee, thigh)
          rotate(knee, ankle, shin)
        }
        if (seat?.footrest && motion) {
          const step = smooth(motion.progress, i ? 0.53 : 0.06, i ? 0.96 : 0.36)
          const target = seat.footrest
            .clone()
            .addScaledVector(direction(1, 0, 0), (i ? -0.1 : 0.1) * scale)
          target.y += 0.09 * scale
          reach(hip, knee, ankle, target, direction(i ? -0.21 : 0.21, 0, 1), step)
          rotate(ankle, toe, direction(0, -0.53, 1), step)
        }
        if (recline) {
          rotate(hip, knee, direction(0, 0.035, 1), recline)
          rotate(knee, ankle, direction(0, seat?.lounge?.sideways ? -0.16 : -0.46, 1), recline)
          rotate(ankle, toe, direction(0, 1, 0.3), recline)
        }
      }
    },
  }
}
