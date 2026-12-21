import {
  type AnyNode,
  type AnyNodeId,
  capturePointAttachment,
  resolvePointAttachment,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { bindLightScatter, hasWrapAxis, resolveLightScatter } from './scatter-attachment'
import type { LightSettings, StringLightNode, Vec3 } from './schema'

export type LightAnchor = LightSettings['anchors'][number]
export function guideAnchor(
  nodes: Readonly<Record<string, AnyNode>>,
  nodeId: string,
  point: Vec3,
  index: number,
  normal?: Vec3,
): LightAnchor {
  const frame = nodeLevelFrame(nodeId, nodes)
  const localPosition = frame.axes.map((axis) =>
    axis.reduce((sum, v, i) => sum + v * (point[i]! - frame.position[i]!), 0),
  ) as Vec3
  return { index, nodeId, localPosition, referencePosition: point, normal }
}

export function captureLightAnchor(
  anchor: LightAnchor,
  nodes = useScene.getState().nodes,
): LightAnchor {
  const host = nodes[anchor.nodeId as AnyNodeId]
  if (!host) return anchor
  return { ...anchor, attachment: capturePointAttachment(host, anchor.localPosition, nodes) }
}

export function captureLightAttachments(
  node: StringLightNode,
  nodes: ReturnType<typeof useScene.getState>['nodes'],
): StringLightNode {
  const captured = {
    ...node,
    anchors: node.anchors.map((anchor) =>
      anchor.attachment ? anchor : captureLightAnchor(anchor, nodes),
    ),
  }
  if (node.scatterAttachment || (node.mode !== 'scatter' && !hasWrapAxis(node))) return captured
  const scene = { ...nodes, [node.id]: captured as unknown as AnyNode }
  const current =
    node.mode === 'wrap' && node.id in nodes ? resolveLightScatter(captured, scene).node : captured
  return bindLightScatter(current, scene)
}

let cachedNodes: ReturnType<typeof useScene.getState>['nodes'] | undefined
let cachedOverrides: ReturnType<typeof useLiveNodeOverrides.getState>['overrides'] | undefined
let cachedResult: ReturnType<typeof useScene.getState>['nodes'] | undefined
export function liveAttachmentNodes() {
  const nodes = useScene.getState().nodes
  const overrides = useLiveNodeOverrides.getState().overrides
  if (!overrides.size) return nodes
  if (cachedNodes === nodes && cachedOverrides === overrides && cachedResult) return cachedResult
  const result = { ...nodes }
  for (const [id, patch] of overrides)
    if (result[id as AnyNodeId])
      result[id as AnyNodeId] = { ...result[id as AnyNodeId], ...patch } as AnyNode
  cachedNodes = nodes
  cachedOverrides = overrides
  cachedResult = result
  return result
}

export function resolveLightAnchor(anchor: LightAnchor, nodes: Readonly<Record<string, AnyNode>>) {
  const point = anchor.attachment && resolvePointAttachment(anchor.attachment, nodes)
  return point
    ? { nodeId: anchor.attachment!.nodeId, point }
    : { nodeId: anchor.nodeId, point: anchor.localPosition }
}
