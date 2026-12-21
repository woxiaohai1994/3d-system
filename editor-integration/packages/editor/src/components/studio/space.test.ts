import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ItemNode, SiteNode, sceneRegistry, useScene } from '@pascal-app/core'
import { registerSurfaceSource } from '@pascal-app/viewer'
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from 'three'
import { stageSpace } from './space'

const stored = useScene.getState()
const registered = new Map(sceneRegistry.nodes)
const site = SiteNode.parse({})
const item = (name: string) =>
  ItemNode.parse({
    name,
    asset: { id: name, name, category: 'furniture', thumbnail: '', src: '/test.glb' },
  })
const a = item('front'),
  b = item('behind')
const ray = new Raycaster(new Vector3(0, 0, 10), new Vector3(0, 0, -1))
const box = () => new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())
beforeEach(() => {
  sceneRegistry.nodes.clear()
  useScene.setState({ nodes: { [site.id]: site, [a.id]: a, [b.id]: b } })
  sceneRegistry.nodes.set(b.id, box())
})
afterEach(() => {
  useScene.setState(stored)
  sceneRegistry.nodes.clear()
  for (const [id, o] of registered) sceneRegistry.nodes.set(id, o)
})

test('studio picks a late registered instanced surface, follows its local point and releases hidden targets', () => {
  const stage = stageSpace(site, new Vector3())
  const owner = new Group(),
    source = box()
  owner.position.z = 4
  sceneRegistry.nodes.set(a.id, owner)
  const release = registerSurfaceSource(owner, () => source)
  try {
    const hit = stage.pick(ray)!
    expect(hit.object).toBe(owner)
    expect(stage.name(hit.key)).toBe('front')
    expect(stage.resolve(hit.key).z).toBeCloseTo(5)
    owner.position.z += 1
    expect(stage.resolve(hit.key).z).toBeCloseTo(6)
    owner.visible = false
    expect(stage.pick(ray)?.id).toBe(b.id)
    expect(source.parent).toBeNull()
  } finally {
    release()
    stage.dispose()
  }
})
test('studio preview occlusion is lens-local and does not leak from a monitor', () => {
  const front = box()
  front.position.z = 5
  sceneRegistry.nodes.set(a.id, front)
  let invalidations = 0
  const stage = stageSpace(site, new Vector3(), () => invalidations++)
  try {
    const lens = { position: ray.ray.origin }
    const restore = stage.clearSight(lens, new Vector3(0, 0, 2), 'actor', true)
    expect(front.visible).toBe(false)
    expect(invalidations).toBe(1)
    restore()
    expect(front.visible).toBe(true)
    expect(invalidations).toBe(2)
    stage.clearSight(lens, null, null, false)()
    expect(stage.pick(ray)?.id).toBe(b.id)
    stage.clearSight(lens, null, null, true)()
    expect(invalidations).toBe(2)
    expect(stage.pick(ray)?.id).toBe(a.id)
    front.material.transparent = true
    front.material.opacity = 0
    expect(stage.pick(ray)?.id).toBe(b.id)
  } finally {
    stage.dispose()
  }
})

test('registered plugin hit areas use the active lens and cannot select through a nearer surface', () => {
  const owner = new Group()
  const wire = new Group()
  const lens = new PerspectiveCamera()
  const caster = new Raycaster(ray.ray.origin, ray.ray.direction)
  caster.camera = lens
  owner.add(wire)
  owner.position.z = 4
  sceneRegistry.nodes.set(a.id, owner)
  const stage = stageSpace(site, new Vector3())
  let depth = 6
  wire.raycast = (r, hits) => {
    expect(r.camera).toBe(lens)
    hits.push({ object: wire, distance: depth, point: r.ray.at(depth, new Vector3()) })
  }
  try {
    expect(stage.pick(caster)?.id).toBe(a.id)
    depth = 11
    expect(stage.pick(caster)?.id).toBe(b.id)
    depth = 6
    wire.visible = false
    expect(stage.pick(caster)?.id).toBe(b.id)
  } finally {
    stage.dispose()
  }
})
