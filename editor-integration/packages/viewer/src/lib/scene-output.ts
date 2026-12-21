import type { Camera, LightShadow, Matrix4, Scene } from 'three'
import type { PassNode, RenderPipeline } from 'three/webgpu'
import { invalidateLighting } from './lighting-demand'

export type SceneOutput = {
  frame: number
  shared: (camera: Camera) => RenderPipeline | null
  create: (
    source: PassNode,
    aperture?: PassNode,
  ) => {
    render(): void
    dispose(): void
  }
  dispose(): void
}

// One owner per mounted viewer. The renderer, scene and live atmosphere stay with it.
export const sceneOutputs = new WeakMap<Scene, SceneOutput>()
export function getSceneOutput(scene: Scene) {
  return sceneOutputs.get(scene)
}

export const pausedViewports = new WeakSet<Scene>()

// The key light owns the shadow texture. A second view of the same sample
// can share it unless the caller has changed the visible casters.
export const playbackShadows = new WeakMap<Scene, LightShadow>()

export function invalidatePlaybackShadow(scene: Scene) {
  const shadow = playbackShadows.get(scene)
  if (shadow) shadow.needsUpdate = true
}

export function pauseViewport(scene: Scene) {
  pausedViewports.add(scene)
  return () => {
    playbackShadows.delete(scene)
    pausedViewports.delete(scene)
    invalidateLighting(scene)
  }
}

export function sameView(a: Camera, b: Camera) {
  const close = (x: Matrix4, y: Matrix4) =>
    x.elements.every((v, i) => Math.abs(v - y.elements[i]!) < 1e-6)
  return close(a.matrixWorld, b.matrixWorld) && close(a.projectionMatrix, b.projectionMatrix)
}
