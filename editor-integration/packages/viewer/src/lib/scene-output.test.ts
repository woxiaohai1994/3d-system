import { expect, test } from 'bun:test'
import { DirectionalLight, OrthographicCamera, PerspectiveCamera, Scene } from 'three'
import {
  invalidatePlaybackShadow,
  pausedViewports,
  pauseViewport,
  playbackShadows,
  sameView,
} from './scene-output'

test('clean frame reuse requires the same world pose, optics, shift and clipping planes', () => {
  const eye = new PerspectiveCamera(50, 16 / 9, 0.1, 1000)
  eye.position.set(1, 3, 5)
  eye.lookAt(0, 1, 0)
  eye.updateMatrixWorld()
  const shot = eye.clone()
  shot.position.x += 1e-12
  shot.updateMatrixWorld()
  expect(sameView(eye, shot)).toBe(true)
  shot.translateX(0.001)
  shot.updateMatrixWorld()
  expect(sameView(eye, shot)).toBe(false)
  for (const field of ['fov', 'aspect', 'near', 'far', 'zoom'] as const) {
    shot.copy(eye)
    shot[field] *= 2
    shot.updateProjectionMatrix()
    expect(sameView(eye, shot)).toBe(false)
  }
  shot.copy(eye)
  shot.projectionMatrix.elements[8] += 0.05
  expect(sameView(eye, shot)).toBe(false)
  expect(sameView(eye, new OrthographicCamera())).toBe(false)
})

test('exclusive output pauses only the owning viewport until cleanup', () => {
  const scene = new Scene()
  const resume = pauseViewport(scene)
  expect(pausedViewports.has(scene)).toBe(true)
  expect(pausedViewports.has(new Scene())).toBe(false)
  resume()
  expect(pausedViewports.has(scene)).toBe(false)
})

test('playback invalidates only the active scene shadow and releases it on resume', () => {
  const scene = new Scene()
  const resume = pauseViewport(scene)
  const shadow = new DirectionalLight().shadow
  playbackShadows.set(scene, shadow)
  invalidatePlaybackShadow(new Scene())
  expect(shadow.needsUpdate).toBe(false)
  invalidatePlaybackShadow(scene)
  expect(shadow.needsUpdate).toBe(true)
  shadow.needsUpdate = false
  resume()
  invalidatePlaybackShadow(scene)
  expect(shadow.needsUpdate).toBe(false)
})
