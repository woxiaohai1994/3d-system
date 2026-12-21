import { CylinderGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import type { LightLayout } from '../layout'

// Each jaw follows the actual contact and slope returned by the roof fitter.
// The moulded rails leave a pair of open slots either side of the crosspiece.
export function clips(layout: LightLayout, color: string) {
  const body: Matrix4[] = [],
    metal: Matrix4[] = []
  function piece(a: Vector3, b: Vector3, side: Vector3, width: number, depth: number) {
    const axis = b.clone().sub(a).normalize()
    const z = side.clone().cross(axis).normalize()
    if (z.lengthSq() < 0.01) z.set(0, 1, 0).cross(axis).normalize()
    const x = axis.clone().cross(z)
    body.push(
      new Matrix4()
        .makeBasis(x, axis, z)
        .scale(new Vector3(width, b.distanceTo(a) + 0.001, depth))
        .setPosition(a.clone().lerp(b, 0.5)),
    )
  }
  function pin(a: Vector3, b: Vector3, r: number) {
    metal.push(
      new Matrix4().compose(
        a.clone().lerp(b, 0.5),
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()),
        new Vector3(r, a.distanceTo(b), r),
      ),
    )
  }
  for (const lamp of layout.bulbs) {
    if (!lamp.clip) continue
    const { away, parts, support } = lamp.clip
    const side = new Vector3(away[2], 0, -away[0]).normalize()
    const rails = parts.filter(
      (p) =>
        support === 'edge' &&
        p.metal &&
        p.a.distanceTo(p.b) > 0.076 &&
        Math.abs(p.a.y - p.b.y) < p.a.distanceTo(p.b) * 0.93,
    )
    if (rails.length === 2) {
      const hinge = rails[0]!.b.clone().lerp(rails[1]!.b, 0.5)
      // Two ears flanking the spring. Their center follows the contact
      // thickness, including on sloped fascia.
      for (const [i, { a, b }] of rails.entries()) {
        const outward = b.clone().sub(a).normalize()
        const grip = b.clone().addScaledVector(outward, 0.027)
        const shoulder = b.clone().lerp(hinge, 0.31).addScaledVector(outward, 0.008)
        for (const sign of [-1, 1]) {
          const offset = side.clone().multiplyScalar(sign * (i ? 0.011 : 0.006))
          piece(shoulder.clone().add(offset), hinge.clone().add(offset), side, 0.0054, 0.012)
          piece(b.clone().add(offset), shoulder.clone().add(offset), side, 0.0057, 0.009)
        }
        piece(shoulder, grip, side, 0.023, 0.007)
        for (let k = 0; k < 4; k++) {
          const mark = shoulder.clone().lerp(grip, 0.42 + 0.15 * k)
          piece(
            mark.clone().addScaledVector(outward, -0.0006),
            mark.clone().addScaledVector(outward, 0.0006),
            side,
            0.021,
            0.0088,
          )
        }
      }
      pin(
        hinge.clone().addScaledVector(side, -0.0145),
        hinge.clone().addScaledVector(side, 0.0145),
        0.0033,
      )
      for (let j = -2; j <= 2; j++)
        pin(
          hinge.clone().addScaledVector(side, 0.0016 * j - 0.00063),
          hinge.clone().addScaledVector(side, 0.0016 * j + 0.00063),
          0.0054,
        )
    }
    for (const part of parts) {
      const { a, b, radius: r, metal: isMetal } = part
      if (rails.includes(part)) {
        for (const s of [-1, 1]) {
          const lateral = side.clone().multiplyScalar(s * 0.0104)
          piece(a.clone().add(lateral), b.clone().add(lateral), side, 0.0055, 0.008)
        }
        for (const t of [0.08, 0.54, 0.95]) {
          piece(a.clone().lerp(b, t - 0.05), a.clone().lerp(b, t + 0.05), side, 0.022, 0.007)
        }
      } else if (isMetal && rails.length === 2 && a === rails[0]?.b && b === rails[1]?.b) continue
      else if (isMetal) pin(a, b, r)
      else if (Math.abs(b.clone().sub(a).normalize().dot(side)) > 0.97)
        piece(a, b, new Vector3(...away), 2 * r, 2 * r)
      else piece(a, b, side, Math.max(2 * r, 0.015), 1.65 * r)
    }
  }
  return [body, metal].flatMap((matrices, k) => {
    if (!matrices.length) return []
    const g = k ? new CylinderGeometry(1, 1, 1, 16) : new RoundedBoxGeometry(1, 1, 1, 2, 0.18)
    const m = new MeshStandardNodeMaterial(
      k ? { color: '#b4ada2', metalness: 0.8, roughness: 0.3 } : { color, roughness: 0.38 },
    )
    const mesh = new InstancedMesh(g, m, matrices.length)
    mesh.name = k ? 'clip-metal' : 'clip-body'
    matrices.forEach((mat, i) => mesh.setMatrixAt(i, mat))
    mesh.computeBoundingSphere()
    return [mesh]
  })
}
