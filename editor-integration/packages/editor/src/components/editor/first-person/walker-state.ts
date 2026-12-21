import type { Vector3 } from 'three'
import { create } from 'zustand'
import type { WalkthroughView } from './entry-view'

export const cast = [
  { mesh: 'Cedar', label: 'Tall man', height: 1.8, scale: 1 },
  { mesh: 'Maple', label: 'Slim woman', height: 1.66, scale: 0.922 },
  { mesh: 'Oak', label: 'Older man', height: 1.72, scale: 0.956 },
  { mesh: 'Lilac', label: 'Older woman', height: 1.56, scale: 0.867 },
  { mesh: 'Sun', label: 'Boy', height: 1.32, scale: 0.69 },
  { mesh: 'Berry', label: 'Girl', height: 1.2, scale: 0.635 },
] as const

export const useWalker = create(() => ({
  orbitTarget: undefined as Vector3 | undefined,
  entryView: null as WalkthroughView | null,
  index: 0,
  follow: false,
  controlsHidden: false,
  seated: false,
  haptics: true,
  reconnecting: false,
}))

export function movementClip(speed: number, grounded: boolean, crouching: boolean) {
  if (!grounded) return 'Jump_Loop'
  if (crouching) return speed > 0.12 ? 'Crouch_Fwd_Loop' : 'Crouch_Idle_Loop'
  if (speed > 2.6) return 'Sprint_Loop'
  return speed > 0.12 ? 'Walk_Loop' : 'Idle_Loop'
}

export const viewKeys = { Digit1: 'eye', Digit2: 'follow', Digit3: 'drone' } as const

export function stanceHeight(capsule: readonly number[], gap: number) {
  return gap + capsule[0]! + capsule[1]! / 2
}
