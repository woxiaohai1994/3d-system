import { BufferGeometry, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import type { LightSettings, Vec3 } from '../schema'
import { softenWire } from '../line-form'
import type { LightLayout } from '../layout'

export function wireRuns(layout: LightLayout) {
  const runs = layout.runs.slice()
  for (const bulb of layout.bulbs) {
    const a = new Vector3(...bulb.mount),
      b = new Vector3(...bulb.position)
    if (bulb.clip || a.distanceToSquared(b) < 1e-10) continue
    if (bulb.pin) {
      const dir = new Vector3(...bulb.tangent)
      for (const side of [-1, 1]) {
        const path: Vec3[] = []
        for (let i = 0; i <= 10; i++) {
          const t = i / 10
          path.push(
            a
              .clone()
              .lerp(b, t * t)
              .addScaledVector(dir, side * (0.009 + 0.056 * (1 - t) ** 2) * Math.min(1, t * 8))
              .toArray(),
          )
        }
        runs.push(path)
      }
    } else runs.push([bulb.mount, bulb.position])
  }
  return runs
}

// Parallel-transport the cross section through bends. Twist is measured along the cable.
export function cableMesh(n: LightSettings, runs: Vec3[][], close: boolean) {
  const heavy = n.wire === 'outdoor'
  const strands = close && !heavy ? (n.wire === 'pair' ? 2 : 3) : 1
  const radius = n.cableRadius,
    twist = n.wire === 'pair' ? 0.049 : 0.032
  const sides = close ? (heavy ? 20 : 7) : 6
  const pathLength = runs.reduce(
    (total, run) =>
      total +
      run
        .slice(1)
        .reduce((s, v, i) => s + new Vector3(...v).distanceTo(new Vector3(...run[i]!)), 0),
    0,
  )
  const step = Math.max(twist / 10, pathLength / 30000)
  const xyz: number[] = [],
    idx: number[] = []
  const q = new Quaternion(),
    x = new Vector3(),
    y = new Vector3(),
    last = new Vector3(),
    dir = new Vector3(),
    p = new Vector3(),
    v = new Vector3()
  for (const run of runs) {
    const path: Vector3[] = []
    for (const a of softenWire(run, Math.max(radius * 4, 0.012))) {
      const b = new Vector3(...a)
      const prev = path.at(-1)
      if (prev) {
        if (prev.distanceToSquared(b) < 1e-12) continue
        if (strands > 1) {
          const steps = Math.ceil(prev.distanceTo(b) / step)
          for (let i = 1; i < steps; i++) path.push(prev.clone().lerp(b, i / steps))
        }
      }
      path.push(b)
    }
    if (path.length < 2) continue
    let distance = 0
    for (const [i, center] of path.entries()) {
      dir.subVectors(path[i + 1] ?? center, path[i - 1] ?? center).normalize()
      if (!dir.lengthSq()) dir.copy(last)
      if (!i)
        x.set(0, Math.abs(dir.y) < 0.98 ? 1 : 0, Math.abs(dir.y) < 0.98 ? 0 : 1)
          .cross(dir)
          .normalize()
      else {
        distance += center.distanceTo(path[i - 1]!)
        x.applyQuaternion(q.setFromUnitVectors(last, dir))
      }
      last.copy(dir)
      y.crossVectors(dir, x).normalize()
      for (let j = 0; j < strands; j++) {
        const a = Math.PI * 2 * (distance / twist + j / strands)
        const offset = strands === 1 ? 0 : radius * (strands === 2 ? 0.5 : 0.54)
        p.copy(center)
          .addScaledVector(x, offset * Math.cos(a))
          .addScaledVector(y, offset * Math.sin(a))
        const start = xyz.length / 3
        for (let k = 0; k < sides; k++) {
          const c = Math.cos((k * Math.PI * 2) / sides),
            s = Math.sin((k * Math.PI * 2) / sides)
          const r = strands === 1 ? radius : radius * (strands === 2 ? 0.51 : 0.46)
          v.copy(p)
            .addScaledVector(x, c * r)
            .addScaledVector(
              y,
              s * r * (heavy ? 0.81 * (1 + 0.21 * c * c - 0.062 * Math.exp(-42 * c * c)) : 1),
            )
          xyz.push(v.x, v.y, v.z)
          if (i) {
            const u = start + k,
              w = start + ((k + 1) % sides),
              d = sides * strands
            idx.push(u - d, w - d, w, u - d, w, u)
          }
        }
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
