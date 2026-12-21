import { swallowNextClick } from '@pascal-app/editor'
import { createSceneSurfaceQuery } from '@pascal-app/editor/surfaces'
import { type Camera, Line3, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { surfaceOffset } from './bulb-shape'
import { edgeAt, pickedFace } from './face-outline'
import type { InstallRow } from './install-plan'
import { isGlassHit, lightPointerSurface, lightVerticalDragPoint } from './placement'
import {
  bindPath,
  lineMatrix,
  manualPath,
  translateLine,
  visibleSupports,
  type Patch,
} from './placed-edit'
import { lightSurfaceScope } from './surface-scope'

export function dragLine(
  press: PointerEvent,
  camera: Camera,
  canvas: HTMLCanvasElement,
  row: InstallRow,
  anchor: Vector3,
  index: number | null,
  preview: (patch: Patch) => void,
  finish: (accept: boolean, moved: boolean) => void,
) {
  const matrix = lineMatrix(row)!
  const inverse = matrix.clone().invert()
  const n = row.settings!,
    points = visibleSupports(n)
  const bound = index === null ? n.anchors[0] : n.anchors.find((a) => a.index === index)
  const view = camera.getWorldDirection(new Vector3())
  const rect = canvas.getBoundingClientRect()
  const depth = Math.abs(anchor.clone().applyMatrix4(camera.matrixWorldInverse).z)
  const pixel =
    (2 * ('isPerspectiveCamera' in camera ? depth : 1)) /
    (rect.height * camera.projectionMatrix.elements[5]!)
  const planeNormal = bound?.normal ? new Vector3(...bound.normal).transformDirection(matrix) : view
  const plane = new Plane().setFromNormalAndCoplanarPoint(
    Math.abs(planeNormal.dot(view)) < 0.12 ? view : planeNormal,
    anchor,
  )
  const start = anchor.clone().project(camera)
  const mouse = new Vector2(start.x, start.y),
    ray = new Raycaster()
  ray.setFromCamera(mouse, camera)
  const first = ray.ray.clone()
  const query =
    index !== null &&
    createSceneSurfaceQuery({
      ...lightSurfaceScope(
        { surfaceTargets: bound ? [bound.nodeId] : n.surfaceTargets },
        row.levelId,
      ),
      batch: true,
    })
  const abort = new AbortController(),
    options = { capture: true, signal: abort.signal }
  let moved = false
  const end = (ok: boolean) => {
    if (abort.signal.aborted) return
    abort.abort()
    finish(ok, moved)
  }
  const cancel = () => end(false)
  const move = (e: PointerEvent) => {
    if (e.pointerId !== press.pointerId) return
    const dx = e.clientX - press.clientX,
      dy = e.clientY - press.clientY
    if (!moved && Math.hypot(dx, dy) < 3) return
    e.stopImmediatePropagation()
    mouse.set(start.x + (2 * dx) / rect.width, start.y - (2 * dy) / rect.height)
    ray.setFromCamera(mouse, camera)
    const hit =
      !e.altKey && !e.shiftKey && query ? lightPointerSurface(mouse, camera, rect, query) : null
    if (isGlassHit(hit)) return
    const world = e.shiftKey
      ? lightVerticalDragPoint(anchor, first, ray.ray, view, -dy * pixel)
      : ray.ray.intersectPlane(plane, new Vector3())
    if (!world) return
    let patch: Patch
    if (index === null) {
      const offset = world.applyMatrix4(inverse).sub(anchor.clone().applyMatrix4(inverse))
      patch = translateLine(n, offset)
    } else {
      if (hit) {
        const normal = new Vector3(...hit.normal)
        world.fromArray(hit.point)
        if (hit.faceIndex != null) {
          const face = pickedFace(hit.object, hit.faceIndex, hit.point)
          if (face) {
            const edge = edgeAt(face.corners, world)
            if (edge.distance < 6 * pixel) {
              const a = face.corners[edge.index]!,
                b = face.corners[(edge.index + 1) % face.corners.length]!
              new Line3(new Vector3(...a), new Vector3(...b)).closestPointToPoint(
                world,
                true,
                world,
              )
            }
          }
        }
        world.addScaledVector(normal, surfaceOffset(n, normal))
        const other = new Vector3(...points[index === 0 ? 1 : index - 1]!).applyMatrix4(matrix)
        if (Math.abs(world.y - other.y) < 9 * pixel && Math.abs(normal.y) < 0.1) world.y = other.y
        if (Math.hypot(world.x - other.x, world.z - other.z) < 7 * pixel)
          world.set(other.x, world.y, other.z)
      } else if (!e.shiftKey && !e.altKey && bound) return
      const local = world.applyMatrix4(inverse)
      if (
        points.some(
          (p, i) =>
            i !== index && Math.abs(i - index) === 1 && local.distanceTo(new Vector3(...p)) < 0.005,
        )
      )
        return
      const anchors = n.anchors.filter((a) => a.index !== index)
      if (hit)
        anchors.push({
          index,
          nodeId: hit.targetId,
          normal: hit.normal,
          localPosition: hit.localPoint,
          referencePosition: local.toArray(),
        })
      else if (bound && !e.altKey) anchors.push(bound)
      anchors.sort((a, b) => a.index - b.index)
      patch = manualPath(
        n,
        points.map((p, i) => (i === index ? local.toArray() : p)),
        anchors,
      )
    }
    moved = true
    preview(bindPath(row, patch, matrix))
  }
  window.addEventListener('pointermove', move, options)
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== press.pointerId) return
      e.preventDefault()
      e.stopImmediatePropagation()
      swallowNextClick(canvas)
      end(true)
    },
    options,
  )
  window.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === press.pointerId) cancel()
    },
    options,
  )
  window.addEventListener('blur', cancel, options)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        e.preventDefault()
        cancel()
      }
    },
    options,
  )
  return cancel
}
