import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Photo reconstruction, mm. +Y runs from the wire seat to the lens tip.
// The small retaining hook belongs to the socket, independent of the eave clip.
type Profile = [number, number][]
export const c9Lens: Profile = [
  [9.2, 26.5],
  [10.1, 27.6],
  [11.6, 30],
  [13.1, 33.6],
  [14.1, 37.4],
  [14.45, 41.4],
  [14.28, 45.4],
  [13.65, 49.5],
  [12.65, 53.6],
  [11.23, 57.7],
  [9.54, 61.8],
  [7.7, 65.75],
  [5.62, 69.45],
  [3.63, 72.35],
  [2.04, 74.03],
  [1.05, 74.66],
  [0, 74.88],
]
function turn(profile: Profile, sides: number) {
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    sides,
  )
}
function wire(points: number[][], r: number, sides = 8) {
  return new TubeGeometry(
    new CatmullRomCurve3(points.map((a) => new Vector3(...a))),
    points.length * 4,
    r,
    sides,
    false,
  )
}
function combine(parts: BufferGeometry[]) {
  const result = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  return result
}
function diamondLens() {
  const p: number[] = []
  const sides = 16
  function ring(i: number, j: number, recess = 0) {
    const [r, y] = c9Lens[i]!
    const a = (Math.PI * 2 * j) / sides
    return [(r - recess) * Math.sin(a), y, (r - recess) * Math.cos(a)]
  }
  const last = c9Lens.length - 2
  for (let j = 0; j < sides; j++) {
    for (let i = 0; i < last - 1; i++) {
      const k = j + (i % 2) * 0.5
      const v = [ring(i, k), ring(i + 1, k + 0.5), ring(i + 2, k), ring(i + 1, k - 0.5)]
      const c = ring(i + 1, k, Math.min(1.46, c9Lens[i + 1]![0] * 0.16))
      for (let m = 0; m < 4; m++) p.push(...v[m]!, ...v[(m + 1) % 4]!, ...c)
    }
    p.push(...ring(0, j), ...ring(0, j + 1), ...ring(1, j + 0.5))
    const k = j + (last % 2) * 0.5
    p.push(...ring(last, k + 1), ...ring(last, k), ...ring(last - 1, k + 0.5))
    p.push(...ring(last, k), ...ring(last, k + 1), ...ring(last + 1, k))
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.computeVertexNormals()
  return g
}
export function c9(tier: number, facet: boolean) {
  const high = tier === 2,
    sides = [10, 28, 64][tier]!
  const base = turn(
    tier
      ? [
          [0, -2],
          [7.5, -2],
          [8.2, -1.6],
          [8.35, -1],
          [8.42, 2],
          [8.95, 4],
          [9.4, 17.4],
          [9.88, 19],
          [10.3, 19.45],
          [10.75, 19.65],
          [11.32, 20.2],
          [11.5, 21],
          [11.5, 26],
          [11.4, 26.5],
          [10.94, 26.93],
          [9.12, 26.93],
          [9.05, 26.6],
          [0, 26.6],
        ]
      : [
          [0, -2],
          [8, -2],
          [9.6, 19],
          [11.5, 20],
          [11.5, 27],
          [0, 27],
        ],
    sides,
  )
  const green: BufferGeometry[] = [base]
  if (tier) {
    const hook = wire(
      [
        [8, 2, 0],
        [13, 2, 0],
        [14.8, 3.1, 0],
        [14.92, 5.6, 0],
        [13.5, 11, 0],
        [12.55, 15.4, 0],
        [13.4, 17.1, 0],
        [15.9, 17.4, 0],
      ],
      1.05,
      high ? 16 : 8,
    )
    hook.scale(1, 1, 2.5)
    green.push(hook)
    for (let i = 0; i < 16; i++) {
      const flute = turn(
        [
          [0, 3.7],
          [0.72, 4.18],
          [0.94, 5.15],
          [0.98, 18.25],
          [0.76, 19.52],
          [0, 19.8],
        ],
        high ? 12 : 6,
      )
      flute
        .scale(0.95, 1, 1.18)
        .rotateZ(-0.043)
        .translate(8.56, 0, 0)
        .rotateY((Math.PI * i) / 8)
      green.push(flute)
    }
    for (const sign of [-1, 1]) {
      green.push(new CylinderGeometry(2.8, 2.3, 5, 12).translate(0, 0.35, sign * 6.3))
    }
  }
  const ferrule = turn(
    [
      [0, 26.7],
      [9.6, 26.7],
      [9.8, 27],
      [9.72, 27.54],
      [8.25, 27.85],
      [6.25, 28.2],
      [5.3, 29.85],
      [0, 29.85],
    ],
    sides,
  )
  const conductors: BufferGeometry[] = [ferrule]
  if (tier)
    conductors.push(
      wire(
        [
          [0, 29, 0],
          [0, 34, 0],
        ],
        0.46,
      ),
      wire(
        [
          [-3.3, 29, 0],
          [-3.65, 58, 0],
          [-3.5, 60.5, 0],
          [-2.4, 61.2, 0],
          [0, 60.7, 0],
          [0, 58, 0],
        ],
        0.246,
      ),
    )
  const diode = turn(
    [
      [0, 33],
      [0.9, 33.5],
      [1.12, 34],
      [1.12, 57.7],
      [0.72, 58.5],
      [0, 59],
    ],
    high ? 24 : 8,
  )
  const shell = facet && tier ? diamondLens() : turn(c9Lens, sides)
  return [diode, combine(green), combine(conductors), shell].map((g) =>
    g.scale(0.001, 0.001, 0.001),
  )
}

export function stake() {
  const parts: BufferGeometry[] = [
    turn(
      [
        [0, -280],
        [0.6, -279],
        [4.2, -246],
        [5.25, -18],
        [8.6, -11],
        [10.95, -9],
        [11.52, -8.2],
        [11.52, -4],
        [11.12, -3.3],
        [7, -3],
        [7, 0],
        [0, 0],
      ],
      24,
    ),
  ]
  for (let i = 0; i < 4; i++)
    parts.push(
      turn(
        [
          [0, -249],
          [1.55, -210],
          [2, -15],
          [0, -10],
        ],
        8,
      )
        .scale(1.3, 1, 0.58)
        .translate(4.1, 0, 0)
        .rotateY((i * Math.PI) / 2),
    )
  for (const sign of [-1, 1])
    parts.push(
      wire(
        [
          [sign * 11, -7, 0],
          [sign * 11.4, -3, 0],
          [sign * 10, 2, 0],
          [sign * 8.4, 4, 0],
        ],
        1.2,
      ).scale(1, 1, 2.8),
    )
  return combine(parts).scale(0.001, 0.001, 0.001)
}
