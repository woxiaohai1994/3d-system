import { afterAll, beforeAll, expect, test } from 'bun:test'
import { nodeRegistry, RoofType, registerNode, useScene } from '@pascal-app/core'
import { builtinPlugin } from '@pascal-app/nodes'
import { Box3, BufferGeometry, Mesh } from 'three'
import {
  buildPreview,
  previewField,
  segmentedField,
} from '../../packages/editor/src/lib/component-preview'

const restore = nodeRegistry._snapshot()
beforeAll(() => {
  for (const def of builtinPlugin.nodes ?? []) if (!nodeRegistry.has(def.kind)) registerNode(def)
})
afterAll(restore)

function checkShape(type: string, config: Record<string, string>) {
  const model = buildPreview({ type, ...config })
  if (!model || typeof model === 'string') throw Error(`Expected a model for ${type}`)
  const bounds = new Box3()
  if (model instanceof BufferGeometry) {
    model.computeBoundingBox()
    bounds.copy(model.boundingBox!)
    model.dispose()
  } else {
    bounds.setFromObject(model)
    model.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose()
    })
  }
  expect(bounds.isEmpty()).toBe(false)
  expect([...bounds.min, ...bounds.max].every(Number.isFinite)).toBe(true)
}
test('registered parametric style candidates have actual finite geometry and leave history untouched', () => {
  const scene = useScene.getState(),
    undo = useScene.temporal.getState().pastStates
  const kinds = new Set<string>()
  for (const def of builtinPlugin.nodes ?? []) {
    for (const group of def.parametrics?.groups ?? [])
      for (const field of group.fields) {
        if (field.kind !== 'enum' || !previewField(def, String(field.key))) continue
        for (const option of field.options) checkShape(def.kind, { [field.key]: option })
        kinds.add(def.kind)
      }
  }
  for (const k of ['shelf', 'fence', 'duct-fitting', 'pipe-fitting', 'hvac-equipment', 'dormer'])
    expect(kinds.has(k)).toBe(true)
  expect(useScene.getState()).toBe(scene)
  expect(useScene.temporal.getState().pastStates).toBe(undo)
})
test('custom controls match unique style enums including split roof rows, not nonvisual switches', () => {
  expect(segmentedField('roof-segment', ['hip', 'gable', 'shed'])).toBe('roofType')
  expect(segmentedField('box-vent', ['cap', 'box', 'dome'])).toBe('style')
  expect(segmentedField('cupola', ['dome', 'pyramid'])).toBe('roofStyle')
  expect(segmentedField('roof-segment', ['left', 'right'])).toBeUndefined()
  for (const roofType of RoofType.options) checkShape('roof-segment', { roofType })
  for (const kind of ['slab', 'window', 'door', 'solar-panel', 'chimney', 'cabinet-module'])
    checkShape(kind, {})
})
