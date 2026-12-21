import { expect, test } from 'bun:test'
import {
  Group,
  InstancedBufferAttribute,
  type InstancedBufferGeometry,
  type Mesh,
  PerspectiveCamera,
  Scene,
} from 'three'
import { normalizeSceneLook } from '../../lib/scene-look'
import { registerViewFocus, renderWithViewFocus } from '../../lib/view-focus'
import useViewer from '../../store/use-viewer'
import { createEmitterSync, registerEmitters } from './emitters'
import { buildProductGrid } from './product-grid'
import { lampSlot, levelAt, ProductProgram } from './product-program'

const attr = (a: number[]) => new InstancedBufferAttribute(Float32Array.from(a), 3)
const strand = (id = 'a') => ({
  mesh: new Group(),
  centers: attr([0, 0, 0, 0.1, 0, 0, 0.18, 0, 0]),
  power: attr([1, 0, 0, 1, 0, 0, 0, 1, 0]),
  id,
  slots: Float32Array.of(0, 1, 2),
  down: false,
  reach: 1,
  intensity: 0.02,
  radius: 0.02,
})
test('each emitter has its own address, with no position upload on blackout, palette or equivalent pose', () => {
  const scene = new Scene(),
    pool = createEmitterSync(),
    a = strand()
  a.mesh.position.y = 3.1
  scene.add(a.mesh)
  const release = registerEmitters(scene, a)
  const light = pool.sync(scene)!
  expect(pool.stats.count).toBe(3)
  expect(light.positions.node.value.image.data[4]).toBeCloseTo(0.1)
  const index = light.index.node.value.version
  expect(pool.sync(scene)).toBeNull()
  Object.assign(a, { warm: true })
  expect(pool.sync(scene)!.flux.node.value.image.data[1]).toBeCloseTo(0.412)
  expect(pool.sync(scene)).toBeNull()
  a.power.array.fill(0)
  a.power.needsUpdate = true
  a.mesh.position.y = 3.1000000000000005
  const dark = pool.sync(scene)!
  expect(dark.index.node.value.version).toBe(index)
  expect(dark.flux.node.value.image.data[0]).toBe(0)
  expect(dark.spill.value.image.data.some(Boolean)).toBe(false)
  a.mesh.position.x = 10
  a.mesh.rotation.y = Math.PI
  const moved = pool.sync(scene)!
  expect(moved.positions.node.value.image.data[4]).toBeCloseTo(9.9)
  a.mesh.visible = false
  pool.sync(scene)
  expect(scene.getObjectByName('Product light field')).toBeUndefined()
  a.mesh.visible = true
  expect(pool.sync(scene)!.positions.node.value.image.data[4]).toBeCloseTo(9.9)
  release()
  pool.dispose()
  expect(scene.getObjectByName('Visible lamp cores')).toBeUndefined()
})
test('replacement and order are stable by strand ID, ordinary spotlights share the same field', () => {
  const scene = new Scene(),
    pool = createEmitterSync(),
    a = strand(),
    b = strand('b')
  const spot = { ...strand(), id: 'spot', slots: undefined, beam: { cosine: 0.7 } }
  scene.add(a.mesh, b.mesh, spot.mesh)
  const remove = registerEmitters(scene, a)
  registerEmitters(scene, spot)
  registerEmitters(scene, b)
  const light = pool.sync(scene)!
  expect(light.stats.count).toBe(9)
  expect(scene.children.filter((c) => 'isLight' in c)).toHaveLength(1)
  expect(light.beams.node.value.image.data[27]).toBeCloseTo(0.7)
  spot.beam.cosine = 0.97
  expect(pool.sync(scene)!.beams.node.value.image.data[27]).toBeCloseTo(0.97)
  remove()
  registerEmitters(scene, { ...a, power: attr([0, 0, 1, 0, 0, 1, 0, 0, 1]) })
  expect(pool.sync(scene)!.flux.node.value.image.data[2]).toBe(1)
  expect(pool.stats.rebuilds).toBe(1)
  b.centers.setY(0, 1)
  b.centers.needsUpdate = true
  pool.sync(scene)
  expect(pool.stats.rebuilds).toBe(2)
  pool.dispose()
})
test('blink holds reuse uploads, playback and speed changes sample absolute time and never accumulate frame error', () => {
  const p = new ProductProgram(),
    look = normalizeSceneLook({ effect: 'blink', brightness: 2 })
  p.advance(30, look, null)
  expect(p.levels[400]).toBe(4)
  expect(p.advance(30.65, { ...look, speed: 2 }, null)).toBe(false)
  expect(p.advance(30.74, look, null)).toBe(true)
  expect(p.levels[400]).toBe(0)
  p.advance(31, look, 1.65)
  expect(p.levels[400]).toBe(4)
  p.advance(31, { ...look, speed: 2 }, 0.41)
  expect(p.levels[400]).toBe(0)
  p.advance(31, { ...look, products: false }, 0)
  expect(p.levels.slice(0, -1).some(Boolean)).toBe(false)
  p.advance(31, { ...look, effect: 'twinkle' }, 1)
  const snapshot = p.levels.slice()
  expect(new Set(snapshot).size).toBeGreaterThan(5)
  p.advance(99, { ...look, effect: 'twinkle' }, 1)
  expect(p.levels).toEqual(snapshot)
  p.advance(99, { ...look, effect: 'steady' }, null)
  expect(p.levels.slice(0, -1).every((v) => v === 4)).toBe(true)
  expect(lampSlot('tree', 45, 14) % 12).toBe(2)
  expect(levelAt('wave', 0, 0)).toBeCloseTo(levelAt('wave', 2.4, 0))
  p.map.dispose()
})
test('wall crossing is rejected for nearest and broad contributions', () => {
  const base = {
    positions: Float32Array.of(0.4, 1, 0.06, 0.1),
    ranges: Float32Array.of(1),
    down: Uint8Array.of(0),
  }
  const g = buildProductGrid(base, [{ x: 0, y: 0, z: 0, nx: 0, nz: 1, width: 3, height: 3 }])
  const levels = new Float32Array(768).fill(1)
  const field = g.shade(Float32Array.of(1, 1, 1, 0), levels, true)
  const side = g.size.x * g.size.y * 4
  for (let z = 0; z < g.size.z; z++) {
    if (g.min.z + (z + 0.5) * 0.5 < 0)
      expect(field.subarray(side * z, side * (z + 1)).some(Boolean)).toBe(false)
  }
  for (let z = 0; z < g.size.z * 2; z++) {
    if (g.min.z + (z + 0.5) * 0.25 < 0)
      expect(g.indices.subarray(side * 4 * z, side * 4 * (z + 1)).some(Boolean)).toBe(false)
  }
  expect(field.some(Boolean)).toBe(true)
})
test('11,327 independent LEDs retain dense phases with bounded tables and match sparse direct evaluation', () => {
  const n = 11327,
    positions = new Float32Array(n * 4),
    rgb = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    positions.set([(i % 175) * 0.125, 1 + 0.1 * (i % 21), Math.floor(i / 175) * 0.4, 0.0028], i * 4)
    rgb.set([0.65, (i % 3) / 3, 0.4, lampSlot('row', i, i)], i * 4)
  }
  const grid = buildProductGrid({
    positions,
    ranges: new Float32Array(n).fill(1),
    down: new Uint8Array(n),
  })
  expect(grid.links).toBeGreaterThan(n)
  expect(grid.indices.length).toBeLessThanOrEqual(170000 * 8 * 4)
  grid.bake(rgb)
  const phases = Float32Array.from({ length: 768 }, (_, i) => levelAt('wave', 1, i))
  const ref = grid.shade(rgb, phases, true).slice()
  const baked = grid.shade(rgb, phases, false)
  expect(ref.every((v, i) => Math.abs(v - baked[i]!) <= 1)).toBe(true)
})

test('fixed lights remain constant when the animation bus is off in live and baked evaluation', () => {
  const grid = buildProductGrid({
    positions: Float32Array.of(0, 0, 0, 0.06, 0, 0, 0, 0.04),
    ranges: Float32Array.of(1, 1),
    down: new Uint8Array(2),
  })
  const p = new ProductProgram()
  p.advance(0, normalizeSceneLook({ products: false }), null)
  const rgb = Float32Array.of(1, 0, 0, 0, 0, 1, 0, p.levels.length - 1)
  grid.bake(rgb)
  for (const dynamic of [false, true]) {
    const out = grid.shade(rgb, p.levels, dynamic)
    expect(out.some((v, i) => i % 4 === 1 && v > 0)).toBe(true)
    expect(out.some((v, i) => i % 4 === 0 && v > 0)).toBe(false)
  }
  p.map.dispose()
})

test('counts reuse the light within capacity, texture resizes retire previous GPU bindings', () => {
  const scene = new Scene()
  const pool = createEmitterSync()
  const a = strand()
  const b = strand('b')
  scene.add(a.mesh, b.mesh)
  registerEmitters(scene, a)
  const light = pool.sync(scene)!
  const positions = light.positions.node.value
  const cores = () =>
    (scene.getObjectByName('Visible lamp cores') as Mesh<InstancedBufferGeometry>).geometry
      .instanceCount
  registerEmitters(scene, b)
  expect(pool.sync(scene)).toBe(light)
  expect(light.positions.node.value).toBe(positions)
  expect(cores()).toBe(6)
  expect(light.children).toHaveLength(1)
  b.mesh.visible = false
  expect(pool.sync(scene)).toBe(light)
  expect(cores()).toBe(3)
  b.mesh.visible = true
  b.mesh.position.x = 7
  const wider = pool.sync(scene)!
  expect(wider).not.toBe(light)
  expect(light.parent).toBeNull()
  expect(wider.positions.node.value.image.data[12]).toBe(7)
  const n = 2050
  const c = {
    ...strand('c'),
    centers: attr(Array(n * 3).fill(0)),
    power: attr(Array(n * 3).fill(1)),
    slots: new Float32Array(n),
  }
  scene.add(c.mesh)
  registerEmitters(scene, c)
  const grown = pool.sync(scene)!
  expect(grown).not.toBe(wider)
  expect(grown.positions.node.value.image.height).toBeGreaterThan(1)
  expect(cores()).toBe(n + 6)
  pool.dispose()
})

test('muting hides both the spill and cores, then resyncs edits without losing the light identity', () => {
  const scene = new Scene()
  const pool = createEmitterSync()
  const a = strand()
  scene.add(a.mesh)
  const release = registerEmitters(scene, a)
  const light = pool.sync(scene)!
  const positions = light.positions.node.value
  const gain = light.gain.value
  expect(gain).toBeGreaterThan(0)
  pool.sync(scene, 1, true, false)
  expect(light.gain.value).toBe(0)
  expect(light.getObjectByName('Visible lamp cores')?.visible).toBe(false)
  expect(pool.stats.count).toBe(0)
  a.power.setXYZ(0, 0, 0, 1)
  a.power.needsUpdate = true
  expect(pool.sync(scene)).toBe(light)
  expect(light.positions.node.value).toBe(positions)
  expect(light.gain.value).toBe(gain)
  expect(light.flux.node.value.image.data[2]).toBe(1)
  expect(pool.stats.count).toBe(3)
  pool.sync(scene, 1, true, false)
  release()
  pool.sync(scene)
  expect(light.parent).toBeNull()
  pool.dispose()
})

test('isolating a host keeps its shared lamp cores and mutes other sources without rebuilding', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const pool = createEmitterSync()
  const a = strand('a')
  const b = strand('b')
  scene.add(a.mesh, b.mesh)
  registerEmitters(scene, a)
  registerEmitters(scene, b)
  const light = pool.sync(scene)!
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    cast: () => null,
    selection: { roots: new Set([a.mesh]), ids: new Set(['a']), isolate: {} },
  })
  try {
    expect(pool.sync(scene, 1, true, true, camera)).toBe(light)
    expect(light.flux.node.value.image.data[0]).toBe(1)
    expect(light.flux.node.value.image.data[12]).toBe(0)
    expect(b.power.getX(0)).toBe(1)
    const cores = light.getObjectByName('Visible lamp cores')!
    expect(renderWithViewFocus(scene, camera, () => cores.layers.mask)).toBe(1)
  } finally {
    end()
  }
  expect(pool.sync(scene, 1, true, true, camera)).toBe(light)
  expect(light.flux.node.value.image.data[12]).toBe(1)
  expect(pool.stats.rebuilds).toBe(1)
  pool.dispose()
})

test('clay localizes strand spill without changing bulb power or rebuilding the field', () => {
  const initial = useViewer.getState()
  const scene = new Scene()
  const pool = createEmitterSync()
  const a = strand()
  scene.add(a.mesh)
  registerEmitters(scene, a)
  try {
    initial.setModelAppearance('materials')
    const light = pool.sync(scene)!
    const original = light.spill.value.image.data.slice()
    const power = light.flux.node.value.version
    initial.setModelAppearance('clay')
    expect(pool.sync(scene)).toBe(light)
    const clay = light.spill.value.image.data
    expect(clay.some((v, i) => v < original[i]!)).toBe(true)
    expect(clay.some(Boolean)).toBe(true)
    expect(pool.sync(scene)).toBeNull()
    initial.setModelAppearance('materials')
    expect(pool.sync(scene)).toBe(light)
    expect(light.spill.value.image.data).toEqual(original)
    expect(light.flux.node.value.version).toBe(power)
    expect(pool.stats.rebuilds).toBe(1)
  } finally {
    pool.dispose()
    useViewer.setState(initial)
  }
})

test('clay reduces overhead spill most above the strand and keeps fixed lights in both paths', () => {
  const grid = buildProductGrid({
    positions: Float32Array.of(0, 0, 0, 0.1, 0, 0, 0, 0.1),
    ranges: Float32Array.of(3.5, 3.5),
    down: Uint8Array.of(1, 0),
    strands: Uint8Array.of(1, 0),
  })
  const p = new ProductProgram()
  p.advance(0, normalizeSceneLook({ effect: 'steady' }), null)
  const rgb = Float32Array.of(2, 0, 0, 0, 0, 1, 0, p.levels.length - 1)
  const original = grid.shade(rgb, p.levels, true).slice()
  const clay = grid.shade(rgb, p.levels, true, true).slice()
  grid.bake(rgb, true)
  expect(grid.shade(rgb, p.levels, false, true)).toEqual(clay)
  expect(clay.every((v, i) => i % 4 !== 1 || v === original[i])).toBe(true)
  const cell = (y: number) => 4 * (8 + grid.size.x * (y + grid.size.y * 8))
  const above = cell(8), below = cell(7), far = cell(5)
  expect(clay[below]!).toBeGreaterThan(0)
  expect(clay[above]! / original[above]!).toBeLessThan(clay[below]! / original[below]!)
  expect(original[far]!).toBeGreaterThan(0)
  expect(clay[far]!).toBeLessThan(original[far]! * 0.1)
  p.map.dispose()
})
