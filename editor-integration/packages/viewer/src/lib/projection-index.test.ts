import { expect, test } from 'bun:test'
import { Group, LOD, Mesh, Object3D, PerspectiveCamera, Scene } from 'three'
import { LayerPassIndex } from './layer-pass'
import { installProjectionIndex } from './projection-index'
import { pausedViewports } from './scene-output'

function setup() {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const index = new LayerPassIndex(scene, [1])
  const renderer = {
    _projectObject(
      node: Object3D,
      view: PerspectiveCamera,
      order: number,
      list: unknown,
      clip: unknown,
    ) {
      ;(list as unknown[]).push([node.id, order, clip, view.id])
    },
  }
  installProjectionIndex(renderer)
  pausedViewports.add(scene)
  const draw = () => {
    const list: unknown[] = []
    renderer._projectObject(scene, camera, 7, list, 'clip')
    return list
  }
  const hit = (node: Object3D, order = 7) => [node.id, order, 'clip', camera.id]
  return { scene, camera, index, draw, hit }
}

test('secondary views retain order and live visibility across masked parents and shadow layers', () => {
  const { scene, camera, draw, hit, index } = setup()
  const root = new Group(),
    parent = new Group(),
    a = new Mesh(),
    b = new Mesh()
  root.renderOrder = 3
  parent.layers.set(4)
  parent.renderOrder = 11
  b.layers.set(4)
  scene.add(root.add(parent.add(a, b)))
  expect(draw()).toEqual([hit(a, 3)])
  parent.visible = false
  expect(draw()).toEqual([])
  parent.visible = true
  root.renderOrder = 4
  expect(draw()).toEqual([hit(a, 4)])
  camera.layers.enable(4)
  expect(draw()).toEqual([hit(a, 11), hit(b, 11)])
  scene.visible = false
  expect(draw()).toEqual([])
  index.dispose()
})
test('rebuild on reparent, mask writes and detach, with native fallback on resume and disposal', () => {
  const { scene, draw, hit, index } = setup()
  const a = new Mesh(),
    b = new Mesh(),
    c = new Mesh()
  scene.add(a, b)
  expect(draw()).toEqual([hit(a), hit(b)])
  a.layers.mask = 32
  a.add(c)
  expect(draw()).toEqual([hit(c), hit(b)])
  scene.add(c)
  expect(draw()).toEqual([hit(b), hit(c)])
  b.removeFromParent()
  expect(draw()).toEqual([hit(c)])
  pausedViewports.delete(scene)
  expect(draw()).toEqual([hit(scene)])
  pausedViewports.add(scene)
  index.dispose()
  expect(draw()).toEqual([hit(scene)])
})
test('native branches handle nested geometry, clipping, bundles and LOD exactly once', () => {
  const { scene, draw, hit, index } = setup()
  const lod = new LOD(),
    clip = Object.assign(new Group(), { isClippingGroup: true }),
    bundle = Object.assign(new Group(), { isBundleGroup: true })
  bundle.layers.set(2)
  const mesh = new Mesh()
  scene.add(...[lod, clip, bundle, mesh].map((node) => node.add(new Mesh())))
  expect(draw()).toEqual([hit(lod), hit(clip), hit(bundle), hit(mesh)])
  index.dispose()
})

test('existing sibling subtrees can move without add or remove events', () => {
  const { scene, draw, hit, index } = setup()
  const a = new Mesh(),
    b = new Mesh(),
    group = new Group()
  const root = new Object3D()
  scene.add(root.add(group.add(a), b))
  expect(draw()).toEqual([hit(a, 0), hit(b)])
  root.children.reverse()
  expect(draw()).toEqual([hit(b), hit(a, 0)])
  index.dispose()
})
