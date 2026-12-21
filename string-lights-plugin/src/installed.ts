import { type AnyNode, resolveSelectionProxyId } from '@pascal-app/core'
import { activeLightChannel, buildingFor } from './groups'
import { isStringLight, type StringLightNode } from './schema'

type Nodes = Readonly<Record<string, AnyNode>>
type LightIndex = {
  all: readonly StringLightNode[]
  byHost: ReadonlyMap<string, readonly StringLightNode[]>
  hosts: ReadonlyMap<string, readonly AnyNode[]>
}

// Cache references only. Scene snapshots are immutable, including undo/redo.
const snapshots = new WeakMap<Nodes, LightIndex>()
const targets = new WeakMap<StringLightNode, Set<string>>()

function lightTargets(light: StringLightNode) {
  let ids = targets.get(light)
  if (ids) return ids
  ids = new Set(light.surfaceTargets)
  for (const anchor of light.anchors ?? []) {
    ids.add(anchor.nodeId)
    if (anchor.attachment) ids.add(anchor.attachment.nodeId)
  }
  if (light.scatterAttachment) {
    ids.add(light.scatterAttachment.nodeId)
    for (const point of light.scatterAttachment.points)
      if (point.attachment) ids.add(point.attachment.nodeId)
  }
  targets.set(light, ids)
  return ids
}

// A multi-host span is reachable from every anchor but is still a single light.
// Do not use these navigation links to decide which host owns deletion.
export function installedLights(nodes: Nodes): LightIndex {
  const cached = snapshots.get(nodes)
  if (cached) return cached
  const all: StringLightNode[] = []
  const byHost = new Map<string, StringLightNode[]>()
  const hosts = new Map<string, AnyNode[]>()
  for (const light of Object.values(nodes) as unknown[]) {
    if (!isStringLight(light) || !activeLightChannel(light, buildingFor(nodes, light.parentId)))
      continue
    all.push(light)
    const linked = new Set<string>()
    const direct: AnyNode[] = []
    for (const id of lightTargets(light)) {
      const host = nodes[id]
      if (!host || host.metadata?.isGhostPreview || isStringLight(host as unknown)) continue
      direct.push(host)
      linked.add(id)
      linked.add(resolveSelectionProxyId(host, nodes))
      if (host.type === 'roof-segment' && host.parentId && nodes[host.parentId]?.type === 'roof')
        linked.add(host.parentId)
    }
    hosts.set(light.id, direct)
    for (const id of linked) {
      const group = byHost.get(id)
      if (group) group.push(light)
      else byHost.set(id, [light])
    }
  }
  const result = { all, byHost, hosts }
  snapshots.set(nodes, result)
  return result
}

// A span attached to two objects must not expand a selection to both collections.
export function hostForSelection(
  index: LightIndex,
  selected: readonly string[],
  preferred: string,
) {
  const first = selected[0]
  if (!first) return
  if (selected.length === 1 && index.byHost.has(first)) return first
  if (!index.hosts.has(first)) return
  const ids = new Set(selected)
  const contains = (lights: readonly StringLightNode[]) => {
    if (lights.length < ids.size) return false
    let found = 0
    for (const light of lights) if (ids.has(light.id) && ++found === ids.size) return true
    return false
  }
  const prior = index.byHost.get(preferred)
  if (prior && contains(prior)) return preferred
  let match: string | undefined
  for (const [host, lights] of index.byHost) {
    if (!contains(lights)) continue
    if (lights.length === ids.size) return host
    match ??= host
  }
  return match
}
