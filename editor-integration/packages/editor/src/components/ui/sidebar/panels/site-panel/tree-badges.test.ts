import { expect, test } from 'bun:test'
import {
  type AnyNodeDefinition,
  type InspectorExtension,
  loadPlugin,
  nodeRegistry,
  registerNode,
} from '@pascal-app/core'
import { collectTreeBadges } from './tree-badges'

test('tree extensions share one lazy badge across kinds and respect project installation', async () => {
  const restore = nodeRegistry._snapshot()
  let loads = 0
  const extension: InspectorExtension = {
    id: 'test:attachments:count',
    pluginId: 'test:attachments',
    kinds: ['*'],
    excludeKinds: ['test:excluded'],
    title: 'Attachments',
    icon: { kind: 'url', src: '/icon.svg' },
    component: async () => ({ default: () => null }),
    treeBadgeVisible: () => false,
    treeBadge: async () => {
      loads++
      return { default: () => null }
    },
  }
  try {
    nodeRegistry._reset()
    await loadPlugin({
      id: extension.pluginId,
      apiVersion: 1,
      inspectorExtensions: [
        extension,
        { ...extension, id: 'test:inspector-only', treeBadge: undefined },
      ],
    })
    for (const kind of ['test:host', 'test:other', 'test:excluded']) {
      registerNode({ kind, schemaVersion: 1 } as AnyNodeDefinition)
    }

    expect(collectTreeBadges([])).toHaveLength(0)
    const badges = collectTreeBadges([extension.pluginId])
    expect(badges).toHaveLength(1)
    expect(badges[0]?.id).toBe(extension.id)
    expect(badges[0]?.kinds).toEqual(new Set(['test:host', 'test:other']))
    expect(badges[0]?.visible).toBe(extension.treeBadgeVisible)
    expect(loads).toBe(0)
  } finally {
    restore()
  }
})
