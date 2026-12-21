import { Vector3 } from 'three'
import { phases, steadySlot } from './product-program'

// Positions and relative power are immutable during animation. RGB + slot live separately.
export type Layout = {
  positions: Float32Array
  ranges: Float32Array
  down: Uint8Array
  strands?: Uint8Array
  beams?: Float32Array
}
export type Barrier = {
  x: number
  y: number
  z: number
  nx: number
  nz: number
  width: number
  height: number
}

function crosses(
  walls: Barrier[],
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
) {
  for (const w of walls) {
    const a = x - w.x,
      b = z - w.z
    const origin = a * w.nx + b * w.nz
    const d = dx * w.nx + dz * w.nz
    if (origin * (origin + d) >= 0) continue
    const t = -origin / d
    const h = y + dy * t - w.y
    const u = (a + t * dx) * w.nz - (b + t * dz) * w.nx
    if (h > 0 && h < w.height && u >= 0 && u < w.width) return true
  }
  return false
}

export function buildProductGrid(
  { positions, ranges, down, strands, beams }: Layout,
  walls: Barrier[] = [],
) {
  const count = ranges.length
  const min = new Vector3(Infinity, Infinity, Infinity),
    max = new Vector3(-Infinity, -Infinity, -Infinity)
  const p = new Vector3()
  for (let i = 0; i < count; i++) {
    const extent = Math.max(0.65, ranges[i]!)
    min.min(p.fromArray(positions, i * 4).subScalar(extent))
    max.max(p.fromArray(positions, i * 4).addScalar(extent))
  }
  if (!count) {
    min.setScalar(0)
    max.setScalar(0)
  }
  let step = 0.5
  const size = new Vector3()
  // Bound both 3D texture dimensions and sparse link storage on large sites.
  for (;;) {
    size.subVectors(max, min).divideScalar(step).ceil().addScalar(2)
    const cells = size.x * size.y * size.z
    let worst = 0
    for (let i = 0; i < count; i++) worst += (Math.floor((2 * ranges[i]!) / step) + 1) ** 3
    if (cells <= 170000 && Math.max(size.x, size.y, size.z) <= 256 && worst <= 12_000_000) break
    step *= 2
  }
  min.addScalar(-step)
  const { x: nx, y: ny, z: nz } = size
  const cells = nx * ny * nz
  const indices = new Float32Array(cells * 8 * 4)
  const rank = new Float32Array(indices.length).fill(Infinity)
  const offsets = new Uint32Array(cells + 1)
  const nearPitch = step / 2
  const local: Barrier[][] = []
  for (let i = 0; i < count; i++) {
    const k = i * 4,
      x = positions[k]!,
      y = positions[k + 1]!,
      z = positions[k + 2]!,
      energy = positions[k + 3]!
    const r = Math.max(ranges[i]!, 0.65)
    const relevant = walls.filter((w) => {
      const a = x - w.x,
        b = z - w.z,
        u = a * w.nz - b * w.nx
      return (
        Math.abs(a * w.nx + b * w.nz) < r &&
        u >= -r &&
        u <= w.width + r &&
        y >= w.y - r &&
        y <= w.y + w.height + r
      )
    })
    local.push(relevant)
    const ix = Math.floor((x - min.x) / nearPitch),
      iy = Math.floor((y - min.y) / nearPitch),
      iz = Math.floor((z - min.z) / nearPitch)
    const weight = 1 / Math.sqrt(energy)
    for (let c = Math.max(0, iz - 2); c <= Math.min(nz * 2 - 1, iz + 2); c++)
      for (let b = Math.max(0, iy - 2); b <= Math.min(ny * 2 - 1, iy + 2); b++)
        for (let a = Math.max(0, ix - 2); a <= Math.min(nx * 2 - 1, ix + 2); a++) {
          const dx = min.x + (a + 0.5) * nearPitch - x,
            dy = min.y + (b + 0.5) * nearPitch - y,
            dz = min.z + (c + 0.5) * nearPitch - z
          const d = (dx * dx + dy * dy + dz * dz) * weight
          const base = 4 * (a + 2 * nx * (b + 2 * ny * c))
          if (d >= rank[base + 3]! || crosses(relevant, x, y, z, dx, dy, dz)) continue
          let j = base + 3
          for (; j > base && rank[j - 1]! > d; j--) {
            rank[j] = rank[j - 1]!
            indices[j] = indices[j - 1]!
          }
          rank[j] = d
          indices[j] = i + 1
        }
  }
  function visit(
    accept: (cell: number, i: number, d: number, dy: number, dx: number, dz: number) => void,
  ) {
    for (let i = 0; i < count; i++) {
      const k = i * 4,
        x = positions[k]!,
        y = positions[k + 1]!,
        z = positions[k + 2]!,
        r = ranges[i]!
      const ix = (x - min.x) / step - 0.5,
        iy = (y - min.y) / step - 0.5,
        iz = (z - min.z) / step - 0.5,
        radius = r / step
      for (let c = Math.ceil(iz - radius); c <= iz + radius; c++)
        for (let b = Math.ceil(iy - radius); b <= iy + radius; b++)
          for (let a = Math.ceil(ix - radius); a <= ix + radius; a++) {
            const dx = (a - ix) * step,
              dy = (b - iy) * step,
              dz = (c - iz) * step
            const d = dx * dx + dy * dy + dz * dz
            if (d < r * r && !crosses(local[i]!, x, y, z, dx, dy, dz))
              accept(a + nx * (b + ny * c), i, d, dy, dx, dz)
          }
    }
  }
  visit((cell) => {
    offsets[cell + 1] = offsets[cell + 1]! + 1
  })
  const active = new Uint32Array(cells)
  let used = 0
  for (let i = 0; i < cells; i++) {
    if (offsets[i + 1]) active[used++] = i
    offsets[i + 1] = offsets[i + 1]! + offsets[i]!
  }
  const cursor = offsets.slice(),
    ids = new Uint32Array(offsets[cells]!),
    weights = new Float32Array(ids.length)
  // Store only a byte per link for the clay response. The nearest four lights
  // still illuminate the surface directly, independently of this diffuse field.
  const falloff = strands?.some(Boolean) ? new Uint8Array(ids.length) : null
  const angles = beams?.some((v, i) => i % 4 === 3 && v >= 0) ? new Float32Array(ids.length) : null
  visit((cell, i, d, dy, dx, dz) => {
    const j = cursor[cell]!
    cursor[cell] = j + 1
    ids[j] = i * 4
    if (angles && beams) {
      const k = i * 4
      angles[j] =
        (dx * beams[k]! + dy * beams[k + 1]! + dz * beams[k + 2]!) / Math.sqrt(d + 0.000001)
    }
    if (falloff && strands?.[i]) {
      // White paint makes even weak overlapping spill conspicuous. Limit the
      // upward lobe of hanging bulbs while retaining the pool underneath.
      const above = down[i] ? Math.max(0, dy / Math.sqrt(d + 0.04)) : 0
      // Strong bulbs otherwise saturate the whole interpolated cell on white.
      const strength = 1 / (1 + 128 * positions[i * 4 + 3]!)
      falloff[j] = Math.round((255 * strength * (1 - 0.9 * above)) / (1 + 4 * d) ** 2)
    } else if (falloff) falloff[j] = 255
    const cone = down[i] ? 0.32 + 1.65 * Math.max(0, -dy / Math.sqrt(d + 0.1375)) : 1
    const edge = 1 - d / ranges[i]! ** 2
    // Reference kernel uses half-metre units even when the atlas is coarsened.
    const boost = ranges[i]! > 2 ? 1.4 : ranges[i]! > 1 ? 1.18 : 1
    weights[j] = (positions[i * 4 + 3]! * boost * cone * 3.35 * edge) / (0.56 + 4 * d)
  })
  const baseWeights = angles && weights.slice()
  function updateBeams() {
    if (!baseWeights || !angles || !beams) return
    for (let j = 0; j < ids.length; j++) {
      const cutoff = beams[ids[j]! + 3]!
      if (cutoff < 0) continue
      const t = Math.min(
        1,
        Math.max(0, (angles[j]! - cutoff) / Math.max(0.0001, 0.39 * (1 - cutoff))),
      )
      weights[j] = baseWeights[j]! * t * t * (3 - 2 * t)
    }
  }
  updateBeams()
  // Keep one invariant coefficient alongside the animation phases.
  const bands = phases + 1
  const basis = new Float32Array(used * bands * 3)
  const diffuse = new Uint8Array(cells * 4)
  function weight(j: number, clay: boolean) {
    return clay && falloff ? weights[j]! * (falloff[j]! / 255) : weights[j]!
  }
  function bake(rgb: Float32Array, clay = false) {
    basis.fill(0)
    for (let i = 0; i < used; i++) {
      const cell = active[i]!
      for (let j = offsets[cell]!; j < offsets[cell + 1]!; j++) {
        const id = ids[j]!,
          slot = rgb[id + 3]!,
          k = (i * bands + (slot === steadySlot ? phases : slot % phases)) * 3,
          w = weight(j, clay)
        basis[k] = basis[k]! + rgb[id]! * w
        basis[k + 1] = basis[k + 1]! + rgb[id + 1]! * w
        basis[k + 2] = basis[k + 2]! + rgb[id + 2]! * w
      }
    }
  }
  function shade(rgb: Float32Array, levels: Float32Array, independent: boolean, clay = false) {
    for (let i = 0; i < used; i++) {
      const cell = active[i]!
      let r = 0,
        g = 0,
        b = 0
      if (independent) {
        for (let j = offsets[cell]!; j < offsets[cell + 1]!; j++) {
          const id = ids[j]!,
            w = weight(j, clay) * levels[rgb[id + 3]!]!
          r += w * rgb[id]!
          g += w * rgb[id + 1]!
          b += w * rgb[id + 2]!
        }
      } else {
        for (let j = 0, k = i * bands * 3; j < bands; j++, k += 3) {
          const w = j === phases ? 1 : levels[j]!
          r += basis[k]! * w
          g += basis[k + 1]! * w
          b += basis[k + 2]! * w
        }
      }
      const scale = Math.min(95, 255 / Math.max(0.001, r, g, b))
      diffuse[cell * 4] = Math.round(r * scale)
      diffuse[cell * 4 + 1] = Math.round(g * scale)
      diffuse[cell * 4 + 2] = Math.round(b * scale)
    }
    return diffuse
  }
  return {
    min,
    size,
    nearPitch,
    indices,
    used,
    links: ids.length,
    diffuse,
    bake,
    shade,
    beams,
    updateBeams,
  }
}
