import {
  type AnyNode,
  getFloorPlacedElevation,
  type MotionTrack,
  type TransformPose,
} from '@pascal-app/core'
import { Vector3 } from 'three'
import { createMotionClearance, motionBody } from './motion-clearance'
import { createMotionStairs } from './motion-stairs'
import type { createTransformMotionEvaluator, TransformTrack } from './transform-motion'

export const DEFAULT_MOTION_STEP_HEIGHT = 0.2
const sampleSpacing = 0.04
const epsilon = 1e-5

export type MotionBlockage = {
  reason: 'step-too-high' | 'stair-too-narrow' | 'drop-too-high' | 'clearance'
  position: TransformPose['position']
  time: number
  obstacleId?: string
  height?: number
}

type GroundTrack = TransformTrack & Pick<MotionTrack, 'nodeId' | 'parentId'>
type Evaluator = ReturnType<typeof createTransformMotionEvaluator>
type GroundSample = { u: number; pose: TransformPose; stairId?: string; extendedFloor?: boolean }

export function createGroundMotion(
  track: GroundTrack,
  evaluator: Evaluator,
  node: AnyNode,
  levelId: string,
  nodes: Record<string, AnyNode>,
) {
  const clearance = createMotionClearance(node, levelId, nodes)
  const stairs = createMotionStairs(levelId, nodes)
  const bounds = clearance.bounds
  const poseAt = (i: number, u: number) => evaluator.sampleSegment(i, u).pose
  // Item geometry includes its document scale. A keyed scale is applied to
  // the moving root in addition to the scale baked into the model.
  const body = (pose: TransformPose) =>
    bounds && motionBody(bounds, pose.position, pose.rotation, pose.scale ?? [1, 1, 1])
  const floorAt = (index: number, pose: TransformPose) =>
    getFloorPlacedElevation({
      node:
        pose.scale && node.type === 'item'
          ? {
              ...node,
              scale: node.scale.map((size, i) => size * pose.scale![i]!) as typeof node.scale,
            }
          : node,
      nodes,
      position: pose.position,
      rotation:
        'rotation' in node && typeof node.rotation === 'number' ? pose.rotation[1] : pose.rotation,
      levelId,
      maxElevation: track.points[index]!.position[1],
    })
  let blockage: MotionBlockage | null = null
  let stop: TransformPose | null = null
  const samples = new Map<number, GroundSample[]>()
  if (stairs.hasStairs || (clearance.hasSurfaces && bounds)) {
    let previous: GroundSample | undefined
    for (let index = 0; index < track.points.length - 1; index++) {
      const segment = track.segments?.[index]
      if (!segment?.followGround) {
        previous = undefined
        continue
      }
      const max = segment.maxStepHeight ?? DEFAULT_MOTION_STEP_HEIGHT
      const startTime = track.points[index]!.time
      const endTime = track.points[index + 1]!.time
      const startPose = poseAt(index, 0)
      const resolved: GroundSample[] = []
      samples.set(index, resolved)
      const finish = (
        reason: MotionBlockage['reason'],
        at: number,
        safe: TransformPose,
        obstacleId?: string,
        height?: number,
      ) => {
        stop = safe
        blockage = {
          reason,
          position: safe.position,
          time: startTime + (endTime - startTime) * at,
          obstacleId,
          height,
        }
      }
      const onSurface = (pose: TransformPose, last?: GroundSample) => {
        const floor = floorAt(index, pose)
        const current = last?.pose.position[1] ?? Math.max(floor, startPose.position[1])
        const actualFloor = last?.extendedFloor
          ? stairs.floorAt(pose.position[0], pose.position[2], current, max, floor)
          : floor
        const tread = stairs.treadAt(
          pose.position,
          body({ ...pose, position: [pose.position[0], current, pose.position[2]] }),
          current,
          actualFloor,
        )
        const y = tread?.y ?? actualFloor
        const extendedFloor = Boolean(
          tread || (last?.extendedFloor && actualFloor > floor + epsilon),
        )
        const sample = {
          pose: {
            ...pose,
            position: [pose.position[0], y, pose.position[2]] as TransformPose['position'],
          },
          stairId: tread?.id,
          extendedFloor,
        }
        const rise = y - current
        const failure: MotionBlockage['reason'] | null = tread?.tooNarrow
          ? 'stair-too-narrow'
          : tread && rise > max + epsilon
            ? 'step-too-high'
            : last?.extendedFloor && -rise > max + epsilon
              ? 'drop-too-high'
              : null
        return { sample, failure, obstacleId: tread?.id ?? last?.stairId, rise }
      }
      const push = (u: number, raw: TransformPose) => {
        const last = u === 0 && previous ? { ...previous, u: 0 } : previous
        const jumps = segment.rhythm === 'hold' && u === 1
        const next = onSurface(raw, jumps ? undefined : last)
        if (next.failure && jumps) {
          finish(next.failure, u, last!.pose, next.obstacleId, Math.abs(next.rise))
          return false
        }
        if (next.failure) {
          let safe = last?.pose ?? raw
          let low = last?.u ?? 0,
            high = u
          for (let i = 0; i < 14 && high - low > 1e-8; i++) {
            const mid = (low + high) / 2
            const attempt = onSurface(poseAt(index, mid), last)
            if (attempt.failure) high = mid
            else {
              low = mid
              safe = attempt.sample.pose
            }
          }
          // A table or railing can be encountered just before the stair edge.
          const from = last && body(last.pose)
          const end = from && body(safe)
          const contact = from && end && clearance.sweep(from, end)
          if (contact && last) {
            const ratio = Math.max(0, contact.fraction - epsilon)
            const t = last.u + (low - last.u) * ratio
            finish('clearance', t, interpolate(last.pose, safe, ratio), contact.id)
          } else {
            finish(next.failure, low, safe, next.obstacleId, Math.abs(next.rise))
          }
          return false
        }
        const to = body(next.sample.pose)
        const from = last && !jumps ? body(last.pose) : to
        if (from && to && clearance.hasSurfaces) {
          const rising =
            !jumps &&
            !!last &&
            !!next.sample.stairId &&
            next.sample.pose.position[1] > last.pose.position[1] + epsilon
          const raised = rising
            ? {
                ...from,
                supportY: next.sample.pose.position[1],
                center: from.center
                  .clone()
                  .add(new Vector3(0, next.sample.pose.position[1] - last.pose.position[1], 0)),
              }
            : from
          const vertical = rising ? clearance.sweep(from, raised) : null
          const contact = vertical ?? clearance.sweep(raised, to)
          if (contact) {
            const ratio = vertical ? 0 : Math.max(0, contact.fraction - epsilon)
            const t = last && !jumps ? last.u + (u - last.u) * ratio : u
            const safe = last
              ? interpolate(last.pose, next.sample.pose, ratio, rising)
              : next.sample.pose
            finish('clearance', t, safe, contact.id)
            return false
          }
        }
        previous = { u, ...next.sample }
        resolved.push(previous)
        return true
      }
      if (!push(0, startPose)) break
      const maxRadius = bounds?.getSize(new Vector3()).length() ?? 0
      const subdivide = (
        a: number,
        pa: TransformPose,
        b: number,
        pb: TransformPose,
        depth: number,
      ): boolean => {
        const middle = (a + b) / 2
        const pm = poseAt(index, middle)
        const change = (from: TransformPose, to: TransformPose) => {
          const distance = Math.hypot(
            to.position[0] - from.position[0],
            to.position[2] - from.position[2],
          )
          const size =
            from.scale?.reduce(
              (max, size, i) => Math.max(max, Math.abs(size - (to.scale?.[i] ?? size))),
              0,
            ) ?? 0
          // Ignore whole-turn wraparound between two adjacent orientations.
          const rotation = Math.min(
            Math.PI,
            Math.max(
              ...to.rotation.map((angle, i) =>
                Math.abs(
                  Math.atan2(
                    Math.sin(angle - from.rotation[i]!),
                    Math.cos(angle - from.rotation[i]!),
                  ),
                ),
              ),
            ),
          )
          return distance + maxRadius * (rotation + size)
        }
        if (depth < 12 && change(pa, pm) + change(pm, pb) > sampleSpacing) {
          return subdivide(a, pa, middle, pm, depth + 1) && subdivide(middle, pm, b, pb, depth + 1)
        }
        return push(b, pb)
      }
      if (segment.rhythm === 'hold') {
        if (!push(1, poseAt(index, 1))) break
        continue
      }
      // Seed curved paths before splitting by travelled distance so a loop
      // with equal endpoints still visits the intermediate geometry.
      let raw = startPose
      for (let i = 1; i <= 16; i++) {
        const next = poseAt(index, i / 16)
        if (!subdivide((i - 1) / 16, raw, i / 16, next, 0)) break
        raw = next
      }
      if (stop) break
    }
  }
  const hit = blockage as MotionBlockage | null
  const stoppedPose = stop as TransformPose | null
  return {
    blockage: hit,
    sample(index: number, u: number, pose: TransformPose, time: number) {
      if (hit && stoppedPose && time >= hit.time) return clonePose(stoppedPose)
      if (!track.segments?.[index]?.followGround) return pose
      const resolved = samples.get(index)
      if (resolved?.length && (stairs.hasStairs || hit)) {
        let low = 0,
          high = resolved.length
        while (low < high) {
          const middle = (low + high) >>> 1
          if (resolved[middle]!.u < u) low = middle + 1
          else high = middle
        }
        const before = resolved[Math.max(0, low - 1)]!
        const after = resolved[low]
        if (track.segments[index]!.rhythm === 'hold') {
          return clonePose(u === 1 ? (after ?? before).pose : resolved[0]!.pose)
        }
        if (before.extendedFloor || after?.extendedFloor) {
          const right = after?.pose ?? stoppedPose ?? before.pose
          const end =
            after?.u ??
            (hit
              ? (hit.time - track.points[index]!.time) /
                (track.points[index + 1]!.time - track.points[index]!.time)
              : before.u)
          pose.position[1] =
            before.pose.position[1] +
            (right.position[1] - before.pose.position[1]) *
              (end > before.u ? Math.max(0, Math.min(1, (u - before.u) / (end - before.u))) : 0)
          return pose
        }
      }
      pose.position[1] = floorAt(index, pose)
      return pose
    },
    authoredHeight(index: number, pose: TransformPose) {
      return track.segments?.[index]?.followGround ? floorAt(index, pose) : pose.position[1]
    },
  }
}

function clonePose(pose: TransformPose): TransformPose {
  return {
    position: [...pose.position],
    rotation: [...pose.rotation],
    ...(pose.scale ? { scale: [...pose.scale] } : {}),
  }
}

function interpolate(
  from: TransformPose,
  to: TransformPose,
  ratio: number,
  raised = false,
): TransformPose {
  const position = new Vector3(...from.position).lerp(new Vector3(...to.position), ratio)
  if (raised && ratio > 0) position.y = to.position[1]
  return { ...clonePose(from), position: position.toArray() }
}
