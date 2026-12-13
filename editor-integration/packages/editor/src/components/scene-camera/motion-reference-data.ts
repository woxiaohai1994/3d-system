import {
  type AnyNode,
  getEffectiveNode,
  type SceneTrack,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import {
  createObjectMotionEvaluator,
  createTransformMotionEvaluator,
  useViewer,
} from '@pascal-app/viewer'
import { useMemo } from 'react'
import { Matrix4, Vector3 } from 'three'
import { animationData } from '../scene-animation/document'
import { useSceneAnimation } from '../scene-animation/store'
import { sceneCameraWorldPose } from './camera-math'
import {
  useMotionReferencesVisible,
  usePinnedMotionTracks,
  useReferenceCameraTrack,
} from './motion-references'
import {
  cameraPoseAt,
  motionCameraParentMatrix,
  motionPreviewPose,
  motionWorldMatrixAt,
  resolveMotionTargetAt,
} from './motion-state'

export const motionReferenceColors = { object: '#38bdf8', camera: '#34d399' }

function sampleReferencePath(track: SceneTrack, nodes: Record<string, AnyNode>) {
  const stored = nodes[track.nodeId]
  const node = stored ? getEffectiveNode(stored) : null
  const camera = track.kind === 'camera' && node?.type === 'scene-camera' ? node : null
  const storedParent = node?.parentId ? sceneRegistry.nodes.get(node.parentId) : null
  const parent = camera
    ? storedParent
    : (sceneRegistry.nodes.get(track.nodeId)?.parent ?? storedParent)
  const needsCameraPose =
    track.kind === 'camera' &&
    (camera?.rig ||
      camera?.viewCorrection ||
      track.follow ||
      track.points.some((point) => point.rig || point.viewCorrection))
  let sampleTime = 0
  const objectMotion = track.kind === 'object' ? createObjectMotionEvaluator(track) : null
  const evaluator =
    objectMotion ??
    createTransformMotionEvaluator(track, (target) =>
      camera ? resolveMotionTargetAt(target, camera, sampleTime) : new Vector3(...target.fallback),
    )
  const sample = (time: number) => {
    sampleTime = time
    const parentMatrix = parent ? motionWorldMatrixAt(parent, time) : undefined
    if (camera && needsCameraPose)
      return sceneCameraWorldPose(cameraPoseAt(camera, time), parentMatrix).position
    const position = new Vector3(...evaluator.sample(time)!.position)
    return parentMatrix ? position.applyMatrix4(parentMatrix) : position
  }

  const blockage = objectMotion?.blockage
  const points = [sample(track.points[0]!.time)]
  for (let i = 1; i < track.points.length; i++) {
    const from = track.points[i - 1]!.time
    const end = track.points[i]!.time
    const to = Math.min(end, blockage?.time ?? end)
    if (to <= from) break
    for (let step = 1; step <= 32; step++) points.push(sample(from + ((to - from) * step) / 32))
    if (to < end) break
  }
  return {
    id: track.nodeId,
    color: motionReferenceColors[track.kind],
    points,
    blockage: blockage
      ? {
          ...blockage,
          point: sample(blockage.time),
          obstacleName: blockage.obstacleId ? nodes[blockage.obstacleId]?.name : undefined,
        }
      : null,
  }
}

export function useMotionReferencePaths(activeId?: string | null) {
  const tracks = usePinnedMotionTracks()
  const visible = useMotionReferencesVisible()
  const nodes = useScene((s) => s.nodes)
  const geometry = useViewer((s) => s.geometryRevision)
  const animation = activeId ? animationData() : null
  const active = animation?.tracks.find(
    (track) =>
      track.nodeId === activeId &&
      track.points.length > 0 &&
      nodes?.[track.nodeId as keyof typeof nodes]?.parentId === track.parentId,
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: mesh geometry can change without a scene data edit
  return useMemo(() => {
    const shown = visible ? tracks : []
    return (
      active && !tracks.some((track) => track.nodeId === active.nodeId) ? [...shown, active] : shown
    ).map((track) => sampleReferencePath(track, nodes))
  }, [active, geometry, nodes, tracks, visible])
}

export function useMotionReferenceCameraGuide() {
  const track = useReferenceCameraTrack()
  const id = track?.nodeId
  const state = useSceneAnimation()
  const stored = useScene((s) => (id ? s.nodes[id as keyof typeof s.nodes] : null))
  if (stored?.type !== 'scene-camera' || !track) return null
  const node = getEffectiveNode(stored)
  const time = state.time
  const pose =
    state.cameraId === node.id
      ? (motionPreviewPose() ?? cameraPoseAt(node, time))
      : cameraPoseAt(node, time)
  const parent = motionCameraParentMatrix(node, time)
  const world = sceneCameraWorldPose(pose, parent)
  const direction = new Vector3(0, 0, -1)
    .transformDirection(new Matrix4().fromArray(world.viewCorrection).invert())
    .applyQuaternion(world.quaternion)
  const index = track.points.findIndex((point) => point.time > time)
  const segment = index === -1 ? track.segments.at(-1) : track.segments[Math.max(0, index - 1)]
  const anchor = pose.rig?.target ?? (segment?.look === 'target' ? segment.target : null)
  const target = anchor ? resolveMotionTargetAt(anchor, node, time) : null
  if (target && parent) target.applyMatrix4(parent)
  return {
    id: node.id,
    position: world.position,
    forward: world.position.clone().addScaledVector(direction, 0.9),
    target,
  }
}
