import { afterEach, expect, test } from 'bun:test'
import { ItemNode, nodeRegistry, sceneRegistry, useInteractive, useScene } from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, Vector3 } from 'three'
import { registerHostingTestNode } from '../../tools/__fixtures__/hosting'
import { itemUse, seatSlots } from './furniture'
import { nearbyAction, propSession } from './prop-actions'

function fixture(name: string, dimensions: [number, number, number]) {
  const item = ItemNode.parse({
    asset: {
      name,
      id: 'fixture',
      category: 'furniture',
      dimensions,
      src: '/items/test.glb',
      thumbnail: '',
    },
  })
  const root = new Group()
  root.userData.itemModelSettled = true
  sceneRegistry.nodes.set(item.id, root)
  sceneRegistry.byType.item!.add(item.id)
  useScene.setState({ nodes: { [item.id]: item } })
  return { id: item.id, item, root }
}
function box(x: number, y: number, z: number, width: number, height: number, depth: number) {
  const mesh = new Mesh(new BoxGeometry(width, height, depth))
  mesh.position.set(x, y, z)
  mesh.updateMatrixWorld(true)
  return mesh
}
const floor = box(0, -0.05, 0, 4, 0.1, 4)
const wall = box(0, 0.9, 0.42, 2, 1.8, 0.085)
const from = new Vector3(0, 1.1, 0.9)
afterEach(() => {
  sceneRegistry.clear()
  useScene.setState({ nodes: {} })
})
test('a rotated sofa offers separate positions on the cushion, facing away from its back', () => {
  const { item, root } = fixture('沙发', [2.4, 0.9, 0.8])
  root.add(new Group().add(box(0, 0.38, 0, 2.4, 0.12, 0.8), box(0, 0.6, -0.37, 2.4, 0.6, 0.06)))
  root.rotation.y = Math.PI / 2
  root.position.y = 2
  const slots = seatSlots(item, root)
  expect(slots).toHaveLength(3)
  for (const slot of slots) {
    expect(slot.point.y).toBeCloseTo(2.44)
    expect(slot.forward.x).toBeCloseTo(1)
    expect(slot.back).toBe(true)
  }
  expect(slots[0]!.point.z).toBeGreaterThan(slots[2]!.point.z)
})
test('a real surface in reach is required and the approach cannot pass through walls', () => {
  const { root } = fixture('圆凳', [0.52, 0.48, 0.52])
  expect(nearbyAction(floor, from, 0, 0)).toBeUndefined()
  root.add(new Group().add(box(0, 0.43, 0, 0.52, 0.1, 0.52)))
  expect(nearbyAction(floor, from, 0, 0)?.type).toBe('seat')
  expect(nearbyAction(wall, from, 0, 0)).toBeUndefined()
  expect(nearbyAction(floor, from, 0, Math.PI)).toBeUndefined()
  expect(nearbyAction(floor, new Vector3(0, 1, 1.6), 0, 0)).toBeUndefined()
  root.visible = false
  expect(nearbyAction(floor, from, 0, 0)).toBeUndefined()
})
test('carry and place use the parent coordinate system, exit restores the item', () => {
  const prop = fixture('马克杯', [0.12, 0.11, 0.12])
  const shelf = new Group()
  shelf.position.set(0.6, 0.3, -0.25)
  shelf.add(prop.root)
  shelf.updateMatrixWorld(true)
  expect(nearbyAction(wall, from, 0, 0)).toBeUndefined()
  const session = propSession()
  session.use({ ...prop, type: 'pickup' })
  session.carry(from, shelf.quaternion)
  expect(prop.root.getWorldPosition(new Vector3()).y).toBeCloseTo(from.y - 0.14 - 0.11 * 0.48)
  const restore = nodeRegistry._snapshot()
  try {
    nodeRegistry._reset()
    registerHostingTestNode({
      kind: 'item',
      schemaVersion: 1,
      schema: ItemNode,
      category: 'furnish',
      snapProfile: 'item',
      defaults: () => ({}),
      capabilities: {},
    })
    const table = fixture('餐桌', [1, 0.7, 1])
    table.item.asset.surface = { height: 0.73 }
    table.root.add(box(0, 0.65, 0, 1, 0.1, 1))
    table.root.rotation.y = Math.PI / 3
    table.root.position.y = 0.1
    table.root.updateMatrixWorld(true)
    const drop = nearbyAction(floor, from, 0, 0, session.held)
    expect(drop?.type).toBe('drop')
    if (drop?.type !== 'drop') throw Error('missing table')
    expect(drop.support).toBe('餐桌')
    session.use(drop)
    // The shared surface provider elects declared .73 m, not the mesh hit at .7 m.
    expect(prop.root.getWorldPosition(new Vector3()).y).toBeCloseTo(0.83)
    session.reset()
    expect(prop.root.position.toArray()).toEqual([0, 0, 0])
    table.item.asset.attachTo = 'ceiling'
    expect(nearbyAction(floor, from, 0, 0, prop)?.type).toBe('replace')
  } finally {
    restore()
  }
})
test('sets, attached objects and furniture with children cannot be picked up', () => {
  expect(itemUse(fixture('桌椅组', [0.6, 1, 0.7]).item)).toBeUndefined()
  const { item } = fixture('花瓶', [0.17, 0.24, 0.15])
  expect(itemUse(item)).toBe('pickup')
  expect(itemUse({ ...item, children: ['item_leaf'] })).toBeUndefined()
  expect(itemUse({ ...item, asset: { ...item.asset, attachTo: 'wall' } })).toBeUndefined()
})
test('a configured switch follows the existing interactive state and restores it on exit', () => {
  const { item, id } = fixture('小台灯', [0.2, 0.4, 0.2])
  item.asset.interactive = {
    controls: [{ kind: 'toggle', default: false }],
    effects: [{ kind: 'animation', clips: { on: 'run' } }],
  }
  useInteractive.getState().initItem(id, item.asset.interactive)
  try {
    const session = propSession()
    const action = nearbyAction(floor, from, 0, 0)
    expect(action?.type).toBe('switch')
    session.use(action!)
    expect(useInteractive.getState().items[id]!.controlValues[0]).toBe(true)
    session.reset()
    expect(useInteractive.getState().items[id]!.controlValues[0]).toBe(false)
  } finally {
    useInteractive.getState().removeItem(id)
  }
})
