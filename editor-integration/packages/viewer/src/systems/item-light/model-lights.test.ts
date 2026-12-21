import { expect, test } from 'bun:test'
import { type Interactive, type ItemNode, useInteractive } from '@pascal-app/core'
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  Scene,
  SpotLight,
} from 'three'
import { createEmitterSync } from './emitters'
import { bindModelLights, isModelLightSurface } from './model-lights'

const id = 'item_garden' as ItemNode['id']
const asset = {
  name: '落地灯',
  category: 'lighting',
  dimensions: [0.4, 1.8, 0.4] as [number, number, number],
}
const textured = { enabled: true, textures: true }

test('clay borrows only bulb emission and restores shared materials when lights are disabled', () => {
  const pool = createEmitterSync()
  const scene = new Scene()
  const root = new Group()
  const clay = new MeshStandardMaterial({ color: 0xeeeeee })
  const authored = new MeshStandardMaterial({
    color: 0x111111,
    emissive: 0xff4400,
    emissiveIntensity: 3,
  })
  const bulb = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), clay)
  bulb.userData.pascalItemMaterialCapture = { authoredMaterials: authored }
  root.add(bulb)
  scene.add(root)
  const restore = bindModelLights(scene, root, id, asset, { enabled: true, textures: false })
  expect(pool.sync(scene, 1)!.stats.count).toBe(1)
  expect(isModelLightSurface(bulb)).toBe(true)
  expect(bulb.material.color).toEqual(clay.color)
  expect(bulb.material.emissive).toEqual(authored.emissive)
  expect(bulb.material.emissiveIntensity).toBe(3)
  pool.sync(scene, 0)
  expect(bulb.material.emissiveIntensity).toBe(0)
  expect(authored.emissiveIntensity).toBe(3)
  restore()
  const off = bindModelLights(scene, root, id, asset, { enabled: false, textures: false })
  pool.sync(scene, 1)
  expect(pool.stats.count).toBe(0)
  expect(bulb.material).toBe(clay)
  expect(clay.emissive.getHex()).toBe(0)
  expect(isModelLightSurface(bulb)).toBe(true)
  off()
  expect(isModelLightSurface(bulb)).toBe(false)
  pool.dispose()
  bulb.geometry.dispose()
  clay.dispose()
  authored.dispose()
})

test('interactive data overrides embedded lights and emitting glass, releases cleanly and leaves shared materials alone', () => {
  const pool = createEmitterSync(),
    scene = new Scene(),
    root = new Group(),
    light = new PointLight(),
    material = new MeshStandardMaterial({ emissive: 0xffab53 })
  const mesh = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), material)
  const controls: Interactive = {
    controls: [{ kind: 'toggle', default: false }],
    effects: [
      { kind: 'light', color: '#ff0000', intensityRange: [0, 2], distance: 2, offset: [0, 0.4, 0] },
    ],
  }
  root.add(mesh, light)
  scene.add(root)
  useInteractive.getState().initItem(id, controls)
  const restore = bindModelLights(scene, root, id, { ...asset, interactive: controls }, textured)
  try {
    const field = pool.sync(scene)!
    expect(field.stats.count).toBe(1)
    expect(light.layers.mask).toBe(0)
    expect(mesh.material.emissiveIntensity).toBe(0)
    expect(material.emissiveIntensity).toBe(1)
    expect(field.flux.node.value.image.data[0]).toBe(0)
    useInteractive.getState().setControlValue(id, 0, true)
    expect(pool.sync(scene)!.flux.node.value.image.data[0]).toBe(2)
    expect(mesh.material.emissiveIntensity).toBe(1)
    expect(pool.stats.rebuilds).toBe(1)
  } finally {
    restore()
    useInteractive.getState().removeItem(id)
    pool.sync(scene)
    expect(pool.stats.count).toBe(0)
    expect(mesh.material).toBe(material)
    expect(light.layers.mask).toBe(1)
    pool.dispose()
    mesh.geometry.dispose()
    material.dispose()
  }
})
test('one old mesh with two diffusers shares the field with a new spotlight, including when a model is removed', () => {
  const pool = createEmitterSync(),
    scene = new Scene(),
    root = new Group(),
    other = new Group()
  const geometry = new BufferGeometry().setAttribute(
    'position',
    new Float32BufferAttribute([0, 0, 0, 0.1, 0.02, 0, 1, 0, 0, 1.1, 0.03, 0], 3),
  )
  const m = new MeshStandardMaterial({ emissive: 0xffae50 }),
    mesh = new Mesh(geometry, m)
  const light = new SpotLight(0x00ff00, 2, 3, 0.45)
  light.position.set(1, 2, 1)
  root.add(mesh)
  other.add(light)
  scene.add(root, other)
  const remove = bindModelLights(scene, root, id, asset, textured)
  const removeSpot = bindModelLights(scene, other, 'item_wall' as ItemNode['id'], asset, textured)
  expect(pool.sync(scene, 1)!.stats.count).toBe(3)
  expect(scene.children.filter((c) => c.name === 'Product light field')).toHaveLength(1)
  expect(light.layers.mask).toBe(0)
  expect(pool.sync(scene, 0)!.stats.rebuilds).toBe(1)
  expect(mesh.material.emissiveIntensity).toBe(0)
  remove()
  const field = pool.sync(scene, 1)!
  expect(field.stats.count).toBe(1)
  expect(field.beams.node.value.image.data[3]).toBeCloseTo(Math.cos(0.45))
  expect(field.positions.node.value.image.data[1]).toBeCloseTo(2)
  expect(field.flux.node.value.image.data[1]).toBeCloseTo(2)
  removeSpot()
  pool.sync(scene)
  expect(scene.getObjectByName('Product light field')).toBeUndefined()
  expect(light.children).toHaveLength(0)
  pool.dispose()
  geometry.dispose()
  m.dispose()
})

test('an unlit slot override keeps the authored lamp in the clay light field and restores its paint', () => {
  const scene = new Scene()
  const pool = createEmitterSync()
  const root = new Group()
  const paint = new MeshBasicMaterial()
  const authored = new MeshStandardMaterial({ emissive: 0xff9900 })
  const bulb = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), paint)
  bulb.userData.pascalItemMaterialCapture = { authoredMaterials: authored }
  root.add(bulb)
  scene.add(root)
  const off = bindModelLights(scene, root, id, asset, { enabled: true, textures: false })
  expect(pool.sync(scene, 1)!.stats.count).toBe(1)
  expect(bulb.material).toBeInstanceOf(MeshStandardMaterial)
  off()
  expect(bulb.material).toBe(paint)
  pool.dispose()
  bulb.geometry.dispose()
  paint.dispose()
  authored.dispose()
})
