import { afterAll, expect, test } from 'bun:test'
import { CameraControlsImpl } from '@react-three/drei'
import * as THREE from 'three'
import {
  bindCameraNavigation,
  cameraNavigationSettings,
  EditorCameraControls,
} from '../../packages/editor/src/lib/camera-navigation'

const win = new EventTarget()
const doc = new EventTarget()
class ElementStub extends EventTarget {
  setAttribute() {}
  removeAttribute() {}
  ownerDocument = doc
  style = { cursor: '' }
  getBoundingClientRect() {
    return { x: 0, y: 0, width: 640, height: 480, left: 0, top: 0, right: 640, bottom: 480 }
  }
}
const prior = Object.getOwnPropertyDescriptors(globalThis)
const globals = { window: win, document: doc, Element: ElementStub, DOMRect: class {} }
for (const [k, v] of Object.entries(globals))
  Object.defineProperty(globalThis, k, { value: v, configurable: true })
afterAll(() => {
  for (const k of Object.keys(globals)) {
    if (prior[k]) Object.defineProperty(globalThis, k, prior[k]!)
    else Reflect.deleteProperty(globalThis, k)
  }
})
CameraControlsImpl.install({ THREE })
function sequence(button: number, betweenFrames: boolean) {
  const surface = new ElementStub()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3)
  const control = new EditorCameraControls(camera, surface as unknown as HTMLElement)
  Object.assign(control, cameraNavigationSettings)
  control.setLookAt(0, 2, 8, 0, 2, 0, false)
  control.update(0)
  const unbind = bindCameraNavigation({
    control,
    element: surface as unknown as HTMLElement,
    mode: { preview: true },
    keys: { forward: false, backward: false, left: false, right: false },
    begin() {},
    end() {},
    wheel() {},
    onOrbitPivot() {},
  })
  try {
    for (let i = 0; i < 2; i++) {
      const fields = {
        button,
        pointerType: 'mouse',
        buttons: button === 2 ? 2 : 1,
        pointerId: 1,
        clientX: 320,
        clientY: 240,
      }
      surface.dispatchEvent(Object.assign(new Event('pointerdown'), fields))
      for (let dx = 1; dx <= 4; dx++) {
        doc.dispatchEvent(
          Object.assign(new Event('pointermove'), fields, {
            clientX: 320 + dx,
            movementX: 1,
            movementY: 0,
          }),
        )
        if (!betweenFrames) control.update(0.02)
      }
      doc.dispatchEvent(Object.assign(new Event('pointerup'), fields, { buttons: 0 }))
      if (!betweenFrames) control.update(0.02)
    }
    control.update(0.02)
    return camera.position.clone()
  } finally {
    unbind()
    control.dispose()
  }
}
for (const button of [0, 2]) {
  test('rapid consecutive mouse drags preserve every delta, button ' + button, () => {
    const normal = sequence(button, false)
    expect(normal.distanceTo(new THREE.Vector3(0, 2, 8))).toBeGreaterThan(0.02)
    expect(sequence(button, true).distanceTo(normal)).toBeLessThan(0.0001)
  })
}
test('wheel reversal brakes queued movement on the first frame', () => {
  const surface = new ElementStub()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3)
  const control = new EditorCameraControls(camera, surface as unknown as HTMLElement)
  Object.assign(control, cameraNavigationSettings)
  control.setLookAt(0, 2, 8, 0, 2, 0, false)
  control.update(0)
  const wheel = (deltaY: number) =>
    surface.dispatchEvent(
      Object.assign(new Event('wheel', { cancelable: true }), {
        deltaY,
        deltaMode: 0,
        clientX: 320,
        clientY: 240,
      }),
    )
  try {
    for (let i = 0; i < 4; i++) wheel(-120)
    control.update(1 / 60)
    const before = camera.position.z
    expect(before).toBeLessThan(8)
    wheel(120)
    control.update(1 / 60)
    expect(camera.position.z).toBeGreaterThan(before)
  } finally {
    control.dispose()
  }
})
