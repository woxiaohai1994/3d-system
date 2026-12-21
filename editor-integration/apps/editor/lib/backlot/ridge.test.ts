import { expect, test } from 'bun:test'
import type { AnyNodeId } from '@pascal-app/core'
import { courtyardScene, homeChanges, parts } from './courtyard'
import { ridge } from './ridge'

test('Ridge reuses the original courtyard assets and keeps its shell and mount surfaces on layout changes', () => {
  const { nodes } = courtyardScene([{ name: 'E', x: 4.6, home: ridge }])
  const all = Object.values(nodes)
  const building = all.find((n) => n.type === 'building')!
  const items = all.filter((n) => n.type === 'item')
  expect(items.filter((n) => n.asset.src.startsWith('/backlot/courtyard/'))).toHaveLength(5)
  const fixed = items.filter((n) => n.asset.src.startsWith('/backlot/ridge/'))
  expect(fixed).toHaveLength(10)
  const slots = new Set(fixed.map((n) => n.metadata.kitSlot))
  const locked = all.filter((n) => slots.has(n.metadata.kitSlot))
  expect(all.some((n) => String(n.type) === 'xiaohai:string-light')).toBe(false)
  for (const plan of ['plan-open', 'plan-split'] as const)
    for (const hearth of ['hearth-ivory', 'hearth-stone', null] as const)
      for (const attached of ['arbor', 'deck', 'veranda'] as const)
        for (const back of ['back-dining', 'back-lounge'] as const)
          for (const free of ['gazebo-free', 'pergola-free', null] as const) {
            const home = { ...ridge, plan, hearth, attached, back, free }
            const edit = homeChanges(nodes, building, home)
            const kept = items.filter((n) => !edit.delete.includes(n.id as AnyNodeId))
            const next = [
              ...kept,
              ...edit.create.map((x) => x.node).filter((n) => n.type === 'item'),
            ]
            expect(next.map((n) => n.metadata.kitKey).sort()).toEqual(
              Object.values(parts(home))
                .map((o) => o.key)
                .sort(),
            )
            expect(locked.some((n) => edit.delete.includes(n.id as AnyNodeId))).toBe(false)
          }
})
