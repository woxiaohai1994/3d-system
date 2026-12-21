import { expect, test } from 'bun:test'
import { arrangeSelectionControls } from './selection-control-layout'
test('reopening a distant curve keeps all eight handle centers and both menu rows clickable', () => {
  const controls = [
    [883, 406],
    [872, 401],
    [883, 424],
    [894, 414],
    [886, 400],
    [880, 397],
    [915, 402],
    [876, 397],
  ].map(([x, y], i) => {
    const d = i === 6 ? 32 : 24
    return { x: x! + d / 2, y: y! + d / 2, width: d, height: d }
  })
  const menu = { x: 897, y: 402, width: 394, height: 80 }
  const all = arrangeSelectionControls(controls, 1440, 900, menu)
  expect(all[0]).toEqual(controls[0]!)
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) {
      expect(
        Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
          Math.abs(a.y - b.y) >= (a.height + b.height) / 2,
      ).toBe(true)
    }
})
test('separated supports stay in place and a menu at the edge stays in the viewport', () => {
  const supports = [100, 150, 200].map((x) => ({ x, y: 120, width: 24, height: 24 }))
  const result = arrangeSelectionControls(supports, 600, 720, {
    x: 34,
    y: 15,
    width: 360,
    height: 80,
  })
  expect(result.slice(0, 3)).toEqual(supports)
  expect(result[3]!.x).toBeGreaterThanOrEqual(180)
  expect(result[3]!.y).toBeGreaterThan(150)
})

test('move transparent shortcut hints clear of the selected height control in a narrow view', () => {
  const height = { x: 551, y: 319, width: 32, height: 32 }
  const actions = { x: 416, y: 200, width: 394, height: 80 }
  const hints = { x: 650, y: 360, width: 260, height: 112 }
  const result = arrangeSelectionControls([height], 796, 720, actions, hints)
  expect(result[0]).toEqual(height)
  expect(result[1]).toEqual(actions)
  expect(result[2]!.y).toBeGreaterThan(height.y + height.height / 2 + hints.height / 2)
  expect(result[2]!.x).toBe(hints.x)
})
