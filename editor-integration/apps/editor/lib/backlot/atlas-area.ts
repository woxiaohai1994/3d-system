import { type AnyNodeId, useScene } from '@pascal-app/core'
import { cloneSceneGraph } from '@pascal-app/core/clone-scene-graph'
import type { BuildingNode } from '@pascal-app/core/schema'
import { isStringLight } from '@xiaohai/pascal-string-lights/schema'
import { type Assembly, assemblyPlugins } from '../assemblies'
import { children, lightHosts, validateAssembly } from '../assembly-schema'
import { fields, parts, roots, type Selection } from './atlas'

export type Area = Exclude<keyof Selection, 'home'>
export function installedPart(b: BuildingNode, area: keyof Selection): string {
  if (b.metadata.partialAssembly || !Array.isArray(b.metadata.atlasMembers)) return ''
  const keys = b.metadata.atlasParts
  return Array.isArray(keys)
    ? (keys.find((k) => typeof k === 'string' && Object.hasOwn(parts[area], k)) ?? '')
    : ''
}
// Work only on this instance. Add-on modules use one aligned floor and no private scene materials.
export function replaceArea(
  buildingId: BuildingNode['id'],
  area: Area,
  before: string,
  after: string,
  asset?: Assembly,
) {
  const scene = useScene.getState()
  const b = scene.nodes[buildingId]
  if (
    scene.readOnly ||
    b?.type !== 'building' ||
    !installedPart(b, 'home') ||
    installedPart(b, area) !== before
  )
    throw Error('住宅已经变化，请重新选择。')
  if (before === after) return
  if ((after && !Object.hasOwn(parts[area], after)) || !!asset !== !!after)
    throw Error('请选择匹配的区域。')
  const ground = scene.nodes[b.children[0]!]
  if (ground?.type !== 'level' || ground.level !== 0) throw Error('缺少原始首层。')
  const members = new Set<AnyNodeId>(b.metadata.atlasMembers as AnyNodeId[])
  const removing = new Set<AnyNodeId>()
  function take(id: AnyNodeId) {
    if (removing.has(id)) return
    const node = scene.nodes[id]
    if (!members.has(id) || !node?.metadata?.oakKey)
      throw Error('区域内有另加的物件，请先将它移出。')
    removing.add(id)
    for (const child of children(node)) take(child)
  }
  if (before)
    for (const id of ground.children)
      if (members.has(id) && scene.nodes[id]?.metadata?.atlasPart === before) take(id)
  if (removing.size) {
    for (const n of Object.values(scene.nodes)) {
      const light: unknown = n
      if (!isStringLight(light)) continue
      if (lightHosts(light).some((h) => removing.has(h as AnyNodeId) !== removing.has(n.id)))
        throw Error('有额外灯串连接这个区域，请先调整它的挂接位置。')
    }
    if (
      Object.values(scene.collections ?? {}).some((c) => c.nodeIds.some((id) => removing.has(id)))
    )
      throw Error('区域内有已编组的物件，请先解组。')
  }
  const nodes = { ...scene.nodes }
  const next = { ...ground, children: ground.children.filter((id) => !removing.has(id)) }
  const dirty = new Set<AnyNodeId>()
  for (const id of removing) {
    delete nodes[id]
    members.delete(id)
  }
  // As in native slab deletion, surviving user items must be free to find new supports.
  for (const node of Object.values(nodes)) {
    const patch: { supportSlabId?: undefined; deckSlabId?: undefined } = {}
    for (const key of ['supportSlabId', 'deckSlabId'] as const) {
      const host = (node as { supportSlabId?: AnyNodeId; deckSlabId?: AnyNodeId })[key]
      if (host && removing.has(host)) patch[key] = undefined
    }
    if (Object.keys(patch).length) {
      nodes[node.id] = { ...node, ...patch }
      dirty.add(node.id)
    }
  }
  let installedPlugins = scene.installedPlugins
  if (asset) {
    validateAssembly(asset)
    const copy = cloneSceneGraph(asset)
    const { house, ground: floor } = roots(copy)
    if (
      house.children.length !== 1 ||
      floor.height !== ground.height ||
      Object.keys(copy.materials ?? {}).length ||
      Object.keys(copy.collections ?? {}).length
    )
      throw Error('此模块与住宅首层不兼容。')
    installedPlugins = assemblyPlugins(copy)
    for (const n of Object.values(copy.nodes)) {
      if (n === house || n === floor) continue
      if (n.parentId === floor.id) {
        n.parentId = ground.id
        n.metadata = { ...n.metadata, atlasPart: after }
      }
      nodes[n.id] = n
      members.add(n.id)
    }
    next.children.push(...floor.children)
  }
  const keys = fields.map((k) => (k === area ? after : installedPart(b, k))).filter(Boolean)
  nodes[b.id] = {
    ...b,
    metadata: {
      ...b.metadata,
      atlasParts: keys,
      atlasMembers: [...members].filter((id) => !!nodes[id]),
    },
  }
  nodes[ground.id] = next
  useScene.setState({ nodes, installedPlugins })
  for (const id of [b.id, ground.id, ...removing, ...dirty, ...next.children]) scene.markDirty(id)
}
