// Oak35 v2 · user-supplied mesh generator. Dimensions in mm, returned geometry in metres.
import * as T from 'three'
const PI = Math.PI,
  V = T.Vector3
const cache = new Map(),
  tau = 2 * PI
// The wire runs along local X. The top hook and spring clip share a separate plane.
const hookAngle = PI / 2
export function patio(tier, shell) {
  const id = 2 * tier + Number(shell)
  if (cache.has(id)) return cache.get(id)
  const p = [],
    n = [],
    idx = [],
    parts = [],
    hi = tier === 2,
    mid = tier > 0,
    steps = [10, 28, 80][tier]
  function point(x, y, z, nx, ny, nz, tag) {
    p.push(x * 0.001, y * 0.001, z * 0.001)
    n.push(nx, ny, nz)
    parts.push(tag)
  }
  function join(a, b, N, ports = false) {
    for (let j = 0; j < N; j++) {
      const k = (j + 1) % N
      const sector = j % (N / 2),
        gap = N === 96 ? 3 : 1
      if (ports && (sector < gap || sector >= N / 2 - gap)) continue
      idx.push(a + j, b + j, b + k, a + j, b + k, a + k)
    }
  }
  // Profiles run from top to bottom. Analytic normals keep the mould seam closed.
  function lathe(profile, N, tag, cx = 0, cy = 0, angle = 0, sx = 1, sy = 1) {
    let c = Math.cos(angle),
      s = Math.sin(angle),
      prev
    for (let i = 0; i < profile.length; i++) {
      const [r, z] = profile[i],
        a = profile[Math.max(i - 1, 0)],
        b = profile[Math.min(i + 1, profile.length - 1)]
      const start = parts.length,
        dr = b[0] - a[0],
        dz = a[1] - b[1]
      for (let j = 0; j < N; j++) {
        const u = Math.cos((j * tau) / N),
          v = Math.sin((j * tau) / N)
        const x = r * u * sx,
          y = r * v * sy,
          nx = (dz * u) / sx,
          ny = (dz * v) / sy
        point(cx + c * x - s * y, cy + s * x + c * y, z, c * nx - s * ny, s * nx + c * ny, dr, tag)
      }
      if (i) join(prev, start, N, tag === 1 && z === -2.22)
      prev = start
    }
  }
  // Rounded rectangular moulding carried along the centreline of the hook or spring clip.
  function strap(points, width, depth, offset = 0, tag = 1) {
    const curve = new T.CatmullRomCurve3(points.map(([x, z]) => new V(x, offset, z)))
    const N = hi ? 16 : 8,
      K = hi ? points.length * 4 : points.length + 3
    let prev
    const pow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e)
    for (let i = 0; i <= K; i++) {
      const t = i / K,
        q = curve.getPoint(t),
        dir = curve.getTangent(t),
        start = parts.length
      for (let j = 0; j < N; j++) {
        const a = (j * tau) / N,
          u = pow(Math.cos(a), 0.47),
          v = pow(Math.sin(a), 0.47),
          w = u * width * 0.5
        const gg = pow(u, 3.25) / width
        point(
          q.x - dir.z * w,
          q.y + v * depth * 0.5,
          q.z + dir.x * w,
          -dir.z * gg,
          pow(v, 3.25) / depth,
          dir.x * gg,
          tag,
        )
      }
      if (i) join(start, prev, N)
      if (!i || i === K) for (let j = 1; j < N - 1; j++) idx.push(start, start + j, start + j + 1)
      prev = start
    }
  }
  if (shell) {
    // Cubic Bezier meridian. Shallow shoulder into full radius, with a rounded pole.
    const profile = []
    function cubic(a, b, c, d, steps) {
      for (let i = 0; i < steps; i++) {
        const u = i / steps,
          v = 1 - u
        profile.push(
          a.map(
            (x, k) =>
              v * v * v * x + 3 * u * v * v * b[k] + 3 * u * u * v * c[k] + u * u * u * d[k],
          ),
        )
      }
    }
    cubic([15.4, -37.4], [19.4, -46], [27.9, -69.6], [27.9, -80.1], [3, 10, 32][tier])
    cubic([27.9, -80.1], [27.9, -95.8], [15.8, -107.7], [0, -107.7], [4, 12, 36][tier])
    profile.push([0, -107.7])
    lathe(profile, steps, 5)
    if (hi)
      lathe(
        [
          [4.8, -106.2],
          [3.9, -106.8],
          [1.4, -107],
          [0, -107],
        ],
        28,
        7,
      )
  } else {
    lathe(
      mid
        ? [
            [0, 7.1],
            [13.8, 7.1],
            [14.15, 7],
            [14.35, 6.8],
            [14.35, 5.65],
            [14.18, 5.42],
            [13.94, 5.32],
            [13.94, 5.1],
            [13.97, 2.22],
            [14.02, -2.22],
            [14.22, -17.9],
            [14.18, -18.4],
            [14, -18.88],
            [13.72, -19.1],
            [0, -19.1],
          ]
        : [
            [0, 7],
            [14, 7],
            [14.3, -19],
            [0, -19],
          ],
      hi ? 96 : steps,
      1,
    )
    lathe(
      mid
        ? [
            [0, -18.96],
            [14.3, -18.96],
            [14.95, -19.26],
            [15.28, -19.8],
            [15.45, -20.2],
            [15.69, -33.9],
            [15.9, -35.5],
            [16.62, -37.94],
            [16.96, -38.36],
            [16.95, -38.88],
            [16.67, -39.06],
            [15.3, -39.06],
            [14.9, -38.8],
            [0, -38.8],
          ]
        : [
            [0, -19],
            [15.5, -19],
            [16.85, -39],
            [0, -39],
          ],
      steps,
      2,
    )
    if (mid) {
      // Two real rectangular apertures in the cylindrical wall with recessed returns.
      // The interior bore stays open end-to-end, including under the clip.
      const seg = hi ? 96 : steps,
        w = hi ? 3 : 1
      for (let side of [-1, 1]) {
        function throat(rx, ry, top, bot, tag, depth) {
          const first = parts.length
          for (let level of [1, -1]) {
            for (let j = -w; j <= w; j++) {
              const u = (j * tau) / seg,
                r = level === 1 ? rx : ry
              point(
                side * r * Math.cos(u),
                r * Math.sin(u),
                level === 1 ? top : bot,
                side * depth,
                (-j / w) * 0.3,
                -level,
                tag,
              )
            }
          }
          return first
        }
        const rim = throat(13.97, 14.02, 2.22, -2.22, 1, 0.72)
        const bevel = throat(13.67, 13.7, 1.99, -1.99, 1, 0.18)
        // Never interpolate a body material ID into the liner. Intermediate IDs
        // include the emissive filament. Duplicate the boundary for a hard seam.
        const inner = throat(13.67, 13.7, 1.99, -1.99, 8, 0)
        const deep = throat(12.7, 12.7, 1.99, -1.99, 8, 0)
        const size = w * 2 + 1,
          seal = parts.length
        // Taper the black liner under the jacket so no view can see through
        // both apertures. The cable itself is continuous through the socket.
        for (let j = 0; j < size * 2; j++) {
          const y = p[3 * (deep + j) + 1],
            z = p[3 * (deep + j) + 2]
          const a = Math.atan2(z, y)
          point(side * 12.42, 1.8 * Math.cos(a), 1.31 * Math.sin(a), side, 0, 0, 8)
        }
        for (const [a, b] of [
          [rim, bevel],
          [inner, deep],
          [deep, seal],
        ]) {
          for (let j = 0; j < size * 2; j++) {
            const k = j === size - 1 ? size * 2 - 1 : j === size ? 0 : j < size ? j + 1 : j - 1
            idx.push(a + j, a + k, b + k, a + j, b + k, b + j)
          }
        }
      }
      const hookStart = parts.length
      strap(
        [
          [3.7, 6.4],
          [3.7, 11.7],
          [3.6, 16.85],
          [2.4, 19.6],
          [0.2, 20.94],
          [-2.4, 20.76],
          [-4.56, 19.15],
          [-5.43, 16.76],
          [-5.36, 14.05],
          [-5.76, 12.89],
          [-6.8, 12.3],
        ],
        2.38,
        3.34,
      )
      strap(
        [
          [-4.1, 6.3],
          [-4.1, 9.85],
          [-4.27, 10.5],
          [-5.12, 10.58],
        ],
        1.63,
        2.7,
      )
      strap(
        [
          [-12.1, 6.16],
          [-17.6, 6.14],
          [-20.91, 5.04],
          [-23.1, 2.45],
          [-23.9, -0.87],
          [-23.25, -4.48],
          [-20.31, -10],
          [-16.01, -17.7],
          [-15.68, -20.38],
          [-16.73, -22.74],
          [-18.87, -23.83],
        ],
        1.92,
        3.15,
        0,
      )
      for (let i = 3 * hookStart; i < p.length; i += 3)
        for (const arr of [p, n]) {
          const x = arr[i],
            y = arr[i + 1]
          arr[i] = x * Math.cos(hookAngle) - y * Math.sin(hookAngle)
          arr[i + 1] = x * Math.sin(hookAngle) + y * Math.cos(hookAngle)
        }
      for (let j = 0; j < 8; j++) {
        const a = (tau * j) / 8,
          c = Math.cos(a),
          s = Math.sin(a)
        // On the side facing the viewer when the hook opens left, the slot
        // interrupts the centre of the vertical flute directly below the lid.
        if (j % 4 === 0) {
          lathe(
            [
              [0, -2.25],
              [0.95, -2.25],
              [1, -2.5],
              [1, -14],
              [0.92, -15.1],
              [0.62, -15.96],
              [0.1, -16.4],
              [0, -16.4],
            ],
            hi ? 24 : 10,
            1,
            c * 13.87,
            0,
            a,
            1.03,
            2.73,
          )
          lathe(
            [
              [0, 5.7],
              [1, 5.54],
              [1, 2.47],
              [0.95, 2.26],
              [0, 2.26],
            ],
            hi ? 24 : 10,
            1,
            c * 13.87,
            0,
            a,
            1.03,
            2.73,
          )
          continue
        }
        lathe(
          [
            [0, 5.85],
            [1, 5.66],
            [1, 5.21],
            [1, -13.98],
            [0.94, -14.77],
            [0.75, -15.56],
            [0.47, -16.15],
            [0.05, -16.44],
            [0, -16.44],
          ],
          hi ? 24 : 10,
          1,
          c * 13.83,
          s * 13.83,
          a,
          1.07,
          2.72,
        )
      }
      if (hi)
        for (let j = 0; j < 4; j++)
          for (let k = -2; k <= 2; k++) {
            const a = (tau * (j + 0.5)) / 4 + k * 0.188
            lathe(
              [
                [0, -19.35],
                [0.8, -19.61],
                [1, -20.27],
                [1, -32.18],
                [0.89, -32.69],
                [0.59, -33.01],
                [0, -33.19],
              ],
              14,
              2,
              15.4 * Math.cos(a),
              15.4 * Math.sin(a),
              a,
              1.03,
              1.15,
            )
          }
    }
    // A single straight emitter and its separate fine return lead.
    const r = [1.82, 1.34, 1.26][tier]
    lathe(
      [
        [0, -42.5],
        [r * 0.74, -42.9],
        [r, -43.69],
        [r, -78.72],
        [r * 0.77, -79.6],
        [0, -80.02],
      ],
      hi ? 24 : 8,
      3,
    )
    if (mid) {
      lathe(
        [
          [0, -38.4],
          [0.46, -38.4],
          [0.46, -43.4],
          [0, -43.4],
        ],
        10,
        4,
      )
      strap(
        [
          [0, -79.45],
          [0, -81.41],
          [-0.49, -82],
          [-3.51, -82],
          [-4.06, -81.62],
          [-4.06, -38.1],
        ],
        0.39,
        0.39,
        0.36,
        4,
      )
      lathe(
        [
          [0, -38.6],
          [3.96, -38.6],
          [3.96, -41.55],
          [3.68, -41.9],
          [0, -41.9],
        ],
        24,
        6,
      )
      if (hi)
        lathe(
          [
            [0, -79.89],
            [0.62, -79.89],
            [0.62, -80.4],
            [0, -80.4],
          ],
          12,
          4,
        )
    }
  }
  const g = new T.BufferGeometry()
  for (const [key, data, k] of [
    ['position', p, 3],
    ['normal', n, 3],
    ['role', parts, 1],
  ])
    g.setAttribute(key, new T.Float32BufferAttribute(data, k))
  g.setIndex(idx)
  g.normalizeNormals()
  cache.set(id, g)
  return g
}
