import { expect, test } from 'bun:test'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { supportPan } from './support-pan'

const view = { left: 340, right: 1140, top: 0, bottom: 720 }
const panel = { left: 804, right: 1124, top: 80, bottom: 620 }

for (const camera of [
  new OrthographicCamera(-4, 4, 3.6, -3.6, 0.01, 100),
  new PerspectiveCamera(50, 800 / 720, 0.01, 100),
]) {
  test(`${camera.type} reveals a covered support without rotating or moving an already visible one`, () => {
    camera.position.set(3, 4, 6)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const center = new Vector3()
    expect(supportPan(camera, center, view, panel)).toBeUndefined()
    const hidden = new Vector3(0.27, 0.1, center.project(camera).z).unproject(camera)
    const pan = supportPan(camera, hidden, view, panel)!
    expect(pan[0]).toBeGreaterThan(0)
    expect(pan[1]).toBeCloseTo(0, 6)
    camera.translateX(pan[0])
    camera.translateY(-pan[1])
    camera.updateMatrixWorld()
    const point = hidden.clone().project(camera)
    expect(view.left + 400 * (point.x + 1)).toBeCloseTo(736, 5)
    expect(point.y).toBeCloseTo(0.1, 6)
    expect(supportPan(camera, hidden, view, panel)).toBeUndefined()
    const movedPanel = { ...panel, left: 350, right: 700 }
    const underLeft = new Vector3(-0.35, 0.3, point.z).unproject(camera)
    expect(supportPan(camera, underLeft, view, movedPanel)![0]).toBeLessThan(0)
    const outside = new Vector3(0, -1.1, point.z).unproject(camera)
    expect(supportPan(camera, outside, view, panel)![1]).toBeGreaterThan(0)
  })
}
