import { ColumnNode, LevelNode } from '@pascal-app/core'
import { expect, test } from 'bun:test'
import { layoutOnHost, shaftRange } from './quick-layout'
import { buildCable } from './layout'
import { LightSettings, MAX_SUPPORTS } from './schema'

for (const crossSection of ['round', 'octagonal', 'rectangular'] as const) {
  test('the ' + crossSection + ' post preserves end heights on reverse and turn changes', () => {
    const level = LevelNode.parse({ level: 0 })
    const column = ColumnNode.parse({
      parentId: level.id,
      height: 3.5,
      radius: 0.23,
      width: 0.53,
      depth: 0.34,
      crossSection,
      shaftCornerRadius: 0.035,
    })
    const nodes = { [level.id]: level, [column.id]: column }
    const { bottom, span } = shaftRange(column)
    const build = (reverse: boolean, turns: number) =>
      layoutOnHost(
        nodes,
        column.id,
        true,
        0,
        undefined,
        { bulbSize: 0.042, cableRadius: 0.002 },
        { bottom: 0.2, top: 0.8, turns, reverse },
      )
    const left = build(false, 5),
      right = build(true, 5),
      many = build(false, 18)
    for (const value of [left, right, many]) {
      expect(value.points.length).toBeLessThanOrEqual(MAX_SUPPORTS)
      expect(value.anchors.length).toEqual(value.points.length)
      const path = buildCable(value, undefined, nodes)
      expect(path[0]![1]).toBeCloseTo(bottom + span * 0.2, 7)
      expect(path.at(-1)![1]).toBeCloseTo(bottom + span * 0.8, 7)
      expect(path.every((p, i) => !i || p[1] > path[i - 1]![1])).toBeTrue()
      expect(LightSettings.parse(JSON.parse(JSON.stringify(value))).winding).toEqual(value.winding)
    }
    const sense = (value: typeof left) =>
      value.anchors.slice(1).reduce((sum, a, i) => {
        const [x, , z] = value.anchors[i]!.localPosition
        return sum + x * a.localPosition[2] - z * a.localPosition[0]
      }, 0)
    expect(sense(left)).toBeGreaterThan(0)
    expect(sense(right)).toBeCloseTo(-sense(left), 7)
    expect(() =>
      layoutOnHost(nodes, column.id, true, 0, undefined, undefined, {
        bottom: 0.6,
        top: 0.5,
        turns: 3,
        reverse: false,
      }),
    ).toThrow('柱身')
  })
}
