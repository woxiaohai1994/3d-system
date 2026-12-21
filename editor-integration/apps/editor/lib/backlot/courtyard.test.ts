import { expect, test } from 'bun:test'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import type { BuildingNode } from '@pascal-app/core/schema'
import { isStringLight } from '@xiaohai/pascal-string-lights/schema'
import {
  courtyardScene,
  type Home,
  homeChanges,
  homeOf,
  parts,
  recipes,
  resolveHome,
} from './courtyard'

test('visible floor and porch combinations have the right enclosure, doors and roof', () => {
  let layouts = 0
  for (const shell of ['brick', 'sage'] as const)
    for (const upper of [null, 'upper-half', 'upper-full'] as const)
      for (const porch of [null, 'short', 'stone', 'gallery', 'tall'] as const)
        for (const plan of [null, 'plan-open', 'plan-split'] as const) {
          const h = resolveHome({ ...recipes[0]!, shell, upper, porch, plan })
          const kit = parts(h)
          expect(kit.roof?.rise).toBe(upper ? 3.15 : 0)
          expect(!!kit.wings).toBe(upper === 'upper-half')
          expect(kit.roof?.key).toBe(upper === 'upper-half' ? 'roof-half' : 'roof-full')
          expect(kit.opening?.key).toBe(
            !upper ? undefined : porch === 'gallery' ? 'upper-door' : 'upper-window',
          )
          expect(kit.plan?.key).toBe(plan ?? 'blind')
          expect(!!kit.hearth).toBe(!!plan)
          if (!upper && (porch === 'gallery' || porch === 'tall')) {
            expect(h.porch).toBe('short')
            continue
          }
          layouts++
        }
  expect(layouts).toBe(78)
})
test('native scene changes keep kit parts free of retired strings and the other home untouched', () => {
  const before = useScene.getState()
  const graph = courtyardScene()
  const [c, d] = Object.values(graph.nodes).filter((n): n is BuildingNode => n.type === 'building')
  const id = c!.id
  const other = Object.values(graph.nodes).filter((n) => n.name?.startsWith('D ·'))
  function change(request: Partial<Home>) {
    const s = useScene.getState(),
      b = s.nodes[id] as BuildingNode
    const edits = homeChanges(s.nodes, b, { ...homeOf(b)!, ...request })
    s.applyNodeChanges(edits)
    const nodes = useScene.getState().nodes
    expect(nodes[d!.id]).toEqual(d!)
    for (const n of other) expect(nodes[n.id]).toEqual(n)
    expect(Object.values(nodes).filter(isStringLight)).toHaveLength(0)
    return nodes
  }
  try {
    useScene.setState(graph)
    expect(Object.values(graph.nodes).filter(isStringLight)).toHaveLength(0)
    change({ upper: 'upper-full' })
    change({ upper: 'upper-half', porch: 'gallery' })
    change({ upper: null })
    for (const recipe of recipes) change(recipe)
    for (const attached of ['arbor', 'deck', 'veranda'] as const)
      for (const free of ['pergola-free', 'gazebo-free', null] as const) change({ attached, free })
    const end = change({ plan: null })
    expect(
      Object.values(end).filter(
        (n) =>
          n.name?.startsWith('C ·') &&
          ['plan-open', 'plan-split', 'hearth-stone', 'hearth-ivory'].includes(
            String(n.metadata.kitKey),
          ),
      ),
    ).toHaveLength(0)
  } finally {
    useScene.setState(before)
  }
})
