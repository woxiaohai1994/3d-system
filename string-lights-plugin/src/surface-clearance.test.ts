import { expect, test } from 'bun:test'
import {
  createBoundedSurfaceProximityQuery,
  createSurfaceProximityQuery,
  surfacesIntersect,
} from '@pascal-app/viewer'
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Line3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
} from 'three'
import { builtinCapsule, builtins, measuredShells, socketSnap } from './bulb-shape'
import {
  buildLightGeometry,
  calibratedLampBounds,
  lampCollisionBounds,
  lampMatrix,
} from './geometry'
import { LightSettings } from './schema'
import { checkLightSurfaceClearance } from '../test/clearance-probe'

const wall = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial())
const query = createSurfaceProximityQuery()
const proximity = (segment: Parameters<typeof query>[0], radius: number) =>
  query(segment, radius, [{ id: 'wall', object: wall }])
const check = (settings: LightSettings) =>
  checkLightSurfaceClearance(settings, new Matrix4(), lampCollisionBounds(settings), proximity)

test('wire thickness is checked even when its centerline and small bulbs clear a wall', () => {
  const node = LightSettings.parse({
    points: [
      [-1, 0, 0.046],
      [1, 0, 0.046],
    ],
    curve: 'straight',
    bulbHead: 'mini',
    cableRadius: 0.05,
  })
  expect(check(node).collisions).toBeGreaterThan(0)
  expect(check({ ...node, cableRadius: 0.001 }).collisions).toBe(0)
})

test('S14 clearance includes the full vertical glass without any sideways swing', () => {
  const node = LightSettings.parse({
    points: [
      [-1, 0, 0.11],
      [1, 0, 0.11],
    ],
    curve: 'straight',
    distribution: 'count',
    count: 3,
    bulbHead: 's14',
    bulbSize: 0.08,
  })
  const before = structuredClone(node)
  expect(check(node).collisions).toBe(0)
  const swinging = { ...node, sway: 1 }
  const geometry = buildLightGeometry(swinging)
  const shade = geometry.group.children.find(
    (o) => (o as Mesh).geometry?.name === 'glass',
  ) as InstancedMesh
  const v = new Vector3()
  const positions = shade.geometry.getAttribute('position')
  let nearest = Infinity
  for (let i = 0; i <= 64; i++) {
    const pose = lampMatrix(swinging, geometry.layout.bulbs[1]!, 0, new Matrix4(), i / 32 - 1)
    for (let j = 0; j < positions.count; j++)
      nearest = Math.min(nearest, v.fromBufferAttribute(positions, j).applyMatrix4(pose).z)
  }
  geometry.dispose()
  expect(nearest).toBeCloseTo(0.11 - 0.0558 / 2, 3)
  expect(check(swinging).collisions).toBe(0)
  const closer = LightSettings.parse({
    ...node,
    points: [
      [-1, 0, 0.025],
      [1, 0, 0.025],
    ],
  })
  expect(check(closer).collisions).toBeGreaterThan(0)
  expect(check({ ...closer, sway: 1 }).collisions).toBeGreaterThan(0)
  expect(node).toEqual(before)
})

test('large imported bulbs use their corrected render geometry instead of nominal dimensions', () => {
  const settings = LightSettings.parse({
    points: [
      [-1, 0, 0.04],
      [1, 0, 0.04],
    ],
    curve: 'straight',
    asset: {
      id: 'large',
      name: 'Large bulb',
      src: '/large.glb',
      dimensions: [0.001, 0.001, 0.001],
      rotation: [-Math.PI / 2, 0, 0],
      scale: [1, 2, 1],
    },
    modelScale: 0.5,
  })
  const source = new Group()
  const bulb = new Mesh(new BoxGeometry(0.03, 0.3, 0.02), new MeshBasicMaterial())
  bulb.position.y = 0.15
  source.add(bulb)
  expect(() => lampCollisionBounds(settings)).toThrow('等待灯头模型')
  const fallback = buildLightGeometry(settings)
  expect(() => lampCollisionBounds(settings, fallback.group)).toThrow('等待灯头模型')
  fallback.dispose()
  const built = buildLightGeometry(settings, source)
  const bounds = lampCollisionBounds(settings, built.group)
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(0.3, 6)
  expect(
    checkLightSurfaceClearance(settings, new Matrix4(), bounds, proximity).collisions,
  ).toBeGreaterThan(0)
  expect(() => lampCollisionBounds({ ...settings, modelScale: 2 }, built.group)).toThrow(
    '等待灯头模型',
  )
  built.dispose()
  expect(() => lampCollisionBounds(settings, built.group)).toThrow('等待灯头模型')
})

const customLamp = () =>
  LightSettings.parse({
    points: [
      [0, 0, 0],
      [2.24, 0, 0],
    ],
    fixture: 'clip',
    curve: 'straight',
    spacing: 0.28,
    asset: { id: 'shade', name: 'Shade', src: '/unit-shade.glb', dimensions: [0.01, 0.01, 0.01] },
  })

test('calibration is measured on the mounted source and never authorizes a different GLB', () => {
  const n = customLamp()
  const source = new Group()
  const cap = new Mesh(new BoxGeometry(0.1, 0.2, 0.03), new MeshBasicMaterial())
  const hidden = new Group()
  hidden.visible = false
  hidden.add(new Mesh(new BoxGeometry(8, 8, 8), new MeshBasicMaterial()))
  source.add(cap, hidden)
  const mounted = { src: n.asset!.src, root: source }
  const g = buildLightGeometry(n, source)
  const edited = LightSettings.parse({
    ...n,
    modelScale: 1.5,
    asset: {
      ...n.asset,
      connection: [0, 0.05, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
  })
  const box = calibratedLampBounds(edited, mounted, g.group)
  expect(box.min.y).toBeCloseTo(-0.0975, 5)
  expect(box.max.z).toBeCloseTo(0.15, 5)
  const after = buildLightGeometry(edited, source)
  expect(lampCollisionBounds(edited, after.group).equals(box)).toBe(true)
  const lit = {
    ...edited,
    cableVisible: false,
    asset: { ...edited.asset!, emissionMaterials: ['Opal'] },
  }
  expect(lampCollisionBounds(lit, after.group).equals(box)).toBe(true)
  const other = { ...edited, asset: { ...edited.asset!, src: '/unit-other.glb' } }
  expect(() => calibratedLampBounds(other, mounted, after.group)).toThrow('等待灯头模型')
  expect(() => calibratedLampBounds(other, { src: other.asset.src, root: hidden })).toThrow(
    '可见网格',
  )
  g.dispose()
  after.dispose()
})

test('actual shells detect interfering shades and allow a smaller replacement on the same run', () => {
  const n = customLamp()
  const source = new Mesh(new BoxGeometry(0.36, 0.54, 0.36), new MeshBasicMaterial())
  const g = buildLightGeometry(n, source)
  const query = (value: LightSettings) =>
    checkLightSurfaceClearance(value, new Matrix4(), lampCollisionBounds(value), () => null)
  expect(query(n).lampContact).toEqual([0, 1])
  const smaller = { ...n, modelScale: 0.6 }
  const shrunk = buildLightGeometry(smaller, source)
  expect(query(smaller).lampContact).toBeUndefined()
  expect(shrunk.layout.bulbs.map((b) => b.mount)).toEqual(g.layout.bulbs.map((b) => b.mount))
  expect(shrunk.layout.bulbs.every((b) => !b.clip && !!b.clipNormal)).toBe(true)
  expect(shrunk.layout.bulbs.map((b) => b.position)).toEqual(
    shrunk.layout.bulbs.map((b) => b.mount),
  )
  expect(shrunk.group.children.some((m) => m.name.startsWith('clip-'))).toBe(false)
  g.dispose()
  shrunk.dispose()
})

test('instanced parts in a GLB contribute their real transforms without moving the source', () => {
  const n = customLamp()
  const source = new InstancedMesh(new BoxGeometry(0.02, 0.02, 0.02), new MeshBasicMaterial(), 2)
  source.setMatrixAt(0, new Matrix4().makeTranslation(-0.07, 0, 0))
  source.setMatrixAt(1, new Matrix4().makeTranslation(0.09, 0, 0))
  const before = source.instanceMatrix.array.slice()
  const g = buildLightGeometry(n, source)
  const box = lampCollisionBounds(n, g.group)
  expect(box.min.x).toBeCloseTo(-0.08)
  expect(box.max.x).toBeCloseTo(0.1)
  expect(source.instanceMatrix.array).toEqual(before)
  g.dispose()
})

test('adjacent S14 strings respect measured diameter in either edit order independent of time', () => {
  const amber = LightSettings.parse({
    points: [
      [-1.8, 1.8, 0],
      [1.8, 1.8, 0],
    ],
    curve: 'straight',
    bulbHead: 's14',
    spacing: 0.3,
    sway: 0.95,
  })
  const blue = { ...amber, sway: 0 }
  for (const [a, b, sign] of [
    [amber, blue, 1],
    [blue, amber, -1],
  ] as const) {
    const host = buildLightGeometry(a)
    try {
      const against = (z: number) =>
        checkLightSurfaceClearance(
          b,
          new Matrix4().makeTranslation(0, 0, z * sign),
          lampCollisionBounds(b),
          createBoundedSurfaceProximityQuery([{ id: 'neighbor', object: host.group }], {
            includeMotion: true,
          }),
        )
      for (const t of [0, 2, 13]) {
        host.animate(t, t, true)
        expect(against(0.054).collisions).toBeGreaterThan(0)
        expect(against(0.058).collisions).toBe(0)
      }
    } finally {
      host.dispose()
    }
  }
})

test('horizontal crossings keep the same millimetre clearance when either string is edited', () => {
  const first = LightSettings.parse({
    points: [
      [-1.8, 1.8, 0],
      [1.8, 1.8, 0],
    ],
    curve: 'bezier',
    bulbHead: 's14',
    drop: 0.21,
    cableRadius: 0.005,
    distribution: 'count',
    count: 3,
  })
  const second = LightSettings.parse({
    ...first,
    points: [
      [0, 1.8, -1.8],
      [0, 1.8, 1.8],
    ],
    drop: 0.12,
  })
  for (const [host, candidate, sign] of [
    [first, second, 1],
    [second, first, -1],
  ] as const) {
    const g = buildLightGeometry(host)
    try {
      const near = createBoundedSurfaceProximityQuery([{ id: 'other', object: g.group }], {
        includeMotion: true,
      })
      const blocked = (height: number) =>
        checkLightSurfaceClearance(
          candidate,
          new Matrix4().makeTranslation(0, sign * height, 0),
          lampCollisionBounds(candidate),
          near,
          'first',
        ).collisions
      expect(blocked(0)).toBe(1)
      // 120 mm pendant + 107.7 mm glass + 5 mm cable with contact allowance.
      expect(blocked(0.233)).toBe(1)
      expect(blocked(0.234)).toBe(0)
      expect(blocked(0.35)).toBe(0)
    } finally {
      g.dispose()
    }
  }
})

test('the fitted placement capsule covers all built-in shade and socket vertices', () => {
  for (const bulbHead of ['c9', 's14', 'mini', 'c6']) {
    const node = LightSettings.parse({ bulbHead })
    const hull = builtinCapsule(node)!
    const axis = new Line3(hull.a, hull.b)
    const v = new Vector3(),
      near = new Vector3()
    let farthest = 0
    for (const part of builtins(node)) {
      const p = part.geometry.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i)
        if (axis.distanceSq() === 0) near.copy(axis.start)
        else axis.closestPointToPoint(v, true, near)
        farthest = Math.max(farthest, near.distanceTo(v))
      }
      part.geometry.dispose()
      part.material.dispose()
    }
    expect(farthest).toBeLessThanOrEqual(hull.radius + 1e-8)
    expect(hull.radius).toBeLessThanOrEqual(0.040001)
  }
})

const pendants = () =>
  LightSettings.parse({
    points: [
      [0, 1.8, -0.63],
      [0, 1.8, 0.63],
    ],
    count: 7,
    distribution: 'count',
    bulbHead: 's14',
    curve: 'bezier',
    orientation: 'down',
    drop: 0.21,
    seed: 9,
    sway: 0.95,
    swaySpeed: 0.7,
  })
const selfContact = (value: LightSettings) =>
  checkLightSurfaceClearance(value, new Matrix4(), lampCollisionBounds(value), () => null)

test('the reported phase reproduces the contact of the moving bulbs even though the initial frame is clear', () => {
  const n = {
    ...pendants(),
    asset: LightSettings.parse({
      asset: { ...customLamp().asset, id: 'pendant-swing', connection: [0, 0, 0] },
    }).asset,
  }
  const g = buildLightGeometry(
    n,
    new Mesh(new BoxGeometry(0.08, 0.14, 0.08).translate(0, 0.07, 0), new MeshBasicMaterial()),
  )
  const { lampContact, lampTime } = selfContact(n)
  expect(lampContact).toEqual([1, 2])
  const shells = measuredShells(n)!
  const hits = (t: number) => {
    const pose = (i: number) => lampMatrix(n, g.layout.bulbs[i]!, t)
    return shells.some((a) =>
      shells.some((b) =>
        surfacesIntersect(
          a.geometry,
          b.geometry,
          pose(1).multiply(a.transform).invert().multiply(pose(2)).multiply(b.transform),
        ),
      ),
    )
  }
  expect(hits(0)).toBe(false)
  expect(hits(lampTime)).toBe(true)
  expect(selfContact({ ...n, sway: 0.45 }).lampContact).toBeUndefined()
  expect(selfContact({ ...n, sway: 0.9 }).lampContact).toBeUndefined()
  expect(selfContact({ ...n, swaySpeed: 2.8 }).lampTime).toBeCloseTo(lampTime / 4, 6)
  g.dispose()
})

test('a folded bezier run checks distant indices on opposite legs, including fixed ends', () => {
  const fold = (d: number, sway: number) =>
    LightSettings.parse({
      ...pendants(),
      points: [
        [-0.8, 1.8, 0],
        [0.8, 1.8, 0],
        [0.8, 1.8, d],
        [-0.8, 1.8, d],
      ],
      count: 11,
      sway,
    })
  expect(selfContact(fold(0.21, 0.95)).lampContact).toBeUndefined()
  expect(selfContact(fold(0.21, 0.2)).lampContact).toBeUndefined()
  expect(selfContact(fold(0.05, 0)).lampContact).toEqual([0, 10])
})

test('the measured offset of an imported socket participates in the moving pair check', () => {
  const n = LightSettings.parse({
    ...pendants(),
    orientation: 'original',
    asset: { ...customLamp().asset, connection: [0, 0.15, 0] },
  })
  const source = new Mesh(new BoxGeometry(0.08, 0.14, 0.08), new MeshBasicMaterial())
  const g = buildLightGeometry(n, source)
  expect(selfContact({ ...n, sway: 0 }).lampContact).toBeUndefined()
  expect(selfContact(n).lampContact).toEqual([1, 2])
  g.dispose()
})

test('a detached connector snaps to a visible surface after correction and scaling, preserving internal or hidden-cable sockets', () => {
  const n = LightSettings.parse({
    ...pendants(),
    modelScale: 0.5,
    asset: {
      ...customLamp().asset,
      src: '/snap-offset.glb',
      rotation: [0, 0, Math.PI / 2],
      offset: [0, 0.05, 0],
      connection: [0, 0.5, 0],
    },
  })
  const model = new Group()
  const box = (x: number, y: number) => {
    const child = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial())
    child.position.set(x, y, 0)
    model.add(child)
    return child
  }
  box(0.1, 0.15)
  box(-0.1, -0.15)
  box(0.45, 0).visible = false
  const rendered = buildLightGeometry(n, model)
  const suggestion = socketSnap(n)!
  // The bounding box includes empty air above the space between the boxes.
  expect(suggestion.connection[0]).toBeCloseTo(-0.1, 6)
  expect(suggestion.connection[1]).toBeCloseTo(0.2, 6)
  expect(suggestion.distance).toBeCloseTo(0.5 * Math.hypot(0.1, 0.3), 6)
  expect(n.asset!.connection).toEqual([0, 0.5, 0])
  expect(socketSnap({ ...n, cableVisible: false })).toBeUndefined()
  expect(socketSnap({ ...n, fixture: 'stake' })).toBeUndefined()
  const fixed = { ...n, asset: { ...n.asset!, connection: suggestion.connection } }
  const adjusted = buildLightGeometry(fixed, model)
  expect(socketSnap(fixed)).toBeUndefined()
  const inside = LightSettings.parse({ ...n, asset: { ...n.asset, connection: [-0.15, 0.15, 0] } })
  const buried = buildLightGeometry(inside, model)
  expect(socketSnap(inside)).toBeUndefined()
  expect(socketSnap(n)).toEqual(suggestion)
  rendered.dispose()
  adjusted.dispose()
  buried.dispose()
})
