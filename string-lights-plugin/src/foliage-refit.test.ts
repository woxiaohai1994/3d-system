import { test, expect } from 'bun:test'
import { LevelNode, useScene, sceneRegistry, type AnyNode } from '@pascal-app/core'
import { TorusGeometry, BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { traceFoliage, coverDefaults } from './foliage'
import { StringLightNode } from './schema'
import { commitLight } from './commands'
import { lightLayoutIssue } from './placement-check'
import { bulbLook, mountKind } from './quick-layout'
import { makeLayout } from './layout'

test('existing leaf lights tolerate overlap and explicit refits still avoid ornaments and furniture', () => {
  const before = useScene.getState()
  const history = useScene.temporal.getState()
  const level = LevelNode.parse({ level: 0 })
  const id = 'item_small_fir',
    otherId = 'item_nearby_shelf'
  const item = (key: string) =>
    ({
      id: key,
      parentId: level.id,
      type: 'item',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      asset: { id: 'oak-fir', src: '/fir.glb' },
    }) as unknown as AnyNode
  const root = new Group(),
    host = new Group()
  const box = (w: number, h: number, d: number, name: string) =>
    new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ name }))
  const leaf = box(0.22, 0.38, 0.22, 'needles'),
    trunk = box(0.045, 0.38, 0.045, 'trunk'),
    ornament = box(0.037, 0.072, 0.067, 'metal'),
    shelf = box(0.025, 0.45, 0.5, 'wood')
  host.add(leaf, trunk)
  root.add(host)
  sceneRegistry.nodes.set(level.id, root)
  sceneRegistry.nodes.set(id, host)
  try {
    useScene.setState({ nodes: { [level.id]: level, [id]: item(id), [otherId]: item(otherId) } })
    const product = StringLightNode.parse({
      parentId: level.id,
      ...bulbLook('mini'),
      bulbSize: 0.006,
      cableRadius: 0.0008,
      spacing: 0.04,
      quickMount: 'tree',
      surfaceTargets: [id],
    })
    const refit = () => ({
      ...product,
      ...traceFoliage(id, level.id, 'tree', product, coverDefaults('tree')),
    })
    const original = refit()
    expect(lightLayoutIssue(original)).toBe('')
    ornament.position.fromArray(original.points[0]!)
    host.add(ornament)
    host.updateWorldMatrix(true, true)
    expect(lightLayoutIssue(original)).toBe('')
    const changed = refit()
    expect(changed.points).not.toContainEqual(original.points[0])
    expect(lightLayoutIssue(changed)).toBe('')
    const layout = makeLayout(changed)
    expect(layout.runs).toHaveLength(0)
    expect(layout.cable).toHaveLength(0)
    expect(changed.cableVisible).toBeFalse()
    expect(layout.bulbs.map((b) => b.mount)).toEqual(changed.points)
    expect(refit().points).toEqual(changed.points)
    const shuffle = traceFoliage(
      id,
      level.id,
      'tree',
      { ...product, seed: product.seed + 1 },
      coverDefaults('tree'),
    )
    expect(shuffle.points).not.toEqual(changed.points)
    const sparse = traceFoliage(id, level.id, 'tree', product, {
      ...coverDefaults('tree'),
      density: 0.5,
    })
    expect(sparse.points.length).toBeLessThan(changed.points.length)
    shelf.position.fromArray(changed.points[0]!)
    root.add(shelf)
    sceneRegistry.nodes.set(otherId, shelf)
    root.updateMatrixWorld(true)
    const installed = commitLight(changed, level.id)
    expect(installed.points).toEqual(changed.points)
    expect(installed.anchors).toHaveLength(changed.points.length)
    expect(installed.anchors.every((a) => a.nodeId === id)).toBeTrue()
    const detour = refit()
    expect(detour.points).not.toEqual(changed.points)
    expect(lightLayoutIssue(detour)).toBe('')
  } finally {
    useScene.setState(before)
    useScene.temporal.setState(history)
    for (const key of [level.id, id, otherId]) sceneRegistry.nodes.delete(key)
    for (const mesh of [leaf, trunk, ornament, shelf]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
})
test('asset tags identify a tree independently of the item id and display name', () => {
  expect(mountKind({ type: 'item', asset: { id: 'new', tags: ['圣诞树'] } })).toBe('tree')
})
test('the hole in a wreath stays empty and no wire crosses it on reload', () => {
  const before = useScene.getState()
  const level = LevelNode.parse({ level: 0 })
  const id = 'item_ring'
  const host = new Group()
  const leaf = new Mesh(
    new TorusGeometry(0.4, 0.08, 14, 48),
    new MeshBasicMaterial({ name: 'needles' }),
  )
  host.add(leaf)
  sceneRegistry.nodes.set(level.id, new Group().add(host))
  sceneRegistry.nodes.set(id, host)
  try {
    useScene.setState({
      nodes: {
        [level.id]: level,
        [id]: { type: 'item', id, parentId: level.id, asset: { id: 'abc' } } as unknown as AnyNode,
      },
    })
    const product = StringLightNode.parse({
      ...bulbLook('mini'),
      parentId: level.id,
      quickMount: 'wreath',
      surfaceTargets: [id],
    })
    const placed = traceFoliage(id, level.id, 'wreath', product, coverDefaults('wreath'))
    const saved = StringLightNode.parse(JSON.parse(JSON.stringify({ ...product, ...placed })))
    expect(saved.points.length).toBeGreaterThan(5)
    expect(saved.points.every(([x, y]) => Math.hypot(x, y) > 0.31)).toBeTrue()
    expect(makeLayout(saved).runs).toHaveLength(0)
    expect(saved.anchors.every((a) => a.nodeId === id)).toBeTrue()
  } finally {
    useScene.setState(before)
    sceneRegistry.nodes.delete(level.id)
    sceneRegistry.nodes.delete(id)
    leaf.geometry.dispose()
    leaf.material.dispose()
  }
})
