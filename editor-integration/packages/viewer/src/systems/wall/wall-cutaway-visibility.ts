import {
  type AnyNodeId,
  sceneRegistry,
  useLiveNodeOverrides,
  useLiveTransforms,
  useScene,
} from '@pascal-app/core'
import { type Mesh, type Object3D, Vector3 } from 'three'
import { applyWallSections, sameCutawaySpans, type WallCutawaySpan } from './wall-cutaway-sections'

const listeners = new Set<(wallId: string) => void>()
const partial = new WeakMap<Object3D, readonly WallCutawaySpan[]>()
const empty: readonly WallCutawaySpan[] = []
const localPoint = new Vector3()

function hostedInCut(id: string, spans: readonly WallCutawaySpan[]): boolean {
  const node = useScene.getState().nodes[id as AnyNodeId]
  if (!node || !('position' in node) || !Array.isArray(node.position)) return false
  const x = useLiveTransforms.getState().get(id)?.position?.[0] ?? node.position[0]
  const override = useLiveNodeOverrides.getState().overrides.get(id)
  const width =
    node.type === 'door' || node.type === 'window' ? Number(override?.width ?? node.width) : 0
  return spans.some(([lo, hi]) => x - width / 2 >= lo && x + width / 2 <= hi)
}

export function isWallPointCutAway(root: Object3D, point: Vector3): boolean {
  const spans = partial.get(root)
  if (!spans) return false
  const x = root.worldToLocal(localPoint.copy(point)).x
  return spans.some(([lo, hi]) => x > lo && x < hi)
}

export function reapplyWallSectionsAfterRebuild(mesh: Mesh): void {
  const spans = partial.get(mesh)
  if (spans) applyWallSections(mesh, spans)
}

export function setWallCutawayHidden(
  wallId: string,
  root: Object3D,
  hidden: boolean,
  spans: readonly WallCutawaySpan[] = empty,
): void {
  const previous = root.userData.wallCutawayHidden === true
  const oldSpans = partial.get(root) ?? empty
  let changed = previous !== hidden || !sameCutawaySpans(oldSpans, spans)
  if (spans.length) partial.set(root, spans)
  else partial.delete(root)
  root.userData.wallCutawayPartial = spans.length > 0
  if ((oldSpans.length || spans.length) && (root as Mesh).isMesh)
    applyWallSections(root as Mesh, spans)
  root.userData.wallCutawayHidden = hidden
  for (const child of root.children) {
    if (child.userData.wallCutawayContent !== true) continue
    const visible =
      !hidden &&
      !(
        spans.length &&
        child.userData.wallCutawayChildId &&
        hostedInCut(child.userData.wallCutawayChildId, spans)
      )
    changed ||= child.visible !== visible
    child.visible = visible
    if (oldSpans.length || spans.length) {
      for (const trim of child.children) {
        if ((trim as Mesh).isMesh && trim.userData.slotId) applyWallSections(trim as Mesh, spans)
      }
    }
  }
  // Collective opening meshes live under the level, outside the hidden group.
  if (changed) for (const listener of listeners) listener(wallId)
}

export function isNodeHiddenByWallCutaway(nodeId: string): boolean {
  const nodes = useScene.getState().nodes
  const visited = new Set<string>()
  let parentId = nodes[nodeId as AnyNodeId]?.parentId
  let childId = nodeId
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = nodes[parentId as AnyNodeId]
    if (!parent) return false
    if (parent.type === 'wall') {
      const root = sceneRegistry.nodes.get(parentId)
      if (root?.userData.wallCutawayHidden === true) return true
      const spans = root && partial.get(root)
      if (spans && hostedInCut(childId, spans)) return true
    }
    childId = parentId
    parentId = parent.parentId
  }
  return false
}

export function isObjectHiddenByWallCutaway(object: Object3D): boolean {
  let current: Object3D | null = object
  while (current) {
    if (current.userData.wallCutawayContent === true && !current.visible) return true
    current = current.parent
  }
  return false
}

export function subscribeWallCutawayChanges(listener: (wallId: string) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
