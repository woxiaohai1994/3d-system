import {
  type AnyNode,
  type AnyNodeId,
  getNodePluginId,
  nodeRegistry,
  useScene,
} from '@pascal-app/core'
import { cloneSceneGraph, type SceneGraph } from '@pascal-app/core/clone-scene-graph'
import { generateSceneMaterialId, type SceneMaterialId } from '@pascal-app/core/schema'
import { buildingFor } from '@xiaohai/pascal-string-lights/groups'
import { isStringLight } from '@xiaohai/pascal-string-lights/schema'

import { children, lightHosts, validateAssembly } from './assembly-schema'
export type Pose = { x: number; z: number; degrees: number }
export type Summary = { name: string; id: string; count: number }
export type Assembly = SceneGraph
export type Source = Pick<SceneGraph, 'nodes' | 'materials' | 'collections'>
function scenery(n: AnyNode) {
  return (
    n.metadata?.scenery === true ||
    (n.type === 'item' && n.asset.id === 'oak7-horizon') ||
    (!!(n.metadata?.maple || n.metadata?.assemblyPart) && /路面$|^路缘石$/.test(n.name ?? ''))
  )
}

export function collectAssembly(
  source: Source,
  ids: readonly string[],
  includeScenery = false,
): SceneGraph {
  const nodes: SceneGraph['nodes'] = {}
  const roots = new Set<AnyNodeId>()
  const full = new Set<string>()
  const get = (id: string): AnyNode | undefined => source.nodes[id as AnyNodeId]
  const take = (id: string) => {
    const n = get(id)
    if (!n || full.has(id) || n.type === 'scene-camera' || (!includeScenery && scenery(n))) return
    if (n.type === 'site') return
    full.add(id)
    nodes[n.id] = n
    for (const child of children(n)) take(child)
  }
  for (const id of ids) {
    const start = get(id)
    if (start?.type === 'site') continue
    take(id)
  }
  // Include the hosts of selected lights and lights attached to selected objects.
  for (const n of Object.values(source.nodes) as unknown[]) {
    if (!isStringLight(n)) continue
    const hosts = lightHosts(n)
    if (hosts.length && hosts.every((id) => full.has(id))) take(n.id)
  }
  for (const id of full) {
    let n = get(id)
    const light: unknown = n
    if (isStringLight(light)) for (const host of lightHosts(light)) take(host)
    for (let i = 0; n && i < 128; i++) {
      if (n.type === 'building') {
        roots.add(n.id)
        break
      }
      n = n.parentId ? get(n.parentId) : undefined
      if (n && n.type !== 'site') nodes[n.id] = n
    }
  }
  for (const n of Object.values(nodes)) {
    const part = { ...n }
    if ('children' in part)
      Object.assign(part, { children: children(n).filter((id) => !!nodes[id]) })
    if (part.type === 'building') {
      part.parentId = null
      if (!full.has(part.id)) {
        const {
          wallWash,
          variant,
          atlasParts,
          atlasMembers,
          atlasTheme,
          atlasLights,
          ...metadata
        } = part.metadata
        part.metadata = { ...metadata, partialAssembly: true }
      }
    }
    nodes[n.id] = part
  }
  const collections: NonNullable<SceneGraph['collections']> = {}
  for (const c of Object.values(source.collections ?? {})) {
    const nodeIds = c.nodeIds.filter((id) => nodes[id])
    if (nodeIds.length)
      collections[c.id] = {
        ...c,
        nodeIds,
        controlNodeId: c.controlNodeId && nodes[c.controlNodeId] ? c.controlNodeId : undefined,
      }
  }
  const materials: NonNullable<SceneGraph['materials']> = {}
  const refs = new Set<string>()
  JSON.stringify(nodes, (_, v) => {
    if (typeof v === 'string' && v.startsWith('scene:mat_')) refs.add(v.slice(6))
    return v
  })
  for (const m of Object.values(source.materials ?? {}))
    if (refs.has(m.id)) materials[m.id as SceneMaterialId] = m
  const asset = { nodes, rootNodeIds: [...roots], collections, materials }
  validateAssembly(asset)
  return cloneSceneGraph(asset)
}

// Full buildings keep their architectural origin. A selection may be far from that
// origin, so the preview and placement use the center of its footprint instead.
export function assemblyFootprint(asset: Assembly) {
  const paths: [number, number][][] = []
  let x = 0,
    z = 0,
    partial = false
  for (const id of asset.rootNodeIds) {
    const root = asset.nodes[id]
    if (root?.type !== 'building') continue
    x += root.position[0]
    z += root.position[2]
    partial ||= root.metadata.partialAssembly === true
  }
  x /= asset.rootNodeIds.length
  z /= asset.rootNodeIds.length
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity
  for (const n of Object.values(asset.nodes)) {
    if (!n.visible) continue
    const root = buildingFor(asset.nodes, n.id)
    if (!root) continue
    const a = root.rotation[1],
      c = Math.cos(a),
      s = Math.sin(a)
    const points: [number, number][] = []
    const light: unknown = n
    if (n.type === 'slab') points.push(...n.polygon, ...n.polygon.slice(0, 1))
    else if (n.type === 'wall' || n.type === 'fence') points.push(n.start, n.end)
    else if (isStringLight(light) && light.mode === 'path') {
      const stride = Math.max(1, Math.ceil(light.points.length / 40))
      for (let i = 0; i < light.points.length; i += stride) {
        const [lx, , lz] = light.points[i]!
        const angle = light.rotation[1]
        points.push([
          light.position[0] + lx * Math.cos(angle) + lz * Math.sin(angle),
          light.position[2] + lz * Math.cos(angle) - lx * Math.sin(angle),
        ])
      }
    } else if (
      'position' in n &&
      Array.isArray(n.position) &&
      n.position.length === 3 &&
      n.parentId &&
      asset.nodes[n.parentId as AnyNodeId]?.type === 'level'
    )
      points.push([n.position[0], n.position[2]])
    if (!points.length) continue
    paths.push(
      points.map(([u, v]): [number, number] => {
        const px = root.position[0] + u * c + v * s,
          pz = root.position[2] + v * c - u * s
        minX = Math.min(minX, px)
        minZ = Math.min(minZ, pz)
        maxX = Math.max(maxX, px)
        maxZ = Math.max(maxZ, pz)
        return [px, pz]
      }),
    )
  }
  if (partial && paths.length) {
    x = (minX + maxX) / 2
    z = (minZ + maxZ) / 2
  }
  let radius = 2
  for (const path of paths)
    for (const [px, pz] of path) radius = Math.max(radius, Math.hypot(px - x, pz - z))
  return { paths, x, z, size: radius * 2.15, partial }
}

export function positionAssembly(asset: Assembly, { x, z, degrees }: Pose) {
  if (![x, z, degrees].every(Number.isFinite)) throw new Error('请输入有效坐标。')
  validateAssembly(asset)
  const copy = cloneSceneGraph(asset)
  const remap = new Map<string, string>()
  const materials: NonNullable<Assembly['materials']> = {}
  for (const m of Object.values(copy.materials ?? {})) {
    const id = generateSceneMaterialId()
    remap.set('scene:' + m.id, 'scene:' + id)
    materials[id] = { ...m, id }
  }
  if (remap.size) copy.nodes = JSON.parse(JSON.stringify(copy.nodes, (_, v) => remap.get(v) ?? v))
  copy.materials = materials
  const angle = (degrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const positions = copy.rootNodeIds.map((id) => {
    const n = copy.nodes[id]
    if (n?.type !== 'building') throw new Error('无效建筑')
    return n
  })
  const { x: cx, z: cz } = assemblyFootprint(copy)
  for (const b of positions) {
    const dx = b.position[0] - cx,
      dz = b.position[2] - cz
    b.position = [x + dx * c + dz * s, b.position[1], z + dz * c - dx * s]
    b.rotation = [b.rotation[0], b.rotation[1] + angle, b.rotation[2]]
  }
  return copy
}

export function assemblyPlugins(asset: Assembly) {
  const scene = useScene.getState()
  const plugins = new Set(scene.installedPlugins)
  for (const n of Object.values(asset.nodes)) {
    const def = nodeRegistry.get(n.type)
    if (!def) throw new Error('缺少物件插件或插件尚未加载完成 · ' + n.type)
    if (!def.schema.safeParse(n).success) throw new Error('物件数据不完整 · ' + (n.name || n.type))
    const plugin = getNodePluginId(n.type)
    if (plugin && plugin !== 'pascal:core') plugins.add(plugin)
    if (n.metadata?.wallWash) plugins.add('xiaohai:string-lights')
  }
  return [...plugins]
}

export function placeAssembly(asset: Assembly, pose: Pose) {
  const scene = useScene.getState()
  if (scene.readOnly) throw new Error('当前工程只读。')
  const site = scene.nodes[scene.rootNodeIds[0]!]
  if (site?.type !== 'site') throw new Error('请先打开一个有地块的工程。')
  const plugins = assemblyPlugins(asset)
  const copy = positionAssembly(asset, pose)
  for (const id of copy.rootNodeIds) copy.nodes[id]!.parentId = site.id
  // One history entry for nodes, the site's children, material instances and collections.
  useScene.setState({
    nodes: {
      ...scene.nodes,
      ...copy.nodes,
      [site.id]: { ...site, children: [...site.children, ...copy.rootNodeIds] },
    },
    materials: { ...scene.materials, ...copy.materials },
    collections: { ...scene.collections, ...copy.collections },
    installedPlugins: plugins,
  })
  for (const id of [site.id, ...Object.keys(copy.nodes)]) scene.markDirty(id as AnyNodeId)
  return copy.rootNodeIds
}
