import { type AnyNodeId, removeFilmShot, sampleScenePlayback, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { animationData, animationSite } from '../scene-animation/document'
import { useSceneAnimation } from '../scene-animation/store'
import { requestMotionTransition } from './motion-edit-session'
import { motionCameras } from './motion-state'
import { stopRigAimPick } from './rig-aim-picker'
import { useRigEditor } from './rig-state'
import { useCameraStudio } from './store'

export function cameraDeletionBlocked() {
  const state = useSceneAnimation.getState()
  return !!(
    useScene.getState().readOnly ||
    state.exporting ||
    state.previewing ||
    state.renderingFilm ||
    state.sceneDraft
  )
}

export function deleteSceneCamera(id: string) {
  const scene = useScene.getState()
  const node = scene.nodes[id as AnyNodeId]
  if (node?.type !== 'scene-camera' || cameraDeletionBlocked()) return false
  const before = animationData()
  const shotId = before.shots.find((s) => s.cameraId === id)?.id
  const sources = new Set(before.sources.filter((s) => s.shotId === shotId).map((s) => s.id))
  const count = before.sequence.tracks
    .flatMap((t) => t.clips)
    .filter((c) => sources.has(c.sourceId)).length
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `删除相机「${node.name}」？将删除 ${sources.size} 个来源及 ${count} 个成片片段，保留空隙。可以撤销。`,
    )
  )
    return false
  if (!requestMotionTransition(() => deleteSceneCamera(id))) return false
  const state = useSceneAnimation.getState()
  const cameras = motionCameras()
  const index = cameras.findIndex((camera) => camera.id === id)
  const next = cameras[index + 1] ?? cameras[index - 1]
  const site = animationSite()
  const animation = animationData()
  const rig = useRigEditor.getState()
  if (rig.aimCameraId === id) stopRigAimPick()
  if (rig.poseCameraId === id || rig.selectionCameraId === id) {
    useRigEditor.setState({
      ...(rig.poseCameraId === id ? { poseCameraId: null } : {}),
      ...(rig.selectionCameraId === id ? { selectionCameraId: null, selectedControls: null } : {}),
    })
  }
  if (state.cameraId === id) {
    state.finishCameraEdit?.(false)
    useSceneAnimation.setState({
      cameraId: null,
      outputCameraId: null,
      cameraView: false,
      viewCameraId: null,
      pointId: null,
      segmentId: null,
      pathSelected: false,
      playing: false,
      navigating: false,
      pickingAnchor: null,
    })
  }
  if (state.viewCameraId === id)
    useSceneAnimation.setState({ viewCameraId: null, cameraView: false })
  if (state.outputCameraId === id) useSceneAnimation.setState({ outputCameraId: null })
  const studio = useCameraStudio.getState()
  if (studio.activeId === id) {
    useCameraStudio.setState({
      activeId: next?.id ?? null,
      ready: false,
      error: null,
      pickingFocus: false,

      outputAspect: null,
    })
  }
  // Delete the camera and its timeline references in one history entry.
  scene.applyNodeChanges({
    delete: [node.id],
    update:
      site && animation
        ? [
            {
              id: site.id,
              data: {
                animation: shotId ? removeFilmShot(animation, shotId) : animation,
              },
            },
          ]
        : [],
  })
  const viewer = useViewer.getState()
  viewer.setSelection({
    selectedIds: viewer.selection.selectedIds.filter((selected) => selected !== id),
  })
  if (viewer.hoveredId === id) viewer.setHoveredId(null)
  const current = useSceneAnimation.getState()
  if (current.open) sampleScenePlayback(current.time)
  return true
}
