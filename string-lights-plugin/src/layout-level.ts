import { type AnyNode, resolveLevelId } from '@pascal-app/core'
import { isStringLight, type LightSettings } from './schema'

// A hover or a panel proposal has no node yet. Use its support's storey
// so it sees the same floor, passages and partitions as the saved light.
export function layoutLevel(n: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  if (isStringLight(n) && n.parentId) return n.parentId
  const id = n.anchors[0]?.nodeId ?? n.surfaceTargets[0]
  const support = id && nodes[id]
  return support ? resolveLevelId(support, nodes) : null
}
