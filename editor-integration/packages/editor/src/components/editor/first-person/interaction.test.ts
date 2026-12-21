import { afterEach, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { ItemNode, sceneRegistry, useInteractive, useScene } from '@pascal-app/core'
import { AnimationMixer, BoxGeometry, Group, Mesh, Raycaster, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { armView } from './arm-view'
import { gripSize, itemUse, portable, seatSlots } from './furniture'
import { isPadInput } from './pad'
import { nearbyAction, propSession } from './prop-actions'
import { sitMotion, walkerRig } from './walker-rig'

function fixture(name: string, dimensions: [number, number, number]) {
  const item = ItemNode.parse({
    asset: {
      id: 'example',
      name,
      dimensions,
      category: 'furniture',
      src: '/demo.glb',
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
afterEach(() => {
  sceneRegistry.clear()
  useScene.setState({ nodes: {} })
})
function box(w: number, h: number, d: number, y: number, z = 0) {
  const obj = new Mesh(new BoxGeometry(w, h, d))
  obj.position.set(0, y, z)
  obj.updateMatrixWorld()
  return obj
}
const floor = box(4, 0.1, 4, -0.05)
test('single desk chairs and slatted seats qualify, wide holes and furniture sets do not', () => {
  const { item, root } = fixture('书桌椅', [0.46, 0.44, 0.5])
  const model = new Group()
  root.add(model)
  for (const z of [-0.18, -0.06, 0.06, 0.18]) model.add(box(0.46, 0.04, 0.1, 0.42, z))
  expect(itemUse(item)).toBe('seat')
  expect(seatSlots(item, root)).toHaveLength(1)
  expect(itemUse(fixture('桌椅组合', [1, 0.8, 1]).item)).toBeUndefined()
  model.remove(model.children[1]!, model.children[2]!)
  expect(seatSlots({ ...item }, root)).toHaveLength(0)
})
test('only real footrests can supply a step on a tall stool', () => {
  const { item, root } = fixture('高脚凳', [0.47, 0.99, 0.48])
  const model = new Group().add(box(0.47, 0.05, 0.48, 0.965))
  root.add(model)
  expect(seatSlots(item, root)[0]?.footrest).toBeUndefined()
  model.add(box(0.44, 0.03, 0.06, 0.31, 0.23))
  expect(seatSlots({ ...item }, root)[0]?.footrest?.y).toBeCloseTo(0.325)
  expect(nearbyAction(floor, new Vector3(0, 1, 0.8), 0, 0, undefined, 0.65)).toBeUndefined()
})
test('recline stays on the sofa, reverses through sitting, and is absent from regular chairs', () => {
  const { item, root, id } = fixture('沙发', [2.4, 0.8, 0.84])
  root.add(new Group().add(box(2.4, 0.43, 0.84, 0.215)))
  const seat = seatSlots(item, root)[0]!
  expect(seat.lounge).toBeTruthy()
  const start = new Vector3(0, 1.1, 1)
  const motion = sitMotion({ id, item, root, type: 'seat', seat }, start, 0, 0, 1)
  const actor = new Group()
  function advance(seated: boolean) {
    for (let i = 0; i < 90; i++) motion.step(1 / 60, seated, actor, null)
  }
  advance(true)
  const sitting = actor.position.clone()
  motion.lying = true
  advance(true)
  expect(motion.recline).toBe(1)
  expect(Math.abs(actor.position.x)).toBeLessThan(0.4)
  motion.lying = false
  advance(true)
  expect(actor.position.distanceTo(sitting)).toBeLessThan(0.00001)
  advance(false)
  expect(actor.position.distanceTo(start)).toBeLessThan(0.00001)
  expect(
    seatSlots({ ...item, asset: { ...item.asset, name: '木凳' } }, root)[0]?.lounge,
  ).toBeUndefined()
})
test('press an unconfigured product at the aimed spot only in reach and with line of sight', () => {
  const { root } = fixture('新产品', [0.3, 0.26, 0.25])
  root.add(new Group().add(box(0.3, 0.26, 0.25, 0.13)))
  root.position.y = 0.85
  root.updateMatrixWorld(true)
  const pos = new Vector3(0, 1, 0.72)
  const aim = new Raycaster(pos, new Vector3(0, 0, -1))
  expect(nearbyAction(floor, pos, 0, 0)).toBeUndefined()
  const action = nearbyAction(floor, pos, 0, 0, undefined, 1, aim)
  expect(action?.type).toBe('press')
  if (action?.type === 'press') expect(action.point.z).toBeCloseTo(0.125)
  expect(nearbyAction(floor, pos.clone().setZ(1.48), 0, 0, undefined, 1, aim)?.type).toBe('closer')
  expect(nearbyAction(box(2, 2, 0.08, 1, 0.44), pos, 0, 0, undefined, 1, aim)).toBeUndefined()
})
test('one contact per press, cancellation and exit restore switch state', () => {
  const { root, item, id } = fixture('壁灯', [0.2, 0.3, 0.13])
  item.asset.interactive = {
    controls: [{ kind: 'toggle', default: false }],
    effects: [{ kind: 'animation', clips: { on: 'run' } }],
  }
  useInteractive.getState().initItem(id, item.asset.interactive)
  try {
    const props = propSession()
    const action = {
      type: 'switch' as const,
      root,
      item,
      id,
      point: new Vector3(0, 1, 0),
      on: false,
      index: 0,
    }
    const on = () => useInteractive.getState().items[id]!.controlValues[0]
    props.start(action)
    props.step(0.1)
    props.cancel()
    expect(on()).toBe(false)
    props.start(action)
    for (let i = 0; i < 3; i++) props.step(0.1)
    expect(on()).toBe(false)
    props.step(0.1)
    expect(on()).toBe(true)
    for (let i = 0; i < 5; i++) props.step(0.1)
    expect(on()).toBe(true)
    expect(props.gesture).toBeUndefined()
    props.reset()
    expect(on()).toBe(false)
  } finally {
    useInteractive.getState().removeItem(id)
  }
})
test('pickup and drop transfer at contact and support two hands', () => {
  const prop = fixture('礼盒', [0.4, 0.3, 0.36])
  new Group().add(prop.root)
  const session = propSession()
  expect(gripSize(prop.item).both).toBe(true)
  expect(gripSize(fixture('杯子', [0.11, 0.15, 0.13]).item).both).toBe(false)
  expect(portable({ ...prop.item, asset: { ...prop.item.asset, attachTo: 'wall' } })).toBe(false)
  session.start({ ...prop, type: 'pickup' })
  for (let i = 0; i < 5; i++) expect(session.step(0.1)).toBe(false)
  expect(session.held).toBeUndefined()
  expect(session.step(0.1)).toBe(true)
  expect(session.held?.id).toBe(prop.id)
  for (let i = 0; i < 5; i++) session.step(0.1)
  const point = new Vector3(0, 0.75, 1)
  session.start({ ...prop, type: 'drop', point })
  for (let i = 0; i < 5; i++) session.step(0.1)
  expect(session.held?.id).toBe(prop.id)
  session.step(0.1)
  expect(session.held).toBeUndefined()
  expect(prop.root.position.toArray()).toEqual(point.toArray())
  session.reset()
  expect(prop.root.position.length()).toBe(0)
  expect(isPadInput({ type: 'alternate' })).toBe(true)
  expect(isPadInput({ type: 'operate' })).toBe(true)
})
test('the cast can lean down without sinking, reach up, and render just its arms', async () => {
  const bytes = await readFile(
    new URL('../../../../../../apps/editor/public/walkers/cast.glb', import.meta.url),
  )
  const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  scene.name = 'WalkthroughActor'
  const mesh = scene.getObjectByName('Cedar') as SkinnedMesh
  expect(mesh).toBeInstanceOf(SkinnedMesh)
  mesh.visible = true
  const body = mesh.geometry
  armView(scene, true)
  expect(mesh.geometry.index!.count).toBeGreaterThan(300)
  expect(mesh.geometry.index!.count).toBeLessThan(body.index!.count)
  armView(scene, false)
  expect(mesh.geometry).toBe(body)
  const rig = walkerRig(scene)
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(animations.find((c) => c.name === 'Idle_Loop')!).play()
  mixer.update(0.2)
  const pos = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
  const foot = pos('foot_l')
  const prop = fixture('按键', [0.2, 0.2, 0.2])
  for (const height of [0.18, 1.19, 1.97]) {
    const props = propSession()
    const point = new Vector3(-0.1, height, height > 1.7 ? 0.22 : 0.6)
    props.start({ ...prop, type: 'press', point })
    for (let i = 0; i < 38; i++) {
      props.step(0.01)
      rig.hands(props, 1, false, 0)
      if (height < 1.7) expect(pos('foot_l').y).toBeGreaterThan(foot.y - 0.01)
      if (i === 37) {
        expect(pos('hand_r').distanceTo(point)).toBeLessThan(0.17)
        if (height < 0.4) expect(pos('Head').y).toBeLessThan(0.9)
        if (height > 1.7) expect(pos('foot_l').y).toBeGreaterThan(foot.y + 0.05)
      }
      rig.restore()
      expect(pos('foot_l').distanceTo(foot)).toBeLessThan(0.0001)
    }
  }
})
