import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { isStringLight } from '@xiaohai/pascal-string-lights/schema'
import { validateAssembly } from '../assembly-schema'
import { arrangement, composeAtlas, scenes, selectedParts, parts } from './atlas'
import { apiGraphSchema } from '../graph-schema'
import { StringLightNode } from '@xiaohai/pascal-string-lights/schema'

test('saved lights require an explicit matching wire and lamp', () => {
  const light = StringLightNode.parse({ wire: 'pair', bulbHead: 'c9' })
  const valid = (wire?: string) =>
    apiGraphSchema.safeParse({ nodes: { [light.id]: { ...light, wire } }, rootNodeIds: [] }).success
  expect(valid()).toBe(false)
  expect(valid('outdoor')).toBe(false)
  expect(valid('pair')).toBe(true)
})

test('all atlas modules compose without retired string lights or dangling children', () => {
  const library = new Map(
    Object.values(parts)
      .flatMap((group) => Object.keys(group))
      .map((key) => {
        const graph = JSON.parse(
          readFileSync(
            new URL('../../public/backlot/atlas/' + key + '.json', import.meta.url),
            'utf8',
          ),
        )
        validateAssembly(graph)
        expect(Object.values(graph.nodes).some(isStringLight)).toBe(false)
        return [key, graph] as const
      }),
  )
  for (const theme of scenes) {
    const selected = arrangement(theme.parts)
    const scene = composeAtlas(
      selected,
      selectedParts(selected).map((k) => library.get(k)),
      theme.name,
      theme.id,
    )
    expect(Object.values(scene.nodes).some(isStringLight)).toBe(false)
  }
})
