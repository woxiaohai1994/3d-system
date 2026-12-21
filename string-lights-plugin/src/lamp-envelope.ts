import type { createPlacementClearance } from '@pascal-app/editor/surfaces'
import { type InstanceSweep, surfaceStretch } from '@pascal-app/viewer'
import { type Box3, Euler, Matrix4, Quaternion, Sphere, Vector3 } from 'three'
import { seededRandom } from './bulb-colors'
import { builtinCapsule } from './bulb-shape'
import type { Lamp } from './layout'
import type { LightSettings, Vec3 } from './schema'

const crossSwing = 0.3

// Two Euler rotations vary together. Their angular travel adds in the worst case.
function swingRate(n: LightSettings, lamp: Lamp) {
  return (1 + crossSwing) * Math.abs(n.sway * lamp.weight)
}

export function lampMatrix(
  n: LightSettings,
  lamp: Lamp,
  time: number,
  target = new Matrix4(),
  phase = Math.sin(time * n.swaySpeed + lamp.phase),
): Matrix4 {
  const orientation = new Quaternion(),
    up = new Vector3(0, 1, 0)
  if (!n.asset && n.bulbHead === 's14') {
    const [x, , z] = lamp.tangent
    const along = new Vector3(x, 0, z)
    if (along.lengthSq() < 1e-8) along.set(1, 0, 0)
    along.normalize()
    const down = new Vector3(0, -1, 0)
    if (n.rotation[0] || n.rotation[2]) {
      down
        .set(0, -1, 0)
        .applyQuaternion(new Quaternion().setFromEuler(new Euler(...n.rotation)).invert())
      if (Math.abs(down.dot(along)) > 0.998) along.set(0, 1, 0)
      along.addScaledVector(down, -along.dot(down)).normalize()
    }
    return target
      .makeBasis(along, down, new Vector3().crossVectors(along, down))
      .setPosition(...lamp.position)
  }
  const loose = !n.asset && n.fixture !== 'clip' && n.fixture !== 'stake'
  if (loose) {
    const random = seededRandom(n.seed + lamp.station * 7331 + 119)
    const h = random() * 2 - 1,
      a = random() * 2 * Math.PI,
      r = Math.sqrt(1 - h * h)
    const axis = new Vector3(r * Math.cos(a), h, r * Math.sin(a))
    if (n.foliage && lamp.axis) {
      const outward = new Vector3(...lamp.axis)
      if (axis.dot(outward) < 0) axis.reflect(outward)
    }
    orientation.setFromUnitVectors(up, axis)
  } else if (lamp.axis) orientation.setFromUnitVectors(up, new Vector3(...lamp.axis))
  else if (n.orientation === 'down') orientation.setFromUnitVectors(up, new Vector3(0, -1, 0))
  else if (n.orientation === 'tangent')
    orientation.setFromUnitVectors(up, new Vector3(...lamp.tangent))
  else if (n.orientation === 'branch') {
    const branch = new Vector3(...lamp.branch)
    if (branch.lengthSq() > 1e-8) orientation.setFromUnitVectors(up, branch)
  } else if (n.orientation === 'outward') {
    const direction = new Vector3(lamp.position[0], 0, lamp.position[2])
    if (direction.lengthSq() > 1e-8) orientation.setFromUnitVectors(up, direction.normalize())
  }
  const sway = n.sway * lamp.weight * phase
  orientation.multiply(new Quaternion().setFromAxisAngle(up, lamp.axialRotation))
  orientation.multiply(
    new Quaternion().setFromEuler(
      new Euler(lamp.tilt[0] + sway, lamp.tilt[1], lamp.tilt[2] + sway * crossSwing),
    ),
  )
  return target.compose(
    new Vector3(...lamp.position),
    orientation,
    new Vector3().setScalar(lamp.scale),
  )
}

export const lampCycleTime = (n: LightSettings, u: number) => (Math.PI * u) / n.swaySpeed

// Neighbouring strings can have independent clocks. Within one string
// the lamps must be evaluated at the same time, including each phase offset.
export function lampSweep(
  n: LightSettings,
  bulbs: readonly Lamp[],
  clock: 'independent' | 'shared',
): InstanceSweep | undefined {
  if ((!n.asset && n.bulbHead === 's14') || !n.sway || !bulbs.some((bulb) => bulb.weight)) return
  const shared = clock === 'shared'
  return {
    capsule: builtinCapsule(n),
    matrixAt: (i, u, target) =>
      shared
        ? lampMatrix(n, bulbs[i]!, lampCycleTime(n, u), target)
        : lampMatrix(n, bulbs[i]!, 0, target, u),
    travel: (i, radius) => {
      const bulb = bulbs[i]!
      return radius * bulb.scale * swingRate(n, bulb) * (shared ? Math.PI : 1)
    },
  }
}

export function createLampEnvelope(
  settings: LightSettings,
  world: Matrix4,
  bulbBounds: Box3,
  check: ReturnType<typeof createPlacementClearance>['check'],
  contact = check,
) {
  const envelope = bulbBounds.getBoundingSphere(new Sphere())
  const worldScale = surfaceStretch(world)
  const cableRadius = settings.cableRadius * worldScale
  const a = new Vector3(),
    b = new Vector3()
  const capsule = builtinCapsule(settings, bulbBounds) ?? {
    a: envelope.center,
    b: envelope.center,
    radius: envelope.radius,
  }
  const pivotRadius = Math.max(capsule.a.length(), capsule.b.length())
  const matrix = new Matrix4(),
    start = new Vector3(),
    end = new Vector3()
  function wire(from: Vec3, to: Vec3) {
    a.fromArray(from).applyMatrix4(world)
    b.fromArray(to).applyMatrix4(world)
    contact(a, b, cableRadius)
  }
  function lamp(bulb: Lamp) {
    a.fromArray(bulb.mount).applyMatrix4(world)
    b.fromArray(bulb.position).applyMatrix4(world)
    if (bulb.clip) {
      for (const { a: from, b: to, radius } of bulb.clip.parts)
        contact(
          from.clone().applyMatrix4(world),
          to.clone().applyMatrix4(world),
          radius * worldScale,
        )
    } else if (bulb.pin) check(a, b, Math.max(0.005, cableRadius))
    else if (settings.cableVisible && a.distanceToSquared(b) > 1e-12)
      contact(a, b, settings.fixture === 'clip' ? 0.008 * worldScale : cableRadius * 0.65)
    const scale = worldScale * bulb.scale
    const radius = capsule.radius * scale
    const rate = swingRate(settings, bulb)
    function at(phase: number, start: Vector3, end: Vector3) {
      lampMatrix(settings, bulb, 0, matrix, phase).premultiply(world)
      start.copy(capsule.a).applyMatrix4(matrix)
      end.copy(capsule.b).applyMatrix4(matrix)
    }
    at(0, start, end)
    b.copy(envelope.center).applyMatrix4(matrix)
    if (rate && pivotRadius) {
      const travel = pivotRadius * scale * rate
      // Plain obstacle consumers get the enclosing capsule. Native surface
      // checks can refine it with exactly the same pose as the renderer.
      check(start, end, radius + travel, {
        radius,
        travel,
        at: (phase, segment) => at(phase, segment.start, segment.end),
      })
    } else check(start, end, radius)
    // Retain a path from the support into a shell, including fully buried bulbs.
    contact(a, b, 0)
  }

  return { wire, lamp }
}
