import { motionBridge } from './native'
// Fullscreen the document so the HUD survives changing renderers or opening
// a portal. Fullscreening a video on its own would hide the touch controls.
export function standalone() {
  return (
    !!motionBridge() ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function canUseFullscreen() {
  return !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen
}

export async function enterFullscreen() {
  if (standalone() || document.fullscreenElement || !canUseFullscreen()) return
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
}
