import { type AnyNode, nodeRegistry } from '@pascal-app/core'

export function selectionLocked(node: AnyNode | null | undefined) {
  if (!node) return false
  const handler = nodeRegistry.get(node.type)?.extensions?.['editor:selection-locked']
  return typeof handler === 'function' && handler(node) === true
}

export function selectionGrouping(nodes: readonly (AnyNode | undefined)[]) {
  const kind = nodes[0]?.type
  if (!kind || !nodes.every((node) => node?.type === kind)) return
  const handler = nodeRegistry.get(kind)?.extensions?.['editor:selection-grouping']
  if (typeof handler === 'function') return handler as (action: 'group' | 'ungroup') => boolean
}

export function selectsMemberOnClick(
  ids: readonly string[],
  nodes: Readonly<Record<string, AnyNode>>,
) {
  const kind = ids[0] && nodes[ids[0]]?.type
  return (
    !!kind &&
    nodeRegistry.get(kind)?.extensions?.['editor:select-member-on-click'] === true &&
    ids.every((id) => nodes[id]?.type === kind)
  )
}
