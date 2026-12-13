import { afterEach, expect, test } from 'bun:test'
import { type AnyNodeDefinition, nodeRegistry, registerNode, useScene } from '@pascal-app/core'
import { BoxGeometry, Mesh } from 'three'
import { z } from 'zod'
import {
  buildPreview,
  previewField,
  segmentedField,
  THUMBNAIL_EXTENSION,
  thumbnailSpec,
} from './component-preview'

const snapshot = nodeRegistry._snapshot()
afterEach(snapshot)

const kind = 'test-canopy'
const schema = z.object({
  type: z.literal(kind),
  id: z.string().default('sample'),
  variant: z.enum(['short', 'wide']),
  weave: z.enum(['plain', 'open']).default('plain'),
})
const sample = {
  kind,
  schema,
  schemaVersion: 1,
  category: 'utility',
  capabilities: {},
  defaults: () => ({ variant: 'short' }),
  geometry: (node: { variant: string }) =>
    new Mesh(new BoxGeometry(node.variant === 'short' ? 1 : 3, 1, 1)),
} as unknown as AnyNodeDefinition

test('a newly registered geometry kind produces previews without adding panel code or scene nodes', () => {
  const state = useScene.getState()
  registerNode(sample)
  expect(segmentedField(kind, ['short', 'wide'])).toBe('variant')
  expect(segmentedField(kind, ['unrelated', 'switch'])).toBeUndefined()
  expect(previewField(sample, 'system')).toBe(false)
  for (const [variant, width] of [
    ['short', 1],
    ['wide', 3],
  ] as const) {
    const model = buildPreview({ type: kind, variant }) as Mesh<BoxGeometry>
    expect(model.geometry.parameters.width).toBe(width)
    model.geometry.dispose()
  }
  expect(useScene.getState()).toBe(state)
})

test('plugin-specific image, field and style declarations take effect through the registry', () => {
  const styles = [{ id: 'shade', label: 'Shade', patch: { weave: 'plain' }, selected: true }]
  const spec = {
    fields: ['weave'],
    image: (n: { weave: string }) => (n.weave === 'open' ? '/woven.webp' : undefined),
    styles: () => styles,
  }
  registerNode({ ...sample, extensions: { [THUMBNAIL_EXTENSION]: spec } })
  expect(segmentedField(kind, ['plain', 'open'])).toBe('weave')
  expect(segmentedField(kind, ['short', 'wide'])).toBeUndefined()
  expect(buildPreview({ type: kind, weave: 'open' })).toBe('/woven.webp')
  expect(buildPreview({ type: kind, weave: 'plain' })).toBeInstanceOf(Mesh)
  expect(thumbnailSpec(nodeRegistry.get(kind))).toBeDefined()
  expect(Object.is(thumbnailSpec(nodeRegistry.get(kind))?.styles, spec.styles)).toBe(true)
  expect(buildPreview({ type: 'not-registered' })).toBeNull()
})
