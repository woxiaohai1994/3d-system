import { expect, test } from 'bun:test'
import { advanceWithBuildBudget, buildStart } from './build-budget'

test('the first progressive build sets a deadline shared until the next frame', () => {
  advanceWithBuildBudget(() => {
    expect(buildStart(7)).toBe(7)
    expect(buildStart(12)).toBe(7)
    advanceWithBuildBudget(() => expect(buildStart(20)).toBe(20), 0)
    expect(buildStart(21)).toBe(7)
  }, 0)
  advanceWithBuildBudget(() => expect(buildStart(25)).toBe(25), 0)
})
test('unmounted or throwing canvases do not leak a deadline', () => {
  expect(() =>
    advanceWithBuildBudget(() => {
      buildStart(8)
      throw Error('interrupted')
    }, 0),
  ).toThrow()
  expect(buildStart(10)).toBe(10)
  expect(buildStart(11)).toBe(11)
})
