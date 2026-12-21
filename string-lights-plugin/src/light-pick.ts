import { Box3, Sphere, Vector3, type Object3D } from 'three'
import type { LightLayout } from './layout'
import type { Vec3 } from './schema'

// Hit the visible wire runs and lamp centers, leaving gaps and the inside of loops empty.
export function lightHitArea(
  layout: LightLayout,
  wire: boolean,
  height: () => number,
): Object3D['raycast'] {
  const runs = wire ? layout.runs : []
  const points = layout.bulbs
  const box = new Box3(),
    a = new Vector3(),
    b = new Vector3(),
    p = new Vector3(),
    best = new Vector3()
  for (const run of runs) for (const v of run) box.expandByPoint(a.fromArray(v))
  for (const lamp of points) box.expandByPoint(a.fromArray(lamp.position))
  const bounds = box.getBoundingSphere(new Sphere()),
    sphere = new Sphere()
  return function (this: Object3D, cast, hits) {
    const { camera, ray } = cast
    if (!camera || box.isEmpty()) return
    for (let o: Object3D | null = this; o; o = o.parent) if (!o.visible) return
    const projection = camera.projectionMatrix.elements
    const radius = 12 / (Math.abs(projection[5]!) * Math.max(1, height()))
    const perspective = projection[15] === 0
    sphere.copy(bounds).applyMatrix4(this.matrixWorld)
    sphere.radius +=
      radius * (perspective ? ray.origin.distanceTo(sphere.center) + sphere.radius : 1)
    if (!ray.intersectsSphere(sphere)) return
    let score = radius * radius,
      distance = Infinity
    const consider = (d: number, point: Vector3) => {
      const depth = ray.direction.dot(a.copy(point).sub(ray.origin))
      if (depth <= 0 || depth < cast.near || depth > cast.far) return
      const error = perspective ? d / (depth * depth) : d
      if (error > score || (error === score && depth >= distance)) return
      score = error
      distance = depth
      best.copy(point)
    }
    const world = (v: Vec3, out: Vector3) => out.fromArray(v).applyMatrix4(this.matrixWorld)
    for (const run of runs)
      for (let i = 1; i < run.length; i++) {
        const d = ray.distanceSqToSegment(world(run[i - 1]!, a), world(run[i]!, b), undefined, p)
        consider(d, p)
      }
    for (const lamp of points) {
      world(lamp.position, b)
      consider(ray.distanceSqToPoint(b), b)
      if (wire && !lamp.clip) {
        const d = ray.distanceSqToSegment(world(lamp.mount, a), b, undefined, p)
        consider(d, p)
      }
    }
    if (Number.isFinite(distance)) hits.push({ distance, point: best.clone(), object: this })
  }
}
