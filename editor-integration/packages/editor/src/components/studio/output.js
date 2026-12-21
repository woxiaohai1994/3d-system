import { getSceneOutput, useViewer, viewportActive } from '@pascal-app/viewer'
import { CanvasTarget, RenderPipeline } from 'three/webgpu'
import { CameraScenePass } from './camera-scene-pass'
import { createSurround } from './surround'
import { targetOutline } from './target-outline'

export function studioOutput(scene, gl, cam, canvas, clearSight, actors) {
  const ctx = canvas.getContext('2d', { alpha: false })
  const gpu = gl.backend.isWebGPUBackend
  const primary = createLane()
  const { surface, pass } = primary
  const surround = surface && createSurround(canvas, cam)
  let monitor,
    sampled = false,
    prepared = false
  function createLane() {
    const pass = new CameraScenePass(scene, cam)
    const surface = gpu ? new CanvasTarget(document.createElement('canvas')) : null
    let owner, pipeline
    return {
      pass,
      surface,
      draw(w, h) {
        const output = getSceneOutput(scene)
        if (!pipeline || output !== owner) {
          pipeline?.dispose()
          owner = output
          pipeline = owner?.create(pass) ?? new RenderPipeline(gl, pass.getTextureNode('output'))
        }
        pass.setOutputSize(w, h)
        pipeline.render()
      },
      dispose() {
        pipeline?.dispose()
        pass.dispose()
        surface?.dispose?.()
      },
    }
  }
  let lastView, outline, previewFrame, hoveredId
  function clearHover() {
    const state = useViewer.getState()
    if (hoveredId && state.hoveredId === hoveredId) state.setHoveredId(null)
    hoveredId = null
    outline?.hide()
  }
  function hover(hit) {
    const state = useViewer.getState()
    if (hit.id !== hoveredId) {
      clearHover()
      if (hit.id) {
        hoveredId = hit.id
        state.setHoveredId(hit.id)
      }
    }
    const object = hit.object
    // Instanced plants acquire their real outline geometry on the viewer hover commit.
    if (!object.isMesh && !object.children.length) return false
    // The normal R3F pass is paused while the studio owns the viewport.
    // Newly mounted proxies still have identity world matrices until updated.
    object.updateWorldMatrix(true, true)
    if (!previewFrame) return false
    if (!surface) return render(...previewFrame.args, hit)
    const prev = gl.getCanvasTarget(),
      rt = gl.getRenderTarget(),
      mrt = gl.getMRT(),
      alpha = gl.getClearAlpha()
    try {
      gl.setCanvasTarget(surface)
      gl.setRenderTarget(null)
      gl.setMRT(null)
      gl.setClearAlpha(0)
      outline ??= targetOutline(scene, gl, previewFrame.cam, pass, canvas)
      outline.draw(object, surface.domElement, previewFrame.wide)
    } finally {
      gl.setCanvasTarget(prev)
      gl.setRenderTarget(rt)
      gl.setMRT(mrt)
      gl.setClearAlpha(alpha)
    }
    return true
  }
  const observer = new ResizeObserver(() => {
    if (
      viewportActive() &&
      lastView &&
      canvas.isConnected &&
      canvas.ownerDocument.body.classList.contains('onFloor')
    )
      render(...lastView)
  })
  if (surround) observer.observe(canvas.ownerDocument.getElementById('finder'))
  let width, height, destination
  function setSize(w, h) {
    destination = undefined
    canvas.width = w
    canvas.height = h
    width = w
    height = h
  }
  function setViewport(x, y, w, h, feed) {
    destination = feed
    width = w
    height = h
  }
  function render(focus, subject, preview = false, hovered = null) {
    const previous = gl.getCanvasTarget(),
      target = gl.getRenderTarget(),
      mrt = gl.getMRT()
    const alpha = gl.getClearAlpha(),
      tone = gl.toneMapping,
      color = gl.outputColorSpace,
      xr = gl.xr.enabled
    const restore = clearSight(cam, focus, subject, preview)
    const full = width === canvas.width && height === canvas.height
    // Keep one monitor pass for all small feeds. Alternating its size with
    // the operator view would recreate every color, depth and bloom texture.
    if (!full) monitor ??= createLane()
    const lane = full ? primary : monitor
    const surface = lane.surface
    const frameView = full ? surround?.(width, height) : null
    lastView = preview && frameView ? [focus, subject, true] : null
    const w = frameView ? frameView.w : width
    const h = frameView ? frameView.h : height
    try {
      if (surface) {
        gl.setCanvasTarget(surface)
        if (surface.domElement.width !== w || surface.domElement.height !== h)
          surface.setSize(w, h, false)
      }
      gl.setRenderTarget(null)
      gl.setMRT(null)
      gl.setClearAlpha(0)
      // Three deduplicates scene and lighting passes by frameId. The monitors,
      // thumbnails and encoder can each sample several lenses within one RAF.
      // Advance the render identity without advancing simulation time.
      const frame = gl._nodes.nodeFrame
      frame.frameId += 1
      gl.info.frame = frame.frameId
      // The world is sampled once for this synchronous group of views.
      // Actor poses and first-person visibility can still differ per lens.
      const auto = scene.matrixWorldAutoUpdate
      try {
        if (sampled && auto) {
          if (prepared) actors.updateMatrixWorld()
          else scene.updateMatrixWorld()
          prepared = true
          scene.matrixWorldAutoUpdate = false
        }
        lane.draw(w, h)
      } finally {
        scene.matrixWorldAutoUpdate = auto
      }
      // A feed must never overwrite the clean program canvas between two lenses.
      if (frameView)
        frameView.present(
          surface.domElement,
          destination?.getContext('2d', { alpha: false }) ?? ctx,
        )
      else if (destination) {
        const input = surface?.domElement ?? gl.domElement
        const top = surface ? 0 : input.height - height
        destination
          .getContext('2d', { alpha: false })
          .drawImage(input, 0, top, width, height, 0, 0, width, height)
      } else
        ctx.drawImage(
          surface?.domElement ?? gl.domElement,
          0,
          canvas.height - height,
          width,
          height,
        )
      if (preview) {
        previewFrame ??= { cam: cam.clone() }
        previewFrame.cam.copy(cam)
        previewFrame.wide = !!frameView
        previewFrame.args = [focus, subject, true]
        if (hovered) {
          outline ??= targetOutline(scene, gl, previewFrame.cam, pass, canvas)
          outline.draw(hovered.object, surface?.domElement ?? gl.domElement, !!frameView)
        } else outline?.hide()
      } else previewFrame = undefined
      return true
    } finally {
      frameView?.restore()
      restore()
      gl.setMRT(mrt)
      gl.setClearAlpha(alpha)
      if (surface) gl.setCanvasTarget(previous)
      gl.setRenderTarget(target)
      gl.toneMapping = tone
      gl.outputColorSpace = color
      gl.xr.enabled = xr
    }
  }
  return {
    beginSample() {
      sampled = true
      prepared = false
    },
    endSample() {
      sampled = false
    },
    renderer: { setSize, setViewport },
    render,
    clearHover,
    hover,
    dispose() {
      clearHover()
      observer.disconnect()
      outline?.dispose()
      monitor?.dispose()
      primary.dispose()
    },
  }
}
