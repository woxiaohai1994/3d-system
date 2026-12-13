import {
  type AnyNode,
  getFloorStackedPosition,
  MotionKey,
  objectTracks,
  sampleScenePlayback,
  upsertAnimationTrack,
  useScene,
} from '@pascal-app/core'
import { groundMotionLevel } from '@pascal-app/viewer'
import { create } from 'zustand'
import { animationData, commitSceneAnimation } from '../scene-animation/document'
import { type SceneAnimationState, useSceneAnimation } from '../scene-animation/store'
import { objectPose } from './motion-objects'
import { objectPathData } from './motion-path-data'
import { seekMotion } from './motion-state'
import { createDrawnTrajectory } from './motion-trajectory'

type Position = [number, number, number]

type RecordingPreview = { nodeId: string; levelId: string; points: Position[] }

export const useFloorplanMoveRecordingPreview = create<{ preview: RecordingPreview | null }>(
  () => ({ preview: null }),
)

export function beginFloorplanMoveRecording(node: AnyNode) {
  const state = useSceneAnimation.getState()
  const canRecord = (state: SceneAnimationState) =>
    state.recordingMoves &&
    state.open &&
    state.workspace === 'shot' &&
    !state.playing &&
    !state.exporting &&
    !state.previewing &&
    !state.lockedIds.includes(node.id)
  if (!canRecord(state)) return null
  const level = groundMotionLevel(node, useScene.getState().nodes)
  if (!level) {
    useSceneAnimation.setState({ message: 'recording-move-ground-item' })
    return null
  }
  const track = objectTracks(animationData()).find((entry) => entry.nodeId === node.id)
  const tail = track?.points.at(-1)
  if (tail && state.time < tail.time) seekMotion(tail.time)
  const position =
    'position' in node && Array.isArray(node.position) && node.position.length === 3
      ? (node.position as Position)
      : null
  const rotation = 'rotation' in node ? node.rotation : 0
  const pose =
    objectPose(node.id) ??
    (position
      ? {
          position: getFloorStackedPosition({ node, nodes: useScene.getState().nodes, position }),
          rotation: (Array.isArray(rotation) ? rotation : [0, rotation ?? 0, 0]) as Position,
        }
      : null)
  if (!pose) return null
  const startTime = useSceneAnimation.getState().time
  let points: Position[] = [pose.position]
  let firstSampleTime: number | null = null
  let duration = 0
  let sameLevel = true
  let preview: RecordingPreview | null = null
  let disposed = false
  const clearPreview = () => {
    if (preview && useFloorplanMoveRecordingPreview.getState().preview === preview)
      useFloorplanMoveRecordingPreview.setState({ preview: null })
    preview = null
  }
  const unsubscribe = useSceneAnimation.subscribe((next) => {
    if (!canRecord(next)) dispose()
  })
  function dispose() {
    disposed = true
    unsubscribe()
    clearPreview()
  }
  return {
    dispose,
    sample(effective: AnyNode) {
      if (disposed) return
      sameLevel = effective.parentId === level.id
      if (!sameLevel) clearPreview()
      if (
        !sameLevel ||
        !('position' in effective) ||
        !Array.isArray(effective.position) ||
        effective.position.length !== 3
      )
        return
      const [x, , z] = effective.position
      const previous = points.at(-1)!
      if (Math.hypot(x - previous[0], z - previous[2]) < 0.01) return
      const now = performance.now()
      firstSampleTime ??= now
      duration = (now - firstSampleTime) / 1000
      if (points.length >= 200)
        points = points.filter((_, index) => index % 2 === 0 || index === 199)
      points = [...points, [x, pose.position[1], z]]
      preview = { nodeId: node.id, levelId: level.id, points }
      useFloorplanMoveRecordingPreview.setState({ preview })
    },
    pending() {
      return !disposed && (points.length > 1 || !sameLevel)
    },
    commit() {
      if (!sameLevel) {
        useSceneAnimation.setState({ message: 'recording-move-ground-item' })
        return false
      }
      const scene = animationData()
      const current = objectTracks(scene).find((entry) => entry.nodeId === node.id)
      if (current && current.parentId !== level.id) {
        useSceneAnimation.setState({ message: 'object-track-invalid' })
        return false
      }
      const result = createDrawnTrajectory(
        current ? objectPathData(current) : { points: [], segments: [] },
        pose,
        points,
        startTime,
        Math.max(0.25, duration),
        scene.fps,
        false,
      )
      if ('error' in result) {
        useSceneAnimation.setState({
          message: result.error === 'overlap' ? 'recording-move-overlap' : 'invalid-time',
        })
        return false
      }
      const { points: keys, segments } = result.data
      const next = upsertAnimationTrack(scene, {
        kind: 'object',
        nodeId: node.id,
        parentId: level.id,
        points: keys.map((point) => MotionKey.parse(point)),
        segments: segments.map((segment) =>
          segment.id === result.segmentId ? { ...segment, followGround: true } : segment,
        ),
      })
      if (!commitSceneAnimation(next)) return false
      const time = keys.at(-1)!.time
      useSceneAnimation.setState({
        time,
        pointId: null,
        segmentId: result.segmentId,
        message: 'recording-move-saved',
      })
      sampleScenePlayback(time)
      return true
    },
  }
}
