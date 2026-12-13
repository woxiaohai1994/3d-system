import { type AnyNode, getEffectiveNode, usePlaybackTransforms, useScene } from '@pascal-app/core'
import { isFreshPlacementMetadata, stripPlacementMetadataFlags } from './placement-metadata'

export function snapshotMoveNode(node: AnyNode): AnyNode {
  let current = getEffectiveNode(useScene.getState().nodes[node.id] ?? node)
  if (current.type === 'item' && isFreshPlacementMetadata(current.metadata)) {
    current = {
      ...current,
      metadata: stripPlacementMetadataFlags(current.metadata) as typeof current.metadata,
    }
  }
  const pose = usePlaybackTransforms.getState().poses.get(node.id)
  if (!pose || !('position' in current) || current.position.length !== 3) return current
  // A timeline draft can differ from the document; the next gesture must begin
  // at the visible pose, while retaining the node kind's rotation representation.
  return {
    ...current,
    position: [...pose.position],
    ...('rotation' in current
      ? { rotation: Array.isArray(current.rotation) ? [...pose.rotation] : pose.rotation[1] }
      : {}),
    ...('scale' in current && pose.scale ? { scale: [...pose.scale] } : {}),
  } as AnyNode
}
