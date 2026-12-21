import type { CameraControlsImpl } from '@react-three/drei'
import { type OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'

type ViewportCamera = PerspectiveCamera | OrthographicCamera
export type ViewportSource = {
  camera: ViewportCamera
  target: Vector3
  controls?: CameraControlsImpl
}
let readSource: (() => ViewportSource | null) | null = null

export function registerViewportSource(read: () => ViewportSource | null) {
  readSource = read
  return () => {
    if (readSource === read) readSource = null
  }
}

export function currentViewportSource() {
  return readSource?.() ?? null
}
