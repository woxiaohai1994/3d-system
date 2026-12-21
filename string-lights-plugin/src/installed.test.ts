import { expect, test } from 'bun:test'
import { type AnyNode, type AnyNodeId, LevelNode, WallNode, WindowNode } from '@pascal-app/core'
import { groupsFor } from './groups'
import { installedLights } from './installed'
import { StringLightNode } from './schema'

const level = LevelNode.parse({ level: 0 })
const wall = WallNode.parse({ parentId: level.id, start: [0, 0], end: [5, 0] })
const win = WindowNode.parse({ parentId: wall.id, wallId: wall.id, position: [1, 1, 0] })
const anchor = (nodeId: string, index: number) => ({
  nodeId,
  index,
  localPosition: [0, 0, 0],
  referencePosition: [0, 0, 0],
})
const graph = (...nodes: { id: string; parentId?: string | null }[]) =>
  Object.fromEntries(nodes.map((n) => [n.id, n])) as Record<AnyNodeId, AnyNode>

test('every host opens a shared light exactly once, and an unbound path stays in the scene list', () => {
  const frame = StringLightNode.parse({
    parentId: level.id,
    surfaceTargets: [win.id],
    anchors: [anchor(win.id, 0), anchor(win.id, 1)],
  })
  const mixed = StringLightNode.parse({
    parentId: level.id,
    anchors: [anchor(wall.id, 0), anchor(win.id, 1)],
  })
  const dropped = StringLightNode.parse({
    parentId: level.id,
    surfaceTargets: ['gone'],
    missingSupports: [0],
  })
  const nodes = graph(level, wall, win, frame, mixed, dropped)
  const index = installedLights(nodes)
  expect(index.all.map((l) => l.id)).toEqual([frame.id, mixed.id, dropped.id])
  expect(index.byHost.get(win.id)?.map((l) => l.id)).toEqual([frame.id, mixed.id])
  expect(index.byHost.get(wall.id)?.map((l) => l.id)).toEqual([mixed.id])
  expect(index.hosts.get(mixed.id)).toEqual([wall, win])
  expect(index.byHost.has('gone')).toBe(false)
  expect(installedLights(nodes)).toBe(index)
  const removed = graph(level, wall, dropped)
  expect(installedLights(removed).byHost.size).toBe(0)
  expect(installedLights(nodes).byHost.size).toBe(2)
})

test('grouped roof, roof segments and selection proxies share a single link', () => {
  const roof = { id: 'r', type: 'roof' }
  const segment = { id: 's', type: 'roof-segment', parentId: 'r' }
  const segment2 = {
    id: 't',
    type: 'roof-segment',
    parentId: 'r',
    metadata: { nodeSelectionProxyId: 'p' },
  }
  const proxy = { id: 'p', type: 'block' }
  const light = StringLightNode.parse({ parentId: level.id, surfaceTargets: ['s', 't'] })
  const index = installedLights(graph(level, roof, segment, segment2, proxy, light))
  for (const id of ['s', 'r', 't', 'p'])
    expect(index.byHost.get(id)?.map((l) => l.id)).toEqual([light.id])
  expect(index.all.length).toBe(1)
})

test('old and new variants share one filter, keeping switched-off lights but excluding drafts and previews', () => {
  const building = {
    id: 'b',
    type: 'building',
    metadata: { variant: { shape: 'north', festival: 2 } },
  }
  const active = StringLightNode.parse({
    parentId: level.id,
    visible: false,
    quickMount: 'eave',
    fixture: 'icicle',
    surfaceTargets: [wall.id],
    metadata: { lighting: { festival: 2, switchedOff: true } },
  })
  const inactive = StringLightNode.parse({
    ...active,
    id: undefined,
    metadata: { lighting: { shape: 'east' } },
  })
  const christmas = StringLightNode.parse({
    ...active,
    id: undefined,
    metadata: { lighting: { festival: 3 } },
  })
  const ghost = StringLightNode.parse({
    ...active,
    id: undefined,
    metadata: { isGhostPreview: true },
  })
  const draft = StringLightNode.parse({ ...active, id: undefined, metadata: { lightDraft: true } })
  const nodes = graph(
    building,
    { ...level, parentId: 'b' },
    wall,
    active,
    inactive,
    christmas,
    ghost,
    draft,
  )
  expect(installedLights(nodes).all).toEqual([active])
  expect(groupsFor(nodes, 'b').get('eave')).toEqual([active])
  expect(installedLights(nodes).byHost.get(wall.id)).toEqual([active])
})

test('point references and scatter frames resolve without stale links after retargeting', () => {
  const attachment = { nodeId: win.id, kind: 'frame', parameters: {} }
  const span = StringLightNode.parse({
    parentId: level.id,
    anchors: [{ ...anchor(wall.id, 0), attachment }],
  })
  const scatter = StringLightNode.parse({
    parentId: level.id,
    mode: 'scatter',
    scatterAttachment: {
      nodeId: wall.id,
      points: Array.from({ length: 4 }, () => ({ position: [0, 0, 0], attachment })),
    },
  })
  const index = installedLights(graph(level, wall, win, span, scatter))
  expect(index.byHost.get(win.id)).toEqual([span, scatter])
  expect(index.byHost.get(wall.id)).toEqual([span, scatter])
  const retargeted = StringLightNode.parse({ ...span, anchors: [anchor(win.id, 0)] })
  const next = installedLights(graph(level, wall, win, retargeted, scatter))
  expect(next.byHost.get(wall.id)).toEqual([scatter])
  expect(next.byHost.get(win.id)).toEqual([retargeted, scatter])
})
