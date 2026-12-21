import { type Camera, Vector3 } from 'three'

type Rect = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom'>

// Request a truck on the existing rig only if a panel selection is not
// reachable. Project at the support's depth so perspective and ortho agree.
export function supportPan(camera: Camera, world: Vector3, view: Rect, panel: Rect) {
  const width = view.right - view.left
  const height = view.bottom - view.top
  if (width < 100 || height < 180) return
  const p = world.clone().project(camera)
  if (Math.abs(p.z) > 1 || !Number.isFinite(p.z)) return
  const x = view.left + ((1 + p.x) * width) / 2
  const y = view.top + ((1 - p.y) * height) / 2
  const left = view.left + 44,
    right = view.right - 44
  const top = view.top + 86,
    bottom = view.bottom - 86
  let u = Math.max(left, Math.min(right, x))
  let v = Math.max(top, Math.min(bottom, y))
  if (u > panel.left - 40 && u < panel.right + 40 && v > panel.top - 30 && v < panel.bottom + 30) {
    const space = [
      [panel.left - 68, v],
      [panel.right + 68, v],
      [u, panel.top - 54],
      [u, panel.bottom + 54],
    ] as const
    const target = space
      .filter(([a, b]) => a >= left && a <= right && b >= top && b <= bottom)
      .sort(([a, b], [c, d]) => Math.hypot(a - x, b - y) - Math.hypot(c - x, d - y))[0]
    if (!target) return
    u = target[0]
    v = target[1]
  }
  if (u === x && v === y) return
  const goal = new Vector3(
    (2 * (u - view.left)) / width - 1,
    1 - (2 * (v - view.top)) / height,
    p.z,
  ).unproject(camera)
  const delta = world
    .clone()
    .sub(goal)
    .applyQuaternion(camera.getWorldQuaternion(camera.quaternion.clone()).invert())
  return [delta.x, -delta.y] as const
}
