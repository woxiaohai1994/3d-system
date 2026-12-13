import { expect, test } from 'bun:test'
import { SiteNode, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import {
  getEnvironmentBrightness,
  normalizeEnvironmentBrightness,
} from '../../packages/viewer/src/lib/environment-brightness'

test('missing or malformed fill settings keep the original lighting and explicit gains are bounded', () => {
  for (const value of [undefined, null, '2', NaN, Infinity]) {
    expect(normalizeEnvironmentBrightness(value)).toBe(1)
  }
  expect(normalizeEnvironmentBrightness(-1)).toBe(0)
  expect(normalizeEnvironmentBrightness(0)).toBe(0)
  expect(normalizeEnvironmentBrightness(2.5)).toBe(2.5)
  expect(normalizeEnvironmentBrightness(6)).toBe(6)
  expect(normalizeEnvironmentBrightness(8.5)).toBe(8.5)
  expect(normalizeEnvironmentBrightness(10)).toBe(10)
  expect(normalizeEnvironmentBrightness(100)).toBe(10)
})

test('environment fill follows the project and previews without rewriting the saved sky', () => {
  const initial = useScene.getState()
  const site = SiteNode.parse({
    metadata: {
      environment: { enabled: true, configuration: { sky: { exposureCompensation: 0.5 } } },
      environmentBrightness: 2.5,
      snowCover: 0.56,
    },
  })
  const other = SiteNode.parse({})
  const live = useLiveNodeOverrides.getState()
  try {
    const saved = JSON.stringify(site)
    useScene.setState({ nodes: { [site.id]: site, [other.id]: other }, rootNodeIds: [site.id] })
    expect(getEnvironmentBrightness()).toBe(2.5)
    live.set(site.id, { environmentBrightness: 0 })
    expect(getEnvironmentBrightness()).toBe(0)
    expect(JSON.stringify(useScene.getState().nodes[site.id])).toBe(saved)
    useScene.setState({ rootNodeIds: [other.id] })
    expect(getEnvironmentBrightness()).toBe(1)
    live.clearFields(site.id, ['environmentBrightness'])
    const reopened = SiteNode.parse(JSON.parse(saved))
    useScene.setState({ rootNodeIds: [site.id], nodes: { [site.id]: reopened } })
    expect(getEnvironmentBrightness()).toBe(2.5)
    expect(reopened.metadata).toEqual(site.metadata)
  } finally {
    live.clear(site.id)
    useScene.setState(initial)
    useScene.temporal.getState().clear()
  }
})
