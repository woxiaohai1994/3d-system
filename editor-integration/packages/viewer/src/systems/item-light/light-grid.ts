import { Vector3 } from 'three'

// One record per physical emitter: xyz and reach, linear RGB candela and
// minimum squared distance, then beam direction and outer cosine (-1 for omni).
export const stride = 12
export const textureWidth = 2048

// Compact world-space adjacency lists. There is no limit per cell and no
// camera input. A cell includes every sphere intersecting its bounding box.
// Only motion/topology changes require a rebuild, never a color change.
export function buildLightGrid(data: Float32Array, count: number) {
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = new Vector3(-Infinity, -Infinity, -Infinity)
  const p = new Vector3()
  const global: number[] = []
  for (let i = 0; i < count * stride; i += stride) {
    const r = data[i + 3]!
    if (r <= 0) {
      global.push(i / stride)
      continue
    }
    min.min(p.fromArray(data, i).subScalar(r))
    max.max(p.fromArray(data, i).addScalar(r))
  }
  if (global.length === count) {
    min.setScalar(0)
    max.copy(min)
  }
  let step = 0.65
  const size = new Vector3()
  // Large sparse sites use coarser indexing, without dropping sources.
  for (;;) {
    size.subVectors(max, min).divideScalar(step).floor().addScalar(1)
    const { x: nx, y: ny, z: nz } = size
    const cells = nx * ny * nz
    if (cells > 1_500_000) {
      step *= 2
      continue
    }
    const offsets = new Uint32Array(cells + 1)
    function visit(emit: (cell: number, light: number) => void) {
      for (let j = 0; j < count; j++) {
        const k = j * stride
        const x = (data[k]! - min.x) / step,
          y = (data[k + 1]! - min.y) / step,
          z = (data[k + 2]! - min.z) / step
        const r = data[k + 3]! / step
        if (r <= 0) continue
        const reach2 = r * r
        const down = data[k + 11]! > 0 && data[k + 9] === -1
        for (
          let c = Math.max(0, Math.floor(z - r));
          c <= Math.min(nz - 1, Math.floor(z + r));
          c++
        ) {
          const dz = Math.max(0, Math.abs(c + 0.5 - z) - 0.5)
          for (
            let b = Math.max(0, Math.floor(y - r));
            b <= Math.min(ny - 1, Math.floor(down ? y : y + r));
            b++
          ) {
            const dy = Math.max(0, Math.abs(b + 0.5 - y) - 0.5)
            const remain = reach2 - dz * dz - dy * dy
            if (remain < 0) continue
            const dx = Math.sqrt(remain)
            const end = Math.min(nx - 1, Math.floor(x + dx))
            for (let a = Math.max(0, Math.floor(x - dx)); a <= end; a++)
              emit(a + nx * (b + ny * c), j)
          }
        }
      }
    }
    visit((cell) => {
      offsets[cell + 1] = offsets[cell + 1]! + 1
    })
    offsets[0] = cells + 1 + global.length
    for (let i = 1; i <= cells; i++) offsets[i] = offsets[i]! + offsets[i - 1]!
    const length = offsets[cells]!
    // Float texel offsets remain exact up to 2^24. Use a coarser grid before
    // exceeding the texture height supported by the WebGL fallback.
    if (length > 8_388_608 && cells > 1) {
      step *= 2
      continue
    }
    const entries = new Float32Array(length)
    entries.set(offsets, global.length)
    entries.set(global)
    visit((cell, light) => {
      const at = offsets[cell]!
      entries[at] = light
      offsets[cell] = at + 1
    })
    return { min, size, step, entries, globalCount: global.length }
  }
}
