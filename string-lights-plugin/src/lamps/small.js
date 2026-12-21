// Oak35 v2 · user-supplied mesh generator. Dimensions in mm, returned geometry in metres.
import * as T from 'three'
const PI = Math.PI
const cache = new Map()
export function small(head, tier) {
  const key = head * 10 + tier
  if (cache.has(key)) return cache.get(key)
  const xyz = [],
    idx = [],
    tags = [],
    tau = PI * 2
  function point(x, y, z, tag) {
    tags.push(tag)
    xyz.push(x * 0.001, y * 0.001, z * 0.001)
    return tags.length - 1
  }
  function ring(r, h, n, phase, tag, cx = 0, cy = 0) {
    const row = []
    for (let j = 0; j < n; j++) {
      const a = (tau * (j + phase)) / n
      row.push(point(cx + r * Math.cos(a), cy + r * Math.sin(a), h, tag))
    }
    return row
  }
  function wall(a, b) {
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length
      idx.push(a[j], a[k], b[k], a[j], b[k], b[j])
    }
  }
  function lathe(profile, n, tag) {
    let prev
    for (const [r, z] of profile) {
      const row = ring(r, z, n, 0, tag)
      if (prev) wall(prev, row)
      prev = row
    }
  }
  const near = tier === 2,
    mid = tier === 1
  {
    const socket = near
      ? [
          [0.01, 4.15],
          [1.21, 4.15],
          [1.28, 4.62],
          [1.27, 5.72],
          [1.24, 6.17],
          [1.3, 7],
          [1.4, 12.2],
          [1.47, 19.2],
          [1.56, 22.75],
          [1.74, 23.08],
          [2.38, 24.03],
          [2.46, 24.52],
          [2.48, 27.22],
          [2.35, 27.46],
          [0.01, 27.46],
        ]
      : mid
        ? [
            [1.22, 4],
            [1.52, 22.75],
            [2.46, 24.2],
            [2.46, 27.45],
          ]
        : [
            [1.3, 4],
            [1.58, 23],
            [2.46, 27.45],
          ]
    lathe(socket, near ? 14 : mid ? 7 : 4, 0)
    if (head === 1) {
      lathe(
        near
          ? [
              [2.41, 27.39],
              [2.55, 27.5],
              [2.58, 27.65],
              [2.58, 31.74],
              [2.52, 31.95],
              [2.39, 32],
              [0.01, 32.02],
            ]
          : [
              [2.55, 27.4],
              [2.58, 31.85],
              [0.01, 32],
            ],
        near ? 20 : mid ? 9 : 5,
        1,
      )
    } else if (near) {
      const profile = [
        [2.35, 27.4],
        [3.57, 28.2],
        [4.3, 29.49],
        [4.64, 30.94],
        [4.75, 32.42],
        [4.7, 33.95],
        [4.55, 35.46],
        [4.31, 36.98],
        [4, 38.52],
        [3.65, 40.09],
        [3.27, 41.63],
        [2.83, 43.12],
        [2.33, 44.56],
        [1.8, 45.85],
        [1.24, 46.95],
      ]
      const rows = profile.map(([r, z], i) => ring(r, z, 10, (i % 2) / 2, 2))
      for (let i = 0; i < rows.length - 2; i++) {
        const [r, z] = profile[i + 1],
          centers = ring(r - Math.min(0.77, r * 0.18), z, 10, (i % 2) / 2, 2)
        for (let j = 0; j < 10; j++) {
          const k = (j + (i % 2)) % 10,
            quad = [rows[i][j], rows[i + 1][k], rows[i + 2][j], rows[i + 1][(k + 9) % 10]]
          for (let t = 0; t < 4; t++) idx.push(quad[t], quad[(t + 1) % 4], centers[j])
        }
      }
      for (let j = 0; j < 10; j++) {
        const k = (j + 1) % 10
        idx.push(rows[0][j], rows[0][k], rows[1][j], rows[14][k], rows[14][j], rows[13][j])
      }
      lathe(
        [
          [1.24, 46.95],
          [0.9, 47.4],
          [0.4, 47.69],
          [0.01, 47.72],
        ],
        10,
        2,
      )
    } else {
      lathe(
        mid
          ? [
              [2.35, 27.4],
              [4.34, 29.6],
              [4.75, 32.42],
              [4.32, 37],
              [2.83, 43.1],
              [1.24, 46.95],
              [0.01, 47.72],
            ]
          : [
              [2.35, 27.4],
              [4.75, 32.42],
              [3.7, 40],
              [0.01, 47.72],
            ],
        mid ? 8 : 5,
        2,
      )
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('section', new T.Float32BufferAttribute(tags, 1))
  g.setIndex(idx)
  g.computeVertexNormals()
  cache.set(key, g)
  return g
}
