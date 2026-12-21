import { expect, test } from 'bun:test'
import { Euler, Vector3, InstancedMesh } from 'three'
import { wrapRise, naturalnessPatch } from './appearance'
import { makeLayout } from './layout'
import { buildLightGeometry, lampMatrix } from './geometry'
import { bulbLook } from './quick-layout'
import { LightSettings, StringLightNode } from './schema'
import { parseLightPatch } from './commands'
import { partsBounds, builtins } from './bulb-shape'
import { quickPalettes } from './presets'

const base = {
  points: [
    [0, 2, 0],
    [5, 2, 0],
  ] as LightSettings['points'],
  curve: 'straight',
  distribution: 'count',
  count: 60,
  seed: 25,
}

test('four products roundtrip at model scale without changing the selected run', () => {
  for (const [head, wire, height] of [
    ['mini', 'twist', 0.03202],
    ['c6', 'twist', 0.04772],
    ['c9', 'pair', 0.07488],
    ['s14', 'outdoor', 0.1077],
  ] as const) {
    const n = StringLightNode.parse({ ...base, ...bulbLook(head) })
    const saved = StringLightNode.parse(JSON.parse(JSON.stringify(n)))
    expect(saved.wire).toBe(wire)
    expect(saved.points).toEqual(base.points)
    expect(saved.bulbHead).toBe(head)
    const parts = builtins(saved)
    expect(partsBounds(parts).max.y).toBeCloseTo(height, 3)
    for (const p of parts) {
      p.material.dispose()
      p.geometry.dispose()
    }
    const g = buildLightGeometry(saved)
    expect(g.layout.length).toBeCloseTo(5)
    expect(g.layout.bulbs).toHaveLength(base.count)
    for (const mesh of g.group.children)
      if (mesh instanceof InstancedMesh) {
        expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true)
        expect(mesh.geometry.attributes.position!.array.every(Number.isFinite)).toBe(true)
      }
    g.dispose()
  }
})
test('lightweight heads point in all directions on strings and curtains without moving when recoloured', () => {
  for (const fixture of ['curtain', 'strand'])
    for (const head of ['mini', 'c6', 'c9'] as const) {
      const n = LightSettings.parse({ ...base, ...bulbLook(head), fixture })
      const lamps = makeLayout(n).bulbs
      const axes = lamps.map((b) => new Vector3(0, 1, 0).transformDirection(lampMatrix(n, b, 0)))
      for (const key of ['x', 'y', 'z'] as const) {
        expect(Math.min(...axes.map((p) => p[key]))).toBeLessThan(-0.6)
        expect(Math.max(...axes.map((p) => p[key]))).toBeGreaterThan(0.6)
      }
      const other = { ...n, ...quickPalettes[0]!.patch }
      expect(makeLayout(other).bulbs.map((b) => lampMatrix(other, b, 0))).toEqual(
        lamps.map((b) => lampMatrix(n, b, 0)),
      )
    }
})
test('S14 always faces world down, even when its route is tilted and moving', () => {
  const n = LightSettings.parse({
    ...base,
    ...bulbLook('s14'),
    rotation: [0.88, 0.2, 0.55],
    sway: 1,
  })
  for (const b of makeLayout(n).bulbs) {
    for (const t of [0, 1, 3]) {
      const axis = new Vector3(0, 1, 0)
        .transformDirection(lampMatrix(n, b, t))
        .applyEuler(new Euler(...n.rotation))
      expect(axis.y).toBeCloseTo(-1, 7)
    }
  }
})
test('C9 prismatic, frosted and clear lenses share a socket and clamp pivots', () => {
  const variants = ['facet', 'frost', 'clear'].map((lens) =>
    LightSettings.parse({ ...base, ...bulbLook('c9'), fixture: 'clip', lens, clipAngle: 55 }),
  )
  const ref = makeLayout(variants[0]!).bulbs
  for (const v of variants) {
    const parts = builtins(v)
    expect(parts.some((p) => p.geometry.name === 'socket')).toBe(true)
    expect(parts.some((p) => p.geometry.name === (v.lens === 'clear' ? 'glass' : v.lens))).toBe(
      true,
    )
    expect(makeLayout(v).bulbs.map((b) => b.position)).toEqual(ref.map((b) => b.position))
    for (const p of parts) {
      p.material.dispose()
      p.geometry.dispose()
    }
  }
})
test('both wraps reach the selected height and level turns rise on the return section', () => {
  expect(wrapRise(0.1, 4, true)).toBe(0)
  expect(wrapRise(0.1, 4, false)).toBe(0.1)
  expect(wrapRise(1, 4, true)).toBe(1)
})
test('rotation and sway never change size, stations or palette and removed options are rejected', () => {
  const n = LightSettings.parse({ ...base, ...bulbLook('c6'), ...quickPalettes[1]!.patch })
  const changed = makeLayout({ ...n, ...naturalnessPatch(0.8) }).bulbs
  expect(changed.map((b) => b.color)).toEqual(makeLayout(n).bulbs.map((b) => b.color))
  expect(changed.every((b) => b.scale === 1)).toBe(true)
  for (const k of ['style', 'paired', 'sizeJitter', 'irregularity', 'smart', 'arrangement'])
    expect(() => parseLightPatch({ [k]: 1 })).toThrow()
})

test('increasing scatter density fills gaps and keeps existing points and directions', () => {
  const n = LightSettings.parse({
    ...bulbLook('mini'),
    mode: 'scatter',
    distribution: 'count',
    count: 120,
    region: [2, 3, 2],
    regionShape: 'ellipsoid',
    depth: 0.18,
    minDistance: 0.05,
    seed: 113,
  })
  const low = makeLayout(n).bulbs
  const high = makeLayout({ ...n, count: 240 }).bulbs
  expect(low).toHaveLength(120)
  expect(high).toHaveLength(240)
  expect(high.slice(0, 120).map((b) => lampMatrix(n, b, 0))).toEqual(
    low.map((b) => lampMatrix(n, b, 0)),
  )
  const gaps = high.map((b, i) =>
    Math.min(
      ...high.map((c, j) =>
        i === j ? Infinity : new Vector3(...b.position).distanceTo(new Vector3(...c.position)),
      ),
    ),
  )
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
  const deviation = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length)
  expect(deviation / mean).toBeLessThan(0.28)
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(n.minDistance)
})
test('changing mesh detail keeps bulb slots and shared emission on both C9 and S14', () => {
  for (const h of ['s14', 'c9', 'mini', 'c6'] as const) {
    const n = LightSettings.parse({
      ...bulbLook(h),
      colors: ['#ee0000', '#0033ff'],
      colorRule: 'sequence',
      effect: 'twinkle',
    })
    const g = buildLightGeometry(n)
    const original = g.group.children
      .filter((m): m is InstancedMesh => m instanceof InstancedMesh)
      .map((mesh) => ({ mesh, geometry: mesh.geometry }))
    let disposed = 0
    for (const { geometry } of original)
      geometry.addEventListener('dispose', () => {
        disposed++
      })
    try {
      for (const level of [2, 0, 1, 2] as const) {
        g.setDetail(level)
        g.animate(1, 1, true)
        const glowing = g.group.children.filter(
          (m): m is InstancedMesh =>
            m instanceof InstancedMesh && m.geometry.hasAttribute('lightEmission'),
        )
        expect(glowing).toHaveLength(h === 'mini' || h === 'c6' ? 1 : 2)
        const shared = glowing[0]!.geometry.getAttribute('lightEmission')
        for (const mesh of glowing) {
          expect(mesh.geometry.getAttribute('lightEmission')).toBe(shared)
          expect(mesh.geometry.getAttribute('lampSlot').count).toBe(g.layout.bulbs.length)
        }
      }
      expect(disposed).toBe(0)
      for (const { mesh, geometry } of original) expect(mesh.geometry).toBe(geometry)
    } finally {
      g.dispose()
    }
    expect(disposed).toBe(original.length)
  }
})

test('distant patio lamps keep lamp parts and positions while reducing the shell cost', () => {
  const n = LightSettings.parse({ ...base, ...bulbLook('s14') })
  const g = buildLightGeometry(n, undefined, undefined, 1)
  try {
    const parts = g.group.children.filter((m): m is InstancedMesh => m instanceof InstancedMesh)
    const original = parts.map((m) => m.geometry)
    const matrices = parts.map((m) => m.instanceMatrix.array.slice())
    const cost = () => parts.reduce((n, m) => n + (m.geometry.index?.count ?? 0), 0)
    const medium = cost()
    g.setDetail(0)
    expect(cost()).toBeLessThan(medium / 4)
    for (const [i, m] of parts.entries()) {
      expect(m.instanceMatrix.array).toEqual(matrices[i]!)
      expect(m.geometry.name).toBe(original[i]!.name)
      expect(m.geometry.index!.count).toBeGreaterThan(0)
      expect(m.geometry.getAttribute('lightEmission')).toBe(original[i]!.getAttribute('lightEmission'))
    }
    g.setDetail(1)
    for (const [i, m] of parts.entries()) expect(m.geometry).toBe(original[i]!)
  } finally {
    g.dispose()
  }
})
