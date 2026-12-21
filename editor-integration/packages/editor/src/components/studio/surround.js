// The operator sees the space beyond the recorded gate. Keep projection, picking,
// anchors and encoding in gate coordinates and render both views in a single pass.
export function createSurround(canvas, camera) {
  const doc = canvas.ownerDocument
  const win = doc.defaultView
  const backdrop = doc.createElement('canvas')
  backdrop.id = 'surround'
  backdrop.setAttribute('aria-hidden', 'true')
  doc.getElementById('finder').prepend(backdrop)
  const ctx = backdrop.getContext('2d', { alpha: false })
  const stage = doc.getElementById('stage')
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave']) {
    backdrop.addEventListener(type, (e) => {
      canvas.dispatchEvent(new win.PointerEvent(type, e))
    })
  }
  backdrop.oncontextmenu = (e) => e.preventDefault()
  backdrop.addEventListener(
    'wheel',
    (e) => {
      if (!stage.dispatchEvent(new win.WheelEvent('wheel', e))) e.preventDefault()
    },
    { passive: false },
  )

  function begin(width, height) {
    if (!doc.body.classList.contains('onFloor') || doc.getElementById('progress').open) return
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const bounds = backdrop.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const scale = Math.min(width / rect.width, 1920 / bounds.width, 1200 / bounds.height)
    const w = Math.ceil(bounds.width * scale)
    const h = Math.ceil(bounds.height * scale)
    const scaleX = w / bounds.width
    const scaleY = h / bounds.height
    const x = (rect.left - bounds.left) * scaleX
    const y = (rect.top - bounds.top) * scaleY
    const gateWidth = rect.width * scaleX
    const gateHeight = rect.height * scaleY
    if (backdrop.width !== w || backdrop.height !== h) {
      backdrop.width = w
      backdrop.height = h
    }
    const prev = camera.view
    const offsetX = prev?.enabled ? prev.offsetX / prev.fullWidth : 0
    const offsetY = prev?.enabled ? prev.offsetY / prev.fullHeight : 0
    const aspect = camera.aspect
    camera.view = null
    camera.setViewOffset(
      gateWidth,
      gateHeight,
      offsetX * gateWidth - x,
      offsetY * gateHeight - y,
      w,
      h,
    )
    return {
      w,
      h,
      present(source, target) {
        ctx.drawImage(source, 0, 0, w, h)
        target.drawImage(source, x, y, gateWidth, gateHeight, 0, 0, width, height)
      },
      restore() {
        camera.view = prev
        camera.aspect = aspect
        camera.updateProjectionMatrix()
      },
    }
  }
  return begin
}
