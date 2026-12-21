import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeDefinition,
  DoorNode,
  ItemNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  useScene,
  WallNode,
} from '@pascal-app/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { captureLightAttachments } from './attachment'
import { checkLightChange, updateLight } from './commands'
import { stringLightDefinition } from './definition'
import { buildLightGeometry } from './geometry'
import { installedLights } from './installed'
import { LightPalette } from './light-colors'
import { makeLayout } from './layout'
import { doorDropChoice, ProductGrid, productPatch, products } from './products'
import { layoutOnHost } from './quick-layout'
import { LightSettings, StringLightNode, type Vec3 } from './schema'

function product(key: string) {
  const entry = products.find(([head, fixture]) => head + fixture === key)
  if (!entry) throw new Error(`Missing product ${key}`)
  return entry
}
const level = LevelNode.parse({ level: 0 })
const asset = { id: 'porch', name: 'Porch', category: 'decor', thumbnail: '', src: '/porch.glb' }
const porch = (x: number) => ItemNode.parse({ parentId: level.id, asset, position: [x, 0, 0] })
function install(host: ReturnType<typeof porch>) {
  const local: Vec3[] = [
    [-2, 2.6, 1],
    [2, 2.6, 1],
    [2, 2.6, -1],
  ]
  const points = local.map(([x, y, z]) => [x + host.position[0], y, z])
  return captureLightAttachments(
    StringLightNode.parse({
      parentId: level.id,
      ...productPatch(LightSettings.parse({}), product('c9clip')),
      curve: 'straight',
      points,
      surfaceTargets: [host.id],
      anchors: local.map((localPosition, index) => ({
        index,
        nodeId: host.id,
        localPosition,
        referencePosition: points[index],
      })),
      colors: ['#ff0077', '#0066cc'],
      colorRule: 'sequence',
      spacing: 0.23,
      cableColor: '#113344',
      effect: 'pulse',
      brightness: 2.4,
      metadata: { lighting: { channel: 'porch' } },
    }),
    { [level.id]: level, [host.id]: host },
  )
}

test('the inspector and catalog offer complete fixtures for a prewired path', () => {
  const value = install(porch(0))
  const props = { value, change() {} }
  const grid = renderToStaticMarkup(createElement(ProductGrid, props))
  for (const key of ['c9clip', 'ministrand', 'miniicicle', 'minicurtain'])
    expect(grid).toContain(`data-product="${key}"`)
  expect(grid).not.toContain('data-product="c9stake"')
  const draft = productPatch(LightSettings.parse({}), product('c6strand'))
  expect(draft.colors).toBeUndefined()
  expect(draft.spacing).toBe(0.15)
})

test('a prewired non-stake path keeps ordinary fixture choices, a stake path keeps only stakes', () => {
  const path = StringLightNode.parse({
    ...install(porch(0)),
    fixture: 'strand',
    bulbHead: 's14',
    quickMount: 'path',
  })
  const grid = (value: StringLightNode) =>
    renderToStaticMarkup(createElement(ProductGrid, { value, change() {} }))
  const choices = grid(path)
  for (const key of ['ministrand', 'miniicicle', 'minicurtain'])
    expect(choices).toContain(`data-product="${key}"`)
  expect(choices).not.toContain('data-product="c9stake"')
  const stakes = grid({ ...path, fixture: 'stake', bulbHead: 'c9' })
  expect(stakes).toContain('data-head="c9"')
  expect(stakes.match(/data-head=/g)).toHaveLength(1)
})

test('two porch instances sharing a GLB swap independently, including undo and redo', () => {
  const before = useScene.getState()
  const restore = nodeRegistry._snapshot()
  const history = useScene.temporal.getState
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  let flush: FrameRequestCallback | undefined
  try {
    globalThis.requestAnimationFrame = (fn) => {
      flush = fn
      return 1
    }
    globalThis.cancelAnimationFrame = () => {
      flush = undefined
    }
    if (!nodeRegistry.get(stringLightDefinition.kind))
      registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
    const a = porch(0)
    const b = porch(10)
    const first = install(a)
    const second = install(b)
    const children = [a, b, first, second]
    const nodes: Record<string, AnyNode> = Object.fromEntries(
      children.map((n) => [n.id, n as unknown as AnyNode]),
    )
    nodes[level.id] = { ...level, children: children.map((n) => n.id) as typeof level.children }
    useScene.setState({ nodes, rootNodeIds: [level.id], dirtyNodes: new Set(), readOnly: false })
    history().resume()
    history().clear()
    const read = (host: typeof a) => {
      const light = installedLights(useScene.getState().nodes).byHost.get(host.id)?.[0]
      if (!light) throw new Error(`Missing string on ${host.id}`)
      return light
    }
    const swap = (host: typeof a, key: string) => {
      const old = read(host)
      const next = updateLight(old.id, productPatch(old, product(key)))
      flush?.(0)
      expect(next.id).toEqual(old.id)
      expect(next.fixture).toBe(product(key)[1])
      expect(next.bulbHead).toBe(
        ['curtain', 'icicle'].includes(next.fixture) && old.bulbHead !== 's14'
          ? old.bulbHead
          : product(key)[0],
      )
      for (const field of [
        'points',
        'anchors',
        'surfaceTargets',
        'metadata',
        'colors',
        'colorRule',
        'effect',
        'brightness',
        'spacing',
      ] as const)
        expect(next[field]).toEqual(old[field])
      const geometry = buildLightGeometry(next)
      try {
        expect(geometry.layout.bulbs.length).toBeGreaterThan(0)
        return geometry.layout.bulbs.length
      } finally {
        geometry.dispose()
      }
    }
    swap(a, 's14strand')
    const icicles = swap(a, 'miniicicle')
    expect(read(a).hemStyle).toBe('icicle')
    expect(swap(a, 'minicurtain')).toBeGreaterThan(icicles)
    expect(read(a).hemStyle).toBe('even')
    expect(read(b)).toEqual(second)
    history().undo()
    expect(read(a).fixture).toBe('icicle')
    expect(read(b)).toEqual(second)
    history().redo()
    const curtain = read(a)
    expect(curtain.fixture).toBe('curtain')
    swap(b, 'miniicicle')
    expect(read(a)).toEqual(curtain)
    swap(a, 'c9clip')
    expect(read(b).fixture).toBe('icicle')
    expect(read(a).anchors).toEqual(first.anchors)
  } finally {
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
    useScene.setState(before)
    history().clear()
    restore()
  }
})

test('a confirmed door swap creates drops in one edit and leaves crossing paths protected', () => {
  const before = useScene.getState()
  const wall = WallNode.parse({ parentId: level.id, start: [-3, 0], end: [3, 0], height: 3 })
  const door = DoorNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [3, 1.1, 0],
    width: 1.5,
    height: 2.2,
  })
  const nodes = { [level.id]: level, [wall.id]: wall, [door.id]: door }
  const settings = layoutOnHost(nodes, door.id, true, 0, undefined, undefined, undefined, {
    range: 'outline',
    clip: false,
  })
  const light = captureLightAttachments(
    StringLightNode.parse({ ...settings, parentId: level.id }),
    nodes,
  )
  expect(light.skipDoorways).toBe(true)
  expect(light.frameRange).toBe('three')
  try {
    useScene.setState({ nodes: { ...nodes, [light.id]: light as unknown as AnyNode } })
    for (const key of ['miniicicle', 'minicurtain']) {
      const option = product(key)
      expect(doorDropChoice(light, option)).toBe(true)
      expect(() => checkLightChange(light.id, productPatch(light, option))).toThrow('门口')
      const { node } = checkLightChange(light.id, productPatch(light, option, true))
      expect(node.skipDoorways).toBe(false)
      expect(node.frameRange).toBe('top')
      expect(makeLayout(node, nodes).bulbs.length).toBeGreaterThan(0)
      expect(node.surfaceTargets).toEqual([door.id])
      for (const other of [
        { ...light, quickMount: 'wall' as const },
        { ...light, surfaceTargets: [door.id, wall.id] },
        { ...light, anchors: light.anchors.map((a, i) => (i ? a : { ...a, nodeId: wall.id })) },
      ]) {
        expect(doorDropChoice(other, option)).toBe(false)
        expect(productPatch(other, option, true)).not.toHaveProperty('skipDoorways')
      }
    }
    expect(doorDropChoice(light, product('c6strand'))).toBe(false)
    expect(light.skipDoorways).toBe(true)
  } finally {
    useScene.setState(before)
  }
})

test('batch styling only offers common products and heads', () => {
  const strand = install(porch(0))
  const clip = LightSettings.parse({ ...strand, ...productPatch(strand, product('c9clip')) })
  const grid = renderToStaticMarkup(
    createElement(ProductGrid, { rows: [strand, clip], changeEach() {} }),
  )
  expect(grid).toContain('data-head="c9"')
  expect(grid).not.toContain('data-head="s14"')
  expect(grid).toContain('data-product="miniicicle"')
  expect(grid).not.toContain('data-product="c9stake"')
})

test('legacy uniform presets with spare colors open as single-color lights', () => {
  const palette = (colorRule: 'uniform' | 'sequence') =>
    renderToStaticMarkup(
      createElement(LightPalette, {
        value: LightSettings.parse({ colors: ['#ff5577', '#88ffbb'], colorRule }),
        change() {},
      }),
    )
  expect(palette('uniform')).not.toMatch(/编辑颜色|Edit color/)
  expect(palette('sequence')).toMatch(/编辑颜色|Edit color/)
})
