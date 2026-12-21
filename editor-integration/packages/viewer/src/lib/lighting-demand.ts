import {
  getScenePlaybackTime,
  sceneRegistry,
  useInteractive,
  useLiveNodeOverrides,
  useLiveTransforms,
  useScene,
} from '@pascal-app/core'
import { useEffect, useMemo } from 'react'
import { type Camera, Matrix4, type Scene, Vector3 } from 'three'
import type { SceneAtmosphereSource } from '../components/viewer/scene-atmosphere'
import useViewer from '../store/use-viewer'
import { getSceneLook } from './scene-look'

const changed = new WeakMap<Scene, number>()
export function invalidateLighting(scene: Scene) {
  changed.set(scene, performance.now())
}

// Only a deliberately still, lit shot can sleep. Simulation, controls, the
// playback clock and native editor systems keep ticking while GPU work rests.
export function useLightingDemand(scene: Scene, camera: Camera, sky: SceneAtmosphereSource | null) {
  const check = useMemo(() => {
    const view = new Matrix4(),
      projection = new Matrix4(),
      sun = new Vector3()
    let revision = -1
    return () => {
      const v = useViewer.getState()
      const look = getSceneLook()
      if (
        !sky?.stationary ||
        look.effect !== 'steady' ||
        v.shading !== 'rendered' ||
        v.isExporting ||
        v.cameraDragging ||
        v.inputDragging ||
        v.walkthroughMode ||
        v.hoveredId ||
        v.selection.selectedIds.length ||
        getScenePlaybackTime() !== null ||
        useLiveTransforms.getState().transforms.size ||
        useLiveNodeOverrides.getState().overrides.size ||
        sceneRegistry.revision !== revision ||
        !sun.equals(sky.sunDirection) ||
        !view.equals(camera.matrixWorld) ||
        !projection.equals(camera.projectionMatrix)
      ) {
        view.copy(camera.matrixWorld)
        projection.copy(camera.projectionMatrix)
        revision = sceneRegistry.revision
        if (sky) sun.copy(sky.sunDirection)
        invalidateLighting(scene)
        return true
      }
      return performance.now() - (changed.get(scene) ?? 0) < 1600
    }
  }, [scene, camera, sky])
  useEffect(() => {
    const wake = () => invalidateLighting(scene)
    wake()
    const release = [
      useScene.subscribe(wake),
      useViewer.subscribe(wake),
      useInteractive.subscribe(wake),
    ]
    const events = [
      'pointerdown',
      'pointermove',
      'pointerup',
      'keydown',
      'wheel',
      'resize',
      'focus',
      'pageshow',
      'visibilitychange',
    ]
    for (const name of events) window.addEventListener(name, wake, { capture: true, passive: true })
    return () => {
      for (const off of release) off()
      for (const name of events) window.removeEventListener(name, wake, true)
    }
  }, [scene])
  return check
}
