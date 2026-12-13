import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import type { AIToolCall, ValidatedOperation } from './types'

export function placementScope() {
  return { scene: useScene.getState(), level: useViewer.getState().selection.levelId }
}
export function unchangedPlacementScope(
  previous: ReturnType<typeof placementScope>,
  ops: (AIToolCall | ValidatedOperation)[],
) {
  const current = placementScope(),
    level = previous.level,
    a = previous.scene,
    b = current.scene
  if (
    !level ||
    level !== current.level ||
    a.materials !== b.materials ||
    a.installedPlugins !== b.installedPlugins ||
    a.collections !== b.collections
  )
    return false
  const isLocal = (op: Record<string, unknown>) =>
    (op.type === 'add_item' || op.tool === 'add_item') && (!op.levelId || op.levelId === level)
  if (!ops.length) return false
  if (
    !ops.every((op) =>
      'tool' in op && op.tool === 'batch_operations'
        ? op.operations.every((o) => isLocal(o as Record<string, unknown>))
        : isLocal(op as unknown as Record<string, unknown>),
    )
  )
    return false
  const ancestors = new Set<string>()
  let parent = a.nodes[level]?.parentId
  while (parent && !ancestors.has(parent)) {
    ancestors.add(parent)
    if (a.nodes[parent as AnyNodeId] !== b.nodes[parent as AnyNodeId]) return false
    parent = a.nodes[parent as AnyNodeId]?.parentId
  }
  const ids: AnyNodeId[] = [level],
    seen = new Set<AnyNodeId>()
  while (ids.length) {
    const id = ids.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    const node = a.nodes[id]
    if (!node || node !== b.nodes[id]) return false
    if ('children' in node && Array.isArray(node.children))
      ids.push(...(node.children as AnyNodeId[]))
  }
  return true
}
