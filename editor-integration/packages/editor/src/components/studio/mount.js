import { getScenePlaybackTime, StudioDocument, sampleScenePlayback } from '@pascal-app/core'
import { invalidatePlaybackShadow, useViewer } from '@pascal-app/viewer'
import { Group, PerspectiveCamera, Vector3 } from 'three'
import { markup } from './markup'
import { studioOutput } from './output'
import { performers } from './performers'
import { startStudio } from './session'
import { stageSpace } from './space'
import { createTakeWriter } from './video'
import { setupWorkspace } from './workspace'

export async function mount(frame, options) {
  const { site, source, scene, gl, alive } = options
  const initialTime = getScenePlaybackTime()
  const data = site.studio ? StudioDocument.parse(structuredClone(site.studio)) : null
  await new Promise((resolve) => {
    frame.onload = resolve
    frame.srcdoc = markup
    document.body.append(frame)
  })
  const win = frame.contentWindow
  if (!alive()) return () => {}
  const disposeWorkspace = setupWorkspace(win)
  const canvas = win.document.getElementById('view')
  const group = new Group()
  let lastAppearance,
    settle = 3
  const invalidateShadow = () => invalidatePlaybackShadow(scene)
  const cast = await performers(group, invalidateShadow, (on) => {
    if (lastAppearance !== on) {
      lastAppearance = on
      settle = 3
    }
    const state = useViewer.getState()
    if (alive() && (state.depthMode || state.textures === on))
      state.setModelAppearance(on ? 'clay' : 'materials')
  })
  if (!alive()) {
    disposeWorkspace()
    cast.dispose()
    return () => {}
  }
  let space, output, stop
  function dispose() {
    try {
      stop?.()
    } finally {
      disposeWorkspace()
      group.removeFromParent()
      cast.dispose()
      output?.dispose()
      space?.dispose()
      sampleScenePlayback(initialTime)
    }
  }
  try {
    const { camera, target } = source
    const p = camera.getWorldPosition(new Vector3())
    const d = camera.getWorldDirection(new Vector3())
    let f = 24
    if (camera.isPerspectiveCamera)
      f =
        18 /
        (Math.tan((camera.getEffectiveFOV() * Math.PI) / 360) * Math.min(camera.aspect, 16 / 9))
    else p.copy(target).addScaledVector(d, (-(camera.right - camera.left) * f) / (36 * camera.zoom))
    const start = {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: Math.atan2(-d.x, -d.z),
      pitch: Math.asin(d.y),
      f: Math.max(8, Math.min(150, f)),
    }
    const cam = new PerspectiveCamera(50, 16 / 9, 0.035, 10000)
    cam.coordinateSystem = gl.coordinateSystem
    cam.filmGauge = 36
    space = stageSpace(site, target, invalidateShadow)
    output = studioOutput(scene, gl, cam, canvas, space.clearSight, group)
    scene.add(group)
    let batchTime
    stop = startStudio(win, {
      ...options,
      ...space,
      data,
      start,
      needsRender: () => {
        if (settle <= 0) return false
        settle--
        return true
      },
      sampleScenePlayback(at) {
        // A synchronous batch of lenses shares a clock. Never skip sampling a
        // later event, export frame or a cut to a different point in time.
        if (batchTime === at && getScenePlaybackTime() === at) return
        sampleScenePlayback(at)
        output.beginSample()
        if (batchTime === undefined)
          queueMicrotask(() => {
            batchTime = undefined
            output.endSample()
          })
        batchTime = at
      },
      createTakeWriter,
      world: { ...cast, ...output, scene: group, cam },
    })
    if (document.hasFocus()) win.focus()
    return dispose
  } catch (e) {
    dispose()
    throw e
  }
}
