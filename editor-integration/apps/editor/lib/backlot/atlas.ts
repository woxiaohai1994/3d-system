import type { AnyNodeId } from '@pascal-app/core'
import type { Assembly } from '../assemblies'
import { validateAssembly } from '../assembly-schema'
import catalogue from './atlas.json'

export const { parts, scenes } = catalogue
export const fields = ['home', 'front', 'back', 'street', 'inside'] as const
export type Selection = Record<(typeof fields)[number], string>
export function arrangement(keys: string[]): Selection {
  const [home = '', front = '', back = '', street = '', inside = ''] = keys
  return { home, front, back, street, inside }
}
export function selectedParts(selected: Selection) {
  if (!selected.home) throw Error('请选择一栋住宅。')
  return fields.flatMap((field) => {
    const code = selected[field]
    if (!code) return []
    if (!Object.hasOwn(parts[field], code)) throw Error('此模块不属于所选位置。')
    return [code]
  })
}
export function roots(g: Assembly) {
  const house = g.nodes[g.rootNodeIds[0]!]
  if (house?.type !== 'building' || g.rootNodeIds.length !== 1)
    throw Error('组合必须包含一栋住宅。')
  const ground = g.nodes[house.children[0]!]
  if (ground?.type !== 'level' || ground.level !== 0) throw Error('缺少首层。')
  return { house, ground }
}
export function composeAtlas(selected: Selection, templates: Assembly[], name: string, theme = '') {
  const keys = selectedParts(selected)
  if (templates.length !== keys.length) throw Error('场景组件数量不完整。')
  const [graph, ...extras] = structuredClone(templates)
  if (!graph) throw Error('请选择住宅。')
  const { house, ground } = roots(graph)
  const members: AnyNodeId[] = []
  house.name = name
  house.metadata = {
    ...house.metadata,
    oakScene: `atlas/${keys[0]}`,
    atlasParts: keys,
    atlasTheme: theme,
  }
  for (const [i, part] of extras.entries()) {
    const { house: source, ground: floor } = roots(part)
    if (
      source.children.length !== 1 ||
      floor.height !== ground.height ||
      Object.keys(part.materials ?? {}).length ||
      Object.keys(part.collections ?? {}).length
    )
      throw Error('附加模块的楼层或材质与住宅不兼容。')
    for (const n of Object.values(part.nodes)) {
      if (n === source || n === floor) continue
      if (graph.nodes[n.id]) throw Error('组件编号重复。')
      if (n.parentId === floor.id) {
        n.parentId = ground.id
        n.metadata = { ...n.metadata, atlasPart: keys[i + 1] }
      }
      graph.nodes[n.id] = n
      members.push(n.id)
    }
    ground.children.push(...floor.children)
  }
  house.metadata.atlasMembers = members.filter((id) => !!graph.nodes[id])
  validateAssembly(graph)
  return graph
}
export async function fetchAtlasPart(key: string) {
  if (!Object.values(parts).some((group) => Object.hasOwn(group, key)))
    throw Error('未知住宅模块。')
  const result = await fetch(`/backlot/atlas/${key}.json`)
  if (!result.ok) throw Error(`暂时无法读取模块 ${key}`)
  return (await result.json()) as Assembly
}
export async function loadAtlas(selected: Selection, name: string, theme: string) {
  const templates = await Promise.all(selectedParts(selected).map(fetchAtlasPart))
  return composeAtlas(selected, templates, name, theme)
}
