import { expect, test } from 'bun:test'
import {
  isMovable,
  LevelNode,
  nodeRegistry,
  registerNode,
  type AnyNode,
  type AnyNodeDefinition,
  type SceneApi,
} from '@pascal-app/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { stringLightsAI } from './ai'
import { createBlendNodes } from './blend-commands'
import { changeLightNode, createLightNode } from './commands'
import { stringLightDefinition } from './definition'
import { makeLayout } from './layout'
import { lightMoveHandles } from './move-handles'
import { ProductGrid, products } from './products'
import { endpointStyle, lightQuickActions } from './quick-actions'
import { bulbLook } from './quick-layout'
import { isBlendBoundary, resolveLightNode, validateBlendRelations } from './resolved-light'
import { StringLightNode, type Vec3 } from './schema'
import { defaultSurfaceLayout, prepareSurfaceLayout } from './surface-layout'

const parentId = LevelNode.parse({ level: 0 }).id
const points: Vec3[] = [
  [0, 1, 0],
  [0.5, 1.2, 0],
  [1, 1, 0],
]
const cover = { bottom: 0.1, top: 0.9, inset: 0.02 }
const leaf = StringLightNode.parse({
  ...bulbLook('mini'),
  parentId,
  points,
  anchors: points.map((p, index) => ({
    index,
    nodeId: 'item_plant',
    localPosition: p,
    referencePosition: p,
    normal: [0, 0, 1],
  })),
  surfaceTargets: ['item_plant'],
  quickMount: 'bush',
  foliage: { ...cover, density: 1 },
  cableVisible: false,
  curve: 'straight',
})
const path = StringLightNode.parse({
  parentId,
  points: [
    [0, 2, 1],
    [1, 2, 1],
  ],
})
const legacy = StringLightNode.parse({
  ...leaf,
  foliage: { ...cover, turns: 4, cells: [0, 1] },
  cableVisible: true,
})

test('foliage shortcuts reopen coverage without offering path edits or detached movement', () => {
  for (const quickMount of ['tree', 'bush', 'vine', 'wreath'] as const) {
    const node = { ...leaf, quickMount }
    expect(lightQuickActions({ node }).map((action) => action.label)).toEqual(['调整枝叶范围'])
    expect(
      lightMoveHandles.every(
        (handle) =>
          handle.kind === 'linear-resize' && handle.visible?.(node, {} as SceneApi) === false,
      ),
    ).toBeTrue()
    expect(() => endpointStyle(node, 'straight')).toThrow('枝叶')
    expect(() => endpointStyle(node, 'sag')).toThrow('枝叶')
    for (const kind of ['follow', 'wrap'] as const)
      expect(() => prepareSurfaceLayout(node, parentId, { ...defaultSurfaceLayout, kind })).toThrow(
        '枝叶',
      )
  }
  expect(lightQuickActions({ node: path }).map((action) => action.label)).toContain('自然下垂')
  expect(
    lightMoveHandles.every(
      (handle) => handle.kind === 'linear-resize' && handle.visible?.(path, {} as SceneApi),
    ),
  ).toBeTrue()
})

test('native move capability and floorplan handles stay off for attached plant lights', () => {
  const restore = nodeRegistry._snapshot()
  try {
    if (!nodeRegistry.get(stringLightDefinition.kind))
      registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
    for (const node of [path, leaf, legacy]) {
      expect(isMovable(node as unknown as AnyNode)).toBe(!node.foliage)
      const plan = stringLightDefinition.floorplan!(node, {
        sceneNodes: {},
        resolve: () => undefined,
        viewState: { selected: true },
      } as unknown as Parameters<NonNullable<typeof stringLightDefinition.floorplan>>[1])
      if (plan?.kind !== 'group') throw new Error('expected a floorplan group')
      expect(plan.children.some((c) => c.kind === 'circle')).toBeTrue()
      for (const kind of ['move-handle', 'endpoint-handle'])
        expect(plan.children.some((c) => c.kind === kind)).toBe(!node.foliage)
    }
  } finally {
    restore()
  }
})

test('product choices for installed foliage match the fixtures accepted by commands', () => {
  const choices = (value: StringLightNode) =>
    renderToStaticMarkup(createElement(ProductGrid, { value, change() {} }))
  const plant = choices(leaf)
  const plain = choices(path)
  for (const [head, fixture] of products) {
    const card = fixture === 'strand' ? `data-head="${head}"` : `data-product="${head + fixture}"`
    expect(plain).toContain(card)
    expect(plant.includes(card)).toBe(fixture === 'strand')
    if (fixture !== 'strand') {
      expect(() => changeLightNode(leaf, { fixture })).toThrow('枝叶')
      expect(() => createLightNode({ ...leaf, fixture }, parentId)).toThrow('枝叶')
    } else {
      const changed = changeLightNode(leaf, { ...bulbLook(head), fixture, brightness: 2 })
      expect(changed.brightness).toBe(2)
      expect(makeLayout(changed).bulbs.map((lamp) => lamp.axis)).toEqual(
        leaf.anchors.map((a) => a.normal),
      )
      expect(makeLayout(changed).runs).toHaveLength(0)
    }
  }
})

test('a route command cannot silently replace scattered bulbs with a wire or zero lights', () => {
  for (const patch of [
    { mode: 'scatter' },
    { curve: 'sag' },
    { closed: true },
    { cableVisible: true },
    { missingSupports: [0, 1, 2] },
    { position: [3, 0, 0] },
    { rotation: [0, Math.PI, 0] },
    { points: points.map(([x, y, z]) => [x, y + 5, z]) },
    { surfaceTargets: ['item_other'] },
    { foliage: undefined },
    { foliage: legacy.foliage },
    { anchors: [] },
    { anchors: leaf.anchors.map((a) => ({ ...a, normal: undefined })) },
    { anchors: leaf.anchors.map((a) => ({ ...a, index: 0 })) },
  ])
    expect(() => changeLightNode(leaf, patch)).toThrow('枝叶')
  for (const anchors of [[], leaf.anchors.map((a) => ({ ...a, normal: undefined }))])
    expect(() => createLightNode({ ...leaf, anchors }, parentId)).toThrow('枝叶')
  expect(makeLayout(createLightNode(leaf, parentId)).bulbs).toHaveLength(points.length)
})

test('AI commands identify attached lights and reject transforms, unsupported fixtures and blends', () => {
  const context = {
    nodes: { [leaf.id]: leaf, [path.id]: path } as unknown as Record<string, AnyNode>,
    selectedIds: [leaf.id],
    levelId: parentId,
  }
  const command = (patch: Record<string, unknown>) =>
    stringLightsAI.prepare('update', { nodeId: leaf.id, ...patch }, context)
  expect(stringLightsAI.describe(context)).toContain('"foliage":"scattered"')
  expect(() => command({ fixture: 'clip' })).toThrow('枝叶')
  expect(() => command({ position: [0, 0, 2] })).toThrow('枝叶')
  expect(() =>
    stringLightsAI.prepare('blend', { fromId: path.id, toId: leaf.id, count: 1 }, context),
  ).toThrow('独立')
  expect(command({ brightness: 3 })[0]).toMatchObject({
    op: 'update',
    data: { brightness: 3, points },
  })
})

test('exclude foliage on either side of a new blend and keep existing wired blends replayable', () => {
  const second = StringLightNode.parse({ parentId, points })
  const scene = { [leaf.id]: leaf, [path.id]: path, [second.id]: second }
  const context = { node: (id: string) => scene[id] }
  expect(isBlendBoundary(leaf)).toBeFalse()
  expect(isBlendBoundary(legacy)).toBeFalse()
  for (const [from, to] of [
    [leaf, path],
    [path, leaf],
  ] as const)
    expect(() => createBlendNodes(from.id, to.id, 1, false, context)).toThrow('独立')
  const [middle] = createBlendNodes(second.id, path.id, 1, false, context)
  expect(makeLayout(middle!).bulbs.length).toBeGreaterThan(0)
  const saved = { ...middle!, blend: { ...middle!.blend!, fromId: legacy.id } }
  const connected = { ...scene, [saved.id]: saved, [legacy.id]: legacy }
  expect(resolveLightNode(saved, { node: (id) => connected[id] }).warning).toBeUndefined()
  expect(() => validateBlendRelations(leaf, connected)).toThrow('混合边界')
})
