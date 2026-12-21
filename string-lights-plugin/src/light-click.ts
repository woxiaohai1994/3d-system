import { swallowNextClick } from '@pascal-app/editor'

// Scene selection is synthesized on pointerup. Keep the focused view until
// this same release has been consumed, even when the press lasts many frames.
export function captureLightClick(
  canvas: HTMLCanvasElement,
  pointerId: number,
  finish: (accepted: boolean) => void,
) {
  const view = canvas.ownerDocument.defaultView!
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  const cancel = () => {
    controller.abort()
    finish(false)
  }
  view.addEventListener('blur', cancel, options)
  view.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === pointerId) cancel()
    },
    options,
  )
  view.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== pointerId || e.button !== 0) return
      if (e.target !== canvas) return cancel()
      controller.abort()
      e.preventDefault()
      e.stopImmediatePropagation()
      swallowNextClick(canvas)
      finish(true)
    },
    options,
  )
  return () => controller.abort()
}
