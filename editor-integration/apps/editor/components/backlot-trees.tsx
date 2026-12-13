'use client'

import { getVariantData, treeSpecOf, treeVariantKey } from '@trees/geometry'
import { InstancedKindSystem, InstancedNodes, KindProxy } from '@trees/instanced'
import type { TreeNode } from '@trees/schema'
import { canopy } from '@/lib/backlot/foliage'

function isStreetTree(node: TreeNode) {
  return (
    !!(node.metadata?.assemblyPart ?? node.metadata?.maple) &&
    ['oak', 'aspen', 'pine', 'bush'].includes(node.preset)
  )
}
function variantKeyOf(node: TreeNode) {
  return (isStreetTree(node) ? 'street:' : '') + treeVariantKey(treeSpecOf(node))
}
function getVariant(node: TreeNode) {
  const spec = treeSpecOf(node)
  const data = getVariantData(spec)
  return isStreetTree(node) ? canopy(data, spec) : data
}
function radius(node: TreeNode) {
  return Math.max(0.4, (node.height ?? 5) * 0.18)
}

export default function StreetTrees() {
  return (
    <InstancedKindSystem<TreeNode>
      getVariant={getVariant}
      kind="trees:tree"
      variantKeyOf={variantKeyOf}
    />
  )
}
export function TreeProxy({ node }: { node: TreeNode }) {
  return <KindProxy colliderRadius={radius} getVariant={getVariant} node={node} />
}
export function BakedTrees({ nodes }: { nodes: TreeNode[] }) {
  return (
    <InstancedNodes getVariant={getVariant} localSpace nodes={nodes} variantKeyOf={variantKeyOf} />
  )
}
