import type { RootState } from '@react-three/fiber'

// With zero damping the controller can emit rest between two mouse moves.
// Its action stays active until release, even when the scene is already still.
export function isNavigating(dragging: boolean, controls: RootState['controls']) {
  if (dragging) return true
  if (!controls || !('currentAction' in controls)) return false
  return (
    typeof controls.currentAction === 'number' &&
    controls.currentAction !== 0 &&
    (!('enabled' in controls) || controls.enabled !== false)
  )
}
