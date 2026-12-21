import { expect, test } from 'bun:test'
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  Line3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Ray,
  SphereGeometry,
  Vector3,
} from 'three'
import { BATCHED_LAYER, OVERLAY_LAYER } from './layers'
import { createBoundedSurfaceProximityQuery, createSurfaceQuery, repeatedSurfaceContact, surfacesIntersect } from './surface-query'

const query = createSurfaceQuery()
const cube = () => new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())
const ray = () => new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, -1))

test('queries only supplied models, returns closest surface and does not change the input ray', () => {
  const front = cube(),
    back = cube()
  front.position.z = 4
  const input = ray()
  const original = input.clone()
  const hit = query(input, [{ id: 'back', object: back }])
  expect(hit?.point).toEqual([0, 0, 1])
  expect(hit?.faceIndex).toBeNumber()
  expect(
    query(input, [
      { id: 'back', object: back },
      { id: 'front', object: front },
    ])?.targetId,
  ).toBe('front')
  expect(input.equals(original)).toBe(true)
  expect(query(input, [])).toBeNull()
  expect(query(input, [{ id: 'front', object: front }], { far: 4 })).toBeNull()
})

test('handles nested rotation and nonuniform scale with world normals and root-local attachment points', () => {
  const root = new Group(),
    mesh = cube()
  root.position.set(3, 4, 5)
  root.rotation.set(0.2, 0.6, -0.3)
  root.scale.set(2, 0.5, 1.7)
  mesh.rotation.y = 0.4
  root.add(mesh)
  root.updateMatrixWorld(true)
  const surface = mesh.localToWorld(new Vector3(0, 0, 1))
  const normal = new Vector3(0, 0, 1).transformDirection(
    new Matrix4().extractRotation(mesh.matrixWorld),
  )
  const cast = new Ray(surface.clone().addScaledVector(normal, 5), normal.clone().negate())
  const hit = query(cast, [{ id: 'model', object: root }])!
  expect(new Vector3(...hit.point).distanceTo(surface)).toBeLessThan(1e-5)
  expect(root.localToWorld(new Vector3(...hit.localPoint)).distanceTo(surface)).toBeLessThan(1e-5)
  expect(new Vector3(...hit.normal).length()).toBeCloseTo(1)
  expect(new Vector3(...hit.normal).dot(cast.direction)).toBeLessThan(0)
})

test('skips hidden ancestors, excluded subtrees, helpers and invisible picking material', () => {
  const root = new Group(),
    hidden = new Group(),
    mesh = cube(),
    back = cube()
  root.add(hidden)
  hidden.add(mesh)
  mesh.position.z = 4
  const targets = [
    { id: 'root', object: root },
    { id: 'back', object: back },
  ]
  hidden.visible = false
  expect(query(ray(), targets)?.targetId).toBe('back')
  hidden.visible = true
  expect(query(ray(), targets, { exclude: new Set([hidden]) })?.targetId).toBe('back')
  mesh.layers.set(OVERLAY_LAYER)
  expect(query(ray(), targets)?.targetId).toBe('back')
  mesh.layers.set(BATCHED_LAYER)
  expect(query(ray(), targets)?.targetId).toBe('root')
  mesh.material.transparent = true
  mesh.material.opacity = 0
  expect(query(ray(), targets)?.targetId).toBe('back')
  mesh.material.opacity = 1
  hidden.userData.excludeSurfaceQuery = true
  expect(query(ray(), targets)?.targetId).toBe('back')
})

test('returns the nearest semantic owner independent of overlapping target order', () => {
  const root = new Group(),
    child = new Group(),
    mesh = cube()
  root.add(child)
  child.add(mesh)
  const targets = [
    { id: 'root', object: root },
    { id: 'child', object: child },
  ]
  expect(query(ray(), targets)?.targetId).toBe('child')
  expect(query(ray(), targets.reverse())?.targetId).toBe('child')
})

test('supports instanced meshes with transformed instance normals', () => {
  const mesh = new InstancedMesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial(), 1)
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 3))
  const hit = query(ray(), [{ id: 'instance', object: mesh }])!
  expect(hit.point).toEqual([0, 0, 4])
  expect(hit.instanceId).toBe(0)
  expect(hit.normal).toEqual([0, 0, 1])
})

test('rejects invalid rays and singular target transforms', () => {
  const mesh = cube(),
    targets = [{ id: 'model', object: mesh }]
  expect(query(new Ray(new Vector3(NaN, 0, 0), new Vector3(0, 0, -1)), targets)).toBeNull()
  expect(query(new Ray(new Vector3(), new Vector3()), targets)).toBeNull()
  mesh.scale.set(0, 0, 0)
  expect(query(ray(), targets)).toBeNull()
})

test('surface bounds ignore invisible proxies/helpers and measure transformed instances in a requested frame', async () => {
  const { getSurfaceBounds } = await import('./surface-query')
  const root = new Group(),
    real = cube(),
    helper = cube(),
    proxy = cube()
  helper.scale.setScalar(100)
  helper.layers.set(OVERLAY_LAYER)
  proxy.scale.setScalar(100)
  proxy.material.transparent = true
  proxy.material.opacity = 0
  root.add(real, helper, proxy)
  root.position.set(10, 2, 3)
  root.rotation.y = 0.5
  const frame = new Matrix4().makeTranslation(-10, -2, -3)
  const bounds = getSurfaceBounds([{ id: 'host', object: root }], {}, frame)!
  expect(bounds.getCenter(new Vector3()).length()).toBeLessThan(1e-6)
  expect(bounds.getSize(new Vector3()).length()).toBeLessThan(5)
  real.visible = false
  expect(getSurfaceBounds([{ id: 'host', object: root }])).toBeNull()
  const instanced = new InstancedMesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial(), 1)
  instanced.setMatrixAt(0, new Matrix4().makeTranslation(4, 0, 0))
  const instances = getSurfaceBounds([{ id: 'instances', object: instanced }])!
  expect(instances.min.toArray()).toEqual([3, -1, -1])
  expect(instances.max.toArray()).toEqual([5, 1, 1])
})

test('modeled shell contact uses relative transforms and respects geometry revisions', () => {
  const a = new BoxGeometry(2, 2, 2)
  const b = new BoxGeometry(1, 1, 1)
  const before = b.index!.array.slice()
  const matrix = new Matrix4()
  expect(surfacesIntersect(a, b, matrix)).toBe(false)
  expect(surfacesIntersect(a, b, matrix.makeTranslation(0, 1.5, 0))).toBe(true)
  expect(surfacesIntersect(a, b, matrix.makeTranslation(0, 1.501, 0))).toBe(false)
  b.translate(0, -0.1, 0)
  expect(surfacesIntersect(a, b, matrix)).toBe(true)
  expect(b.index!.array).toEqual(before)
  expect(matrix.elements[13]).toBe(1.501)
})

test('repeated shell contact keeps path indices and rejects overlapping boxes without mesh contact', () => {
  const geometry = new SphereGeometry(1, 16, 12)
  const parts = [{ geometry, transform: new Matrix4().makeScale(1, 2, 1) }]
  const bounds = new Box3(new Vector3(-1, -2, -1), new Vector3(1, 2, 1))
  const poses = [
    new Matrix4(),
    new Matrix4().makeTranslation(0, 20, 0),
    new Matrix4().makeTranslation(1.8, 3.6, 0),
  ]
  expect(repeatedSurfaceContact(parts, bounds, poses)).toBeUndefined()
  poses[2]!.makeTranslation(0, -3.2, 0)
  expect(repeatedSurfaceContact(parts, bounds, poses)).toEqual([0, 2])
  expect(repeatedSurfaceContact(parts, bounds, [poses[0]!, poses[0]!])).toEqual([0, 1])
  geometry.dispose()
})

test('a brief nonadjacent crossing preserves input transforms and records a shared phase', () => {
  const geometry = new BoxGeometry(0.001, 0.01, 0.01)
  geometry.computeBoundingBox()
  const poses = [0.37, 3, 0].map((x) => new Matrix4().makeTranslation(x, 0, 0))
  const before = poses.map((m) => m.clone())
  const parts = [{ geometry, transform: new Matrix4() }]
  const bounds = geometry.boundingBox!
  expect(repeatedSurfaceContact(parts, bounds, poses)).toBeUndefined()
  let when = Number.NaN
  const pair = repeatedSurfaceContact(
    parts,
    bounds,
    poses,
    {
      travel: (i) => (i === 0 ? 1 : 0),
      matrixAt: (i, phase, out) => {
        out.copy(poses[i]!)
        if (i === 0) out.makeTranslation(0.37 + phase, 0, 0)
      },
    },
    (phase) => {
      when = phase
    },
  )
  expect(pair).toEqual([0, 2])
  expect(Math.abs(when + 0.37)).toBeLessThan(0.0013)
  expect(poses).toEqual(before)
  geometry.dispose()
})

test('co-moving instances can share swept space without contacting each other', () => {
  const geometry = new BoxGeometry(0.04, 0.03, 0.01)
  geometry.computeBoundingBox()
  const poses = [0, 0.05].map((x) => new Matrix4().makeTranslation(x, 0, 0))
  const result = repeatedSurfaceContact(
    [{ geometry, transform: new Matrix4() }],
    geometry.boundingBox!,
    poses,
    {
      travel: () => 1,
      matrixAt: (i, phase, out) => {
        out.makeTranslation(phase + 0.05 * i, 0, 0)
      },
    },
    () => {
      throw new Error('unexpected contact')
    },
  )
  expect(result).toBeUndefined()
  geometry.dispose()
})

test('dense transformed parts retain their own geometry and index in a sweep', () => {
  const geometry = new SphereGeometry(0.03, 32, 24)
  const index = geometry.index!.array.slice()
  const tree = geometry.boundsTree
  const transform = new Matrix4().makeScale(1.4, 0.85, 1.15).setPosition(0, 0.2, 0)
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!.clone().applyMatrix4(transform)
  const scan = (d: number) =>
    repeatedSurfaceContact(
      [{ geometry, transform }],
      bounds,
      [new Matrix4(), new Matrix4().makeTranslation(d, 0, 0)],
      {
        travel: (i) => i * 0.01,
        matrixAt: (i, phase, out) => {
          out.makeTranslation(i * (d + phase * 0.01), 0, 0)
        },
      },
    )
  expect(scan(0.096)).toBeUndefined()
  expect(scan(0.091)).toEqual([0, 1])
  expect(geometry.index!.array).toEqual(index)
  expect(geometry.boundsTree).toBe(tree)
  geometry.dispose()
})

test('an excluded support is not counted a second time under its parent',()=>{
 const root=new Group(), child=new Group(), other=cube(),hardware=cube()
 root.add(child,other)
 child.add(cube(),hardware)
 other.position.z=-.2
 hardware.position.z=-.1
 const query=createBoundedSurfaceProximityQuery([{id:'assembly',object:root},{id:'support',object:child},{id:'part',object:hardware}])
 const p=new Vector3(0,0,1)
 const probe=new Line3(p,p)
 expect(query(probe,.5)?.targetId).toBe('support')
 expect(query(probe,.5,'support')?.targetId).toBe('part')
 expect(query(probe,.5,new Set(['support','part']))?.targetId).toBe('assembly')
 expect(query(probe,.15,new Set(['support','part']))).toBeNull()
})
