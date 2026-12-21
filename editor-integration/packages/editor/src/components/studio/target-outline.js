import { BATCHED_LAYER, DEFAULT_HOVER_STYLES, mergedOutline } from '@pascal-app/viewer'
import { Color } from 'three'
import { mix, texture, uniform, vec4 } from 'three/tsl'
import { RenderPipeline } from 'three/webgpu'

// Only the operator sees this layer. The camera canvas has already supplied
// the clean frame before we reuse the renderer to draw the silhouette.
export function targetOutline(scene, gl, camera, pass, canvas) {
  const doc = canvas.ownerDocument
  const layer = doc.createElement('canvas')
  layer.id = 'targetOutline'
  layer.setAttribute('aria-hidden', 'true')
  layer.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2'
  const ctx = layer.getContext('2d')
  const hovered = []
  const maskCamera = camera.clone()
  const style = DEFAULT_HOVER_STYLES.default
  const outline = mergedOutline(scene, maskCamera, {
    // Read the completed frame. A pass node here would render the world again on hover.
    sceneDepthNode: texture(pass.getTexture('depth')),
    secondaryObjects: hovered,
    secondaryEdgeThickness: uniform(1.5),
  })
  const visible = outline.secondaryVisibleEdge.mul(style.strength).saturate()
  const hidden = outline.secondaryHiddenEdge.mul(style.strength).saturate()
  const tint = (hex) => uniform(new Color(hex).convertLinearToSRGB())
  const rgb = mix(tint(style.hiddenColor), tint(style.visibleColor), visible)
  const alpha = visible.max(hidden)
  const pipeline = new RenderPipeline(gl, vec4(rgb.mul(alpha), alpha))
  pipeline.outputColorTransform = false
  return {
    draw(object, source, wide) {
      const parent = wide ? doc.getElementById('finder') : canvas.parentElement
      if (layer.parentElement !== parent) parent.append(layer)
      maskCamera.copy(camera)
      maskCamera.layers.enable(BATCHED_LAYER)
      hovered.push(object)
      try {
        pipeline.render()
        if (layer.width !== source.width || layer.height !== source.height) {
          layer.width = source.width
          layer.height = source.height
        }
        ctx.globalCompositeOperation = 'copy'
        ctx.drawImage(source, 0, 0)
        layer.hidden = false
      } finally {
        hovered.length = 0
      }
    },
    hide() {
      layer.hidden = true
    },
    dispose() {
      layer.remove()
      pipeline.dispose()
      outline.dispose()
    },
  }
}
