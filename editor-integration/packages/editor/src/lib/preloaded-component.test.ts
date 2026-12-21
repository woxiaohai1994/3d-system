import { expect, test } from 'bun:test'
import { preloadComponent, preloadedComponent } from './preloaded-component'

test('only a successfully warmed loader can bypass suspense', async () => {
  const Component = () => null
  const load = async () => ({ default: Component })
  const warm = preloadComponent(load)
  expect(preloadedComponent(load)).toBeUndefined()
  await warm
  expect(preloadedComponent(load)).toBe(Component)
  const failed = async () => {
    throw Error('offline')
  }
  await expect(preloadComponent(failed)).rejects.toThrow('offline')
  expect(preloadedComponent(failed)).toBeUndefined()
})
